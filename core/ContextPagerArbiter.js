// ═══════════════════════════════════════════════════════════════════════════
// ContextPagerArbiter.js — Durable Tiered Context-Cache & Working Memory
// Treats the LLM context window strictly as an L1 cache backed by:
//   L1 RAM (pinned goal/invariants + hot LRU pages)
//   L2 Internal NVMe (TieredPageStore SQLite + gzipped SHA-256 blobs)
//   L3 Optional external archive (cold storage; never required for execution)
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { TieredPageStore, sha256 } from './context/TieredPageStore.js';

export function estimateTokens(text = '') {
    return Math.ceil(Buffer.byteLength(String(text || ''), 'utf8') / 4);
}

function summarizeTextDeterministically(text = '', maxChars = 240) {
    const clean = String(text || '').replace(/\s+/g, ' ').trim();
    if (!clean) return '';
    return clean.length <= maxChars ? clean : `${clean.slice(0, maxChars - 3)}...`;
}

function extractLocalImportPaths(filePath, content = '') {
    const imports = [];
    const re = /\bfrom\s+['"](\.\.?\/[^'"]+)['"]|import\s*\(\s*['"](\.\.?\/[^'"]+)['"]\s*\)/g;
    let m;
    while ((m = re.exec(String(content || ''))) !== null) {
        const rel = m[1] || m[2];
        if (!rel) continue;
        const resolved = path.resolve(path.dirname(filePath), rel);
        if (fs.existsSync(resolved) && fs.statSync(resolved).isFile()) {
            imports.push(resolved);
        } else if (fs.existsSync(`${resolved}.js`)) {
            imports.push(`${resolved}.js`);
        }
    }
    return [...new Set(imports)];
}

export class ContextPagerArbiter extends EventEmitter {
    constructor(max, config = {}) {
        super();
        this.max = max || {};
        this.config = {
            maxContextChars: config.maxContextChars || 4000,
            hunkLimit:       config.hunkLimit || 10,
            spillThresholdBytes: config.spillThresholdBytes || 1500,
            ...config
        };

        this.store = config.store || new TieredPageStore({
            dbPath: config.dbPath,
            blobsDir: config.blobsDir,
            archiveDir: config.archiveDir || null,
            l1MaxPages: config.l1MaxPages,
            l1MaxBytes: config.l1MaxBytes,
            maxTextBytes: config.maxTextBytes
        });

        // Permanent L1 working state (NEVER evicted by LRU)
        this.pinnedHunks = new Map(); // id -> content
        this._activeGoals = new Map(); // taskId -> { goalText, phase, pinnedInvariants: [] }
        this._ledgers = new Map();     // taskId -> { steps, filesRead, pages, facts, unresolvedQuestions }
    }

    // ─── Active Goal & Pinned Invariants (Permanent L1) ──────────────────
    setActiveGoal(taskId, goalText, { phase = 'active', pinnedInvariants = [] } = {}) {
        const key = String(taskId || 'default');
        this._activeGoals.set(key, {
            goalText: String(goalText || '').trim(),
            phase: String(phase || 'active'),
            pinnedInvariants: Array.isArray(pinnedInvariants) ? [...pinnedInvariants] : []
        });
        if (!this._ledgers.has(key)) {
            this._ledgers.set(key, {
                steps: 0,
                filesRead: [],
                pageIds: [],
                facts: [],
                unresolvedQuestions: []
            });
        }
    }

    getLedger(taskId = 'default') {
        const key = String(taskId || 'default');
        if (!this._ledgers.has(key)) {
            this._ledgers.set(key, { steps: 0, filesRead: [], pageIds: [], facts: [], unresolvedQuestions: [] });
        }
        return this._ledgers.get(key);
    }

    // ─── Durable Tool Output Ingestion (NVMe + L1 Pointer) ───────────────
    ingestToolOutput({
        taskId = 'default',
        phase = 'active',
        toolName = 'tool',
        sourcePath = '',
        content = '',
        summary = '',
        extractedFacts = [],
        unresolvedQuestions = [],
        evidenceLinks = [],
        lineStart = 1
    } = {}) {
        const autoSummary = summary || summarizeTextDeterministically(content);
        const stored = this.store.storePage({
            content,
            parentTask: taskId,
            phase,
            toolName,
            sourcePath,
            lineStart,
            summary: autoSummary,
            extractedFacts,
            unresolvedQuestions,
            evidenceLinks
        });

        if (!stored.ok) {
            return { ok: false, rejected: true, reason: stored.reason };
        }

        const p = stored.page;
        const ledger = this.getLedger(taskId);
        ledger.steps += 1;
        if (p.sourcePath && !ledger.filesRead.includes(p.sourcePath)) {
            ledger.filesRead.push(p.sourcePath);
        }
        if (!ledger.pageIds.includes(p.pageId)) {
            ledger.pageIds.push(p.pageId);
        }
        for (const f of (extractedFacts || [])) {
            if (f && !ledger.facts.includes(f)) ledger.facts.push(f);
        }
        for (const q of (unresolvedQuestions || [])) {
            if (q && !ledger.unresolvedQuestions.includes(q)) ledger.unresolvedQuestions.push(q);
        }

        const pointer = `[PAGE ${p.pageId} | ${p.toolName || 'source'} | ${p.sourcePath || 'inline'} | L${p.lineStart}-${p.lineEnd} | ${p.rawBytes}B | sha256:${p.sourceHash.slice(0, 8)}]`;
        return {
            ok: true,
            deduplicated: stored.deduplicated,
            page: p,
            pointer,
            compactBlock: `${pointer}\nSummary: ${p.summary}`
        };
    }

    // ─── Exact Line-Range Paging ─────────────────────────────────────────
    pageLineRange(pageId, startLine = 1, endLine = 80) {
        const fresh = this.verifyOrRefreshPage(pageId);
        const targetId = fresh.refreshedPageId || pageId;
        return this.store.loadLineRange(targetId, startLine, endLine);
    }

    // ─── Symbol-Aware Slice Paging ───────────────────────────────────────
    pageSymbolSlice(filePath, symbolName, { taskId = 'default', phase = 'inspect', contextLines = 25 } = {}) {
        const absPath = path.resolve(String(filePath || ''));
        if (!fs.existsSync(absPath) || !fs.statSync(absPath).isFile()) {
            return { ok: false, error: `File not found: ${filePath}` };
        }
        const rawBuf = fs.readFileSync(absPath);
        const sourceHash = sha256(rawBuf);
        const fullText = rawBuf.toString('utf8');
        const lines = fullText.split(/\r?\n/);

        const escaped = String(symbolName || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
        const symRe = new RegExp(`\\b(?:export\\s+)?(?:async\\s+)?(?:function|class|const|let|var)\\s+${escaped}\\b|\\b${escaped}\\s*\\(`);
        const hitIdx = lines.findIndex(line => symRe.test(line));
        if (hitIdx === -1) {
            return { ok: false, error: `Symbol "${symbolName}" not found in ${filePath}` };
        }

        const startIdx = Math.max(0, hitIdx - 3);
        const endIdx = Math.min(lines.length - 1, hitIdx + Math.max(5, contextLines));
        const sliceText = lines.slice(startIdx, endIdx + 1).join('\n');
        const byteStart = Buffer.byteLength(lines.slice(0, startIdx).join('\n'), 'utf8');
        const byteEnd = byteStart + Buffer.byteLength(sliceText, 'utf8');

        const stored = this.store.storePage({
            content: sliceText,
            parentTask: taskId,
            phase,
            toolName: 'symbol_slice',
            sourcePath: absPath,
            sourceHash,
            lineStart: startIdx + 1,
            lineEnd: endIdx + 1,
            byteStart,
            byteEnd,
            summary: `Symbol "${symbolName}" in ${path.basename(absPath)} (L${startIdx + 1}-${endIdx + 1})`,
            extractedFacts: [`Symbol ${symbolName} defined at ${absPath}:${hitIdx + 1}`],
            evidenceLinks: [`${absPath}#L${startIdx + 1}-L${endIdx + 1}`]
        });

        return {
            ok: stored.ok,
            symbol: symbolName,
            lineStart: startIdx + 1,
            lineEnd: endIdx + 1,
            byteStart,
            byteEnd,
            sourceHash,
            page: stored.page,
            text: sliceText
        };
    }

    // ─── Dependency-Aware Retrieval ──────────────────────────────────────
    retrieveDependencyAware(filePath, { taskId = 'default', maxPages = 4 } = {}) {
        const absPath = path.resolve(String(filePath || ''));
        if (!fs.existsSync(absPath)) return { ok: false, pages: [], dependencies: [] };

        const content = fs.readFileSync(absPath, 'utf8');
        const deps = extractLocalImportPaths(absPath, content);
        const existingPages = this.store.listPages(taskId, 50);
        const wantedPaths = new Set([absPath, ...deps]);
        const matched = [];

        for (const p of existingPages) {
            if (p.sourcePath && wantedPaths.has(path.resolve(p.sourcePath))) {
                const check = this.verifyOrRefreshPage(p.pageId);
                matched.push(check.page || p);
                if (matched.length >= maxPages) break;
            }
        }

        return { ok: true, dependencies: deps, pages: matched };
    }

    // ─── Stale-Summary Verification & Honest Memory Provenance ───────────
    verifyOrRefreshPage(pageId) {
        const check = this.store.verifySummaryFreshness(pageId);
        if (check.fresh) {
            return { fresh: true, stale: false, reread: false, canClaimMemory: true, page: check.meta };
        }

        // If backing source & blob are both missing -> NEVER claim MAX remembers it!
        if (check.pointerIntact === false) {
            return {
                fresh: false,
                stale: true,
                reread: false,
                canClaimMemory: false,
                reason: check.reason,
                page: check.meta
            };
        }

        // Source file changed on disk -> automatically re-read fresh content into a new verified page!
        if (check.stale && check.meta?.sourcePath && fs.existsSync(check.meta.sourcePath)) {
            const freshText = fs.readFileSync(check.meta.sourcePath, 'utf8');
            const refreshed = this.store.storePage({
                content: freshText,
                parentTask: check.meta.parentTask,
                phase: check.meta.phase,
                toolName: check.meta.toolName || 'reread',
                sourcePath: check.meta.sourcePath,
                lineStart: 1,
                summary: summarizeTextDeterministically(freshText),
                evidenceLinks: [check.meta.sourcePath]
            });
            if (refreshed.ok) {
                return {
                    fresh: true,
                    stale: false,
                    reread: true,
                    canClaimMemory: true,
                    previousPageId: pageId,
                    refreshedPageId: refreshed.page.pageId,
                    page: refreshed.page
                };
            }
        }

        return { fresh: false, stale: true, reread: false, canClaimMemory: false, reason: check.reason, page: check.meta };
    }

    detectConflicts(opts = {}) {
        return this.store.detectSummaryConflicts(opts);
    }

    // ─── Context-Budget Accounting & Deterministic L1 Compaction ─────────
    buildHierarchicalLedgerText(taskId = 'default', maxChars = 1400) {
        const goalState = this._activeGoals.get(String(taskId || 'default'));
        const ledger = this.getLedger(taskId);
        const pages = this.store.listPages(taskId, 12);
        const conflicts = this.store.detectSummaryConflicts({ parentTask: taskId });

        const lines = ['[DURABLE WORKING LEDGER — L1 CACHE SUMMARY]'];
        if (goalState?.goalText) lines.push(`Active Goal (${goalState.phase}): ${goalState.goalText}`);
        if (goalState?.pinnedInvariants?.length) {
            lines.push(`Pinned Invariants: ${goalState.pinnedInvariants.join(' | ')}`);
        }
        lines.push(`Steps: ${ledger.steps} | Files: ${ledger.filesRead.slice(-6).join(', ') || 'none'} | Durable Pages: ${pages.length}`);
        if (ledger.facts.length > 0) {
            lines.push(`Verified Facts: ${ledger.facts.slice(-5).join('; ')}`);
        }
        if (ledger.unresolvedQuestions.length > 0) {
            lines.push(`Unresolved: ${ledger.unresolvedQuestions.slice(-3).join('; ')}`);
        }
        if (conflicts.length > 0) {
            lines.push(`⚠️ Summary Conflicts: ${conflicts.map(c => c.summary).join(' | ')}`);
        }
        if (pages.length > 0) {
            lines.push('Recent Page Pointers:');
            for (const p of pages.slice(0, 5)) {
                lines.push(`• ${p.pageId} (${p.sourcePath || p.toolName || 'tool'}, L${p.lineStart}-${p.lineEnd}, sha256:${p.sourceHash.slice(0, 8)}): ${p.summary.slice(0, 100)}`);
            }
        }
        const out = lines.join('\n');
        return out.length <= maxChars ? out : `${out.slice(0, maxChars - 3)}...`;
    }

    /**
     * Compact an agent message history strictly within `tokenBudget` (L1 cache).
     * Preserves:
     *   - system message (index 0)
     *   - active goal + pinned invariants (never evicted!)
     *   - deterministic ledger of compacted older turns
     *   - most recent turns verbatim (spilling oversized tool outputs into NVMe pages)
     */
    compactAgentHistory(fullHistory = [], {
        taskId = 'default',
        phase = 'executing',
        tokenBudget = 5500,
        keepRecentTurns = 4
    } = {}) {
        if (!Array.isArray(fullHistory) || fullHistory.length === 0) {
            return { messages: [], budget: { tokenBudget, usedTokens: 0, remainingTokens: tokenBudget, evictedTurns: 0 } };
        }

        const systemMsg = fullHistory[0]?.role === 'system' ? fullHistory[0] : null;
        const body = systemMsg ? fullHistory.slice(1) : [...fullHistory];

        // Spill any oversized message in body to NVMe page store so L1 never bloats
        let evictedTurns = 0;
        const spilledBody = body.map((msg, idx) => {
            const raw = String(msg?.content || '');
            if (Buffer.byteLength(raw, 'utf8') > this.config.spillThresholdBytes && idx < body.length - 1) {
                const ing = this.ingestToolOutput({
                    taskId,
                    phase,
                    toolName: msg.role || 'turn',
                    content: raw
                });
                if (ing.ok) {
                    return { ...msg, content: ing.compactBlock };
                }
            }
            return msg;
        });

        let recent = spilledBody.slice(-keepRecentTurns);
        const older = spilledBody.slice(0, Math.max(0, spilledBody.length - keepRecentTurns));
        for (const oldMsg of older) {
            evictedTurns++;
            const raw = String(oldMsg?.content || '');
            if (raw.length > 60) {
                this.ingestToolOutput({
                    taskId,
                    phase,
                    toolName: `evicted_${oldMsg.role || 'msg'}`,
                    content: raw
                });
            }
        }

        const assemble = (recentList, ledgerMaxChars) => {
            const out = [];
            if (systemMsg) out.push(systemMsg);
            const ledgerText = this.buildHierarchicalLedgerText(taskId, ledgerMaxChars);
            if (evictedTurns > 0 || this._activeGoals.has(String(taskId))) {
                out.push({ role: 'system', content: ledgerText });
            }
            out.push(...recentList);
            return out;
        };

        let ledgerMaxChars = 1400;
        let result = assemble(recent, ledgerMaxChars);
        let usedTokens = result.reduce((sum, m) => sum + estimateTokens(m.content), 0);

        // Enforce strict tokenBudget ceiling by trimming oldest recent turns & shrinking ledger if needed
        while (usedTokens > tokenBudget && recent.length > 1) {
            const dropped = recent.shift();
            evictedTurns++;
            this.ingestToolOutput({ taskId, phase, toolName: 'overflow_evict', content: String(dropped?.content || '') });
            result = assemble(recent, ledgerMaxChars);
            usedTokens = result.reduce((sum, m) => sum + estimateTokens(m.content), 0);
        }

        if (usedTokens > tokenBudget && recent.length === 1) {
            ledgerMaxChars = 500;
            const sysTokens = (systemMsg ? estimateTokens(systemMsg.content) : 0) + estimateTokens(this.buildHierarchicalLedgerText(taskId, ledgerMaxChars));
            const availChars = Math.max(200, (tokenBudget - sysTokens) * 4);
            recent = [{ ...recent[0], content: String(recent[0].content || '').slice(0, availChars) }];
            result = assemble(recent, ledgerMaxChars);
            usedTokens = result.reduce((sum, m) => sum + estimateTokens(m.content), 0);
        }

        const budget = {
            tokenBudget,
            usedTokens,
            remainingTokens: Math.max(0, tokenBudget - usedTokens),
            evictedTurns,
            l1PagesCached: this.store._l1.size
        };

        return { messages: result, budget };
    }

    // ─── Checkpoint, Resume & Replay ─────────────────────────────────────
    checkpointTask(taskId, phase = 'active', budget = {}) {
        const key = String(taskId || 'default');
        const goalState = this._activeGoals.get(key) || { goalText: '', pinnedInvariants: [] };
        const ledger = this.getLedger(key);
        const activePageIds = this.store.listPages(key, 20).map(p => p.pageId);
        return this.store.saveCheckpoint({
            taskId: key,
            phase,
            goalText: goalState.goalText,
            pinned: [...goalState.pinnedInvariants, ...[...this.pinnedHunks.entries()].map(([id, c]) => `${id}: ${c}`)],
            ledger,
            activePageIds,
            budget
        });
    }

    resumeTask(taskId) {
        const cp = this.store.loadLatestCheckpoint(taskId);
        if (!cp) return null;
        this._activeGoals.set(String(taskId), {
            goalText: cp.goalText,
            phase: cp.phase,
            pinnedInvariants: cp.pinned
        });
        this._ledgers.set(String(taskId), {
            steps: cp.ledger?.steps || 0,
            filesRead: cp.ledger?.filesRead || [],
            pageIds: cp.ledger?.pageIds || cp.activePageIds || [],
            facts: cp.ledger?.facts || [],
            unresolvedQuestions: cp.ledger?.unresolvedQuestions || []
        });
        return cp;
    }

    replayTask(taskId) {
        return this.store.replayTask(taskId);
    }

    // ─── Legacy Compatible API ───────────────────────────────────────────
    async getPagedContext(query, charBudget = null) {
        const budget = charBudget || this.config.maxContextChars;
        if (!this.max?.kb?._ready) return '';

        let used = 0;
        const parts = ['\n\n## Paged Project Context (Dynamic)'];
        const telemetry = { buffers: [], pinned: [], semantic: [] };

        if (this.max._ghostBuffers?.size > 0) {
            for (const [filePath, bufVal] of this.max._ghostBuffers) {
                const rawContent = typeof bufVal === 'object' ? (bufVal.content ?? '') : (bufVal ?? '');
                const block = `\n### [ACTIVE BUFFER] Source: ${filePath} (Unsaved)\n${rawContent.slice(0, 2000)}`;
                if (used + block.length > budget) break;
                parts.push(block);
                used += block.length;
                telemetry.buffers.push(filePath);
            }
        }

        for (const [id, content] of this.pinnedHunks) {
            const block = `\n### Pinned: ${id}\n${content}`;
            if (used + block.length > budget) break;
            parts.push(block);
            used += block.length;
            telemetry.pinned.push(id);
        }

        const chunks = await this.max.kb.query(query, { topK: this.config.hunkLimit });
        for (const chunk of chunks) {
            if (this.max._ghostBuffers?.has(chunk.source_path)) continue;
            const source = chunk.source_name || chunk.source_path || 'unknown';
            const snippet = chunk.content.trim();
            const block = `\n### Source: ${source} (Hunk ${chunk.chunk_index})\n${snippet}`;
            if (used + block.length > budget) continue;
            parts.push(block);
            used += block.length;
            telemetry.semantic.push({ source, hunk: chunk.chunk_index });
        }

        this.emit('paging_update', { query, budget, used, ...telemetry });
        if (parts.length === 1) return '';
        return parts.join('\n');
    }

    pinHunk(id, content) {
        this.pinnedHunks.set(id, content);
        this.emit('pin_update', { id, action: 'pin', count: this.pinnedHunks.size });
    }

    unpinHunk(id) {
        this.pinnedHunks.delete(id);
        this.emit('pin_update', { id, action: 'unpin', count: this.pinnedHunks.size });
    }

    clearPins() {
        this.pinnedHunks.clear();
        this.emit('pin_update', { action: 'clear', count: 0 });
    }

    getStatus() {
        return {
            pinnedCount: this.pinnedHunks.size,
            maxBudget: this.config.maxContextChars,
            l1Pages: this.store._l1.size,
            l1Bytes: this.store._l1Bytes,
            stats: this.store.stats,
            kbStatus: this.max?.kb?.getStatus?.()
        };
    }

    close() {
        this.store?.close?.();
    }
}
