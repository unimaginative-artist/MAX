// ═══════════════════════════════════════════════════════════════════════════
// TieredPageStore.js — Tiered Context Storage (L1 RAM -> L2 NVMe -> L3 Archive)
// - Tier 1 (RAM/VRAM active state): Hot LRU cache + pinned invariants/goal.
// - Tier 2 (Internal NVMe): SQLite WAL metadata index + gzipped SHA-256 blobs.
// - Tier 3 (Optional external archive): Cold archive (NEVER required for active
//   execution; gracefully recovers if disconnected/unmounted).
// ═══════════════════════════════════════════════════════════════════════════

import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

export const DEFAULT_MAX_TEXT_BYTES = 2 * 1024 * 1024; // 2 MB max single page text
export const DEFAULT_L1_MAX_PAGES = 16;
export const DEFAULT_L1_MAX_BYTES = 256 * 1024; // 256 KB hot RAM cache

function safeJsonParse(raw, fallback) {
    if (raw == null) return fallback;
    try { return JSON.parse(raw); } catch { return fallback; }
}

/**
 * Deterministically detect binary data (null bytes or high control-byte ratio)
 * so binary blobs never corrupt text context or summaries.
 */
export function isBinaryPayload(input) {
    if (Buffer.isBuffer(input)) {
        const sampleLen = Math.min(input.length, 4096);
        let suspicious = 0;
        for (let i = 0; i < sampleLen; i++) {
            const b = input[i];
            if (b === 0) return true;
            if (b < 7 || (b > 14 && b < 32)) suspicious++;
        }
        return sampleLen > 0 && (suspicious / sampleLen) > 0.15;
    }
    const str = String(input ?? '');
    if (str.includes('\u0000')) return true;
    const sample = str.slice(0, 4096);
    let ctrl = 0;
    for (let i = 0; i < sample.length; i++) {
        const code = sample.charCodeAt(i);
        if (code === 0) return true;
        if (code < 7 || (code > 14 && code < 32)) ctrl++;
    }
    return sample.length > 0 && (ctrl / sample.length) > 0.15;
}

export function sha256(content) {
    return crypto.createHash('sha256').update(content).digest('hex');
}

export class TieredPageStore {
    constructor({
        dbPath = path.join(process.cwd(), '.max', 'context-pages.db'),
        blobsDir = path.join(process.cwd(), '.max', 'context-blobs'),
        archiveDir = null, // Optional external cold archive — NEVER required!
        l1MaxPages = DEFAULT_L1_MAX_PAGES,
        l1MaxBytes = DEFAULT_L1_MAX_BYTES,
        maxTextBytes = DEFAULT_MAX_TEXT_BYTES
    } = {}) {
        this.dbPath = dbPath;
        this.blobsDir = blobsDir;
        this.archiveDir = archiveDir;
        this.l1MaxPages = Math.max(2, Number(l1MaxPages) || DEFAULT_L1_MAX_PAGES);
        this.l1MaxBytes = Math.max(4096, Number(l1MaxBytes) || DEFAULT_L1_MAX_BYTES);
        this.maxTextBytes = Math.max(4096, Number(maxTextBytes) || DEFAULT_MAX_TEXT_BYTES);

        if (dbPath !== ':memory:') {
            fs.mkdirSync(path.dirname(dbPath), { recursive: true });
        }
        fs.mkdirSync(this.blobsDir, { recursive: true });

        this.db = new Database(dbPath);
        this.db.pragma('journal_mode = WAL');
        this.db.pragma('foreign_keys = ON');
        this._initSchema();

        // Tier 1: Hot L1 RAM LRU cache (pageId -> { text, bytes, accessedAt })
        this._l1 = new Map();
        this._l1Bytes = 0;
        this.stats = { l1Hits: 0, l2Hits: 0, l3Hits: 0, evictions: 0, dedupHits: 0, binaryRejects: 0, archiveDisconnects: 0 };
    }

    _initSchema() {
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS context_pages (
                page_id TEXT PRIMARY KEY,
                parent_task TEXT NOT NULL DEFAULT 'default',
                phase TEXT NOT NULL DEFAULT 'active',
                tool_name TEXT DEFAULT '',
                source_path TEXT DEFAULT '',
                source_hash TEXT NOT NULL,
                content_hash TEXT NOT NULL,
                blob_file TEXT NOT NULL,
                tier TEXT NOT NULL DEFAULT 'nvme', -- nvme | archive
                line_start INTEGER NOT NULL DEFAULT 1,
                line_end INTEGER NOT NULL DEFAULT 1,
                byte_start INTEGER NOT NULL DEFAULT 0,
                byte_end INTEGER NOT NULL DEFAULT 0,
                raw_bytes INTEGER NOT NULL DEFAULT 0,
                compressed_bytes INTEGER NOT NULL DEFAULT 0,
                summary TEXT DEFAULT '',
                extracted_facts_json TEXT NOT NULL DEFAULT '[]',
                unresolved_questions_json TEXT NOT NULL DEFAULT '[]',
                evidence_links_json TEXT NOT NULL DEFAULT '[]',
                stale INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL,
                last_accessed_at INTEGER NOT NULL,
                access_count INTEGER NOT NULL DEFAULT 1
            );

            CREATE TABLE IF NOT EXISTS context_checkpoints (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id TEXT NOT NULL,
                phase TEXT NOT NULL,
                goal_text TEXT NOT NULL DEFAULT '',
                pinned_json TEXT NOT NULL DEFAULT '[]',
                ledger_json TEXT NOT NULL DEFAULT '{}',
                active_page_ids_json TEXT NOT NULL DEFAULT '[]',
                budget_json TEXT NOT NULL DEFAULT '{}',
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS context_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                task_id TEXT NOT NULL,
                phase TEXT NOT NULL,
                event_type TEXT NOT NULL,
                page_id TEXT,
                payload_json TEXT NOT NULL DEFAULT '{}',
                created_at INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_pages_task ON context_pages(parent_task, last_accessed_at DESC);
            CREATE INDEX IF NOT EXISTS idx_pages_content_hash ON context_pages(parent_task, content_hash);
            CREATE INDEX IF NOT EXISTS idx_pages_source ON context_pages(source_path, created_at DESC);
            CREATE INDEX IF NOT EXISTS idx_checkpoints_task ON context_checkpoints(task_id, id DESC);
            CREATE INDEX IF NOT EXISTS idx_events_task ON context_events(task_id, id ASC);
        `);
    }

    _putL1(pageId, text) {
        const bytes = Buffer.byteLength(text, 'utf8');
        if (bytes > this.l1MaxBytes) return; // Too big for L1; stays in L2 NVMe

        if (this._l1.has(pageId)) {
            this._l1Bytes -= this._l1.get(pageId).bytes;
            this._l1.delete(pageId);
        }

        while (this._l1.size >= this.l1MaxPages || (this._l1Bytes + bytes > this.l1MaxBytes && this._l1.size > 0)) {
            const oldestKey = this._l1.keys().next().value;
            const oldest = this._l1.get(oldestKey);
            this._l1.delete(oldestKey);
            this._l1Bytes = Math.max(0, this._l1Bytes - (oldest?.bytes || 0));
            this.stats.evictions++;
        }

        this._l1.set(pageId, { text, bytes, accessedAt: Date.now() });
        this._l1Bytes += bytes;
    }

    _getL1(pageId) {
        const hit = this._l1.get(pageId);
        if (!hit) return null;
        // Refresh LRU order
        this._l1.delete(pageId);
        hit.accessedAt = Date.now();
        this._l1.set(pageId, hit);
        this.stats.l1Hits++;
        return hit.text;
    }

    /**
     * Persist a tool output or source slice into L2 NVMe (gzipped) + L1 RAM cache.
     * Rejects binary or oversized payloads cleanly. Deduplicates identical content
     * within the same parent_task by SHA-256 content hash.
     */
    storePage({
        content,
        parentTask = 'default',
        phase = 'active',
        toolName = '',
        sourcePath = '',
        sourceHash = null,
        lineStart = 1,
        lineEnd = null,
        byteStart = 0,
        byteEnd = null,
        summary = '',
        extractedFacts = [],
        unresolvedQuestions = [],
        evidenceLinks = []
    } = {}) {
        // 1. Binary & oversized rejection
        if (isBinaryPayload(content)) {
            this.stats.binaryRejects++;
            this.recordEvent(parentTask, phase, 'binary_rejected', null, { sourcePath, toolName });
            return { ok: false, rejected: true, reason: 'binary_payload_rejected' };
        }

        const text = Buffer.isBuffer(content) ? content.toString('utf8') : String(content ?? '');
        const rawBytes = Buffer.byteLength(text, 'utf8');
        if (rawBytes > this.maxTextBytes) {
            this.stats.binaryRejects++;
            this.recordEvent(parentTask, phase, 'oversized_rejected', null, { sourcePath, toolName, rawBytes, maxTextBytes: this.maxTextBytes });
            return { ok: false, rejected: true, reason: `payload_exceeds_max_bytes:${rawBytes}>${this.maxTextBytes}` };
        }

        const contentHash = sha256(text);
        const computedSourceHash = sourceHash || (
            sourcePath && fs.existsSync(sourcePath) && fs.statSync(sourcePath).isFile()
                ? sha256(fs.readFileSync(sourcePath))
                : contentHash
        );

        // 2. Content-hash deduplication within parent_task (prevents repeated tool output bloat!)
        const existing = this.db.prepare(`
            SELECT * FROM context_pages
            WHERE parent_task = ? AND content_hash = ? AND source_path = ? AND line_start = ?
            LIMIT 1
        `).get(String(parentTask), contentHash, String(sourcePath || ''), Number(lineStart || 1));

        if (existing) {
            this.stats.dedupHits++;
            const now = Date.now();
            this.db.prepare(`
                UPDATE context_pages
                SET last_accessed_at = ?, access_count = access_count + 1
                WHERE page_id = ?
            `).run(now, existing.page_id);
            this._putL1(existing.page_id, text);
            return {
                ok: true,
                deduplicated: true,
                page: this.getPageMeta(existing.page_id)
            };
        }

        // 3. Write gzip-compressed content-addressed blob to internal NVMe
        const blobFile = `${contentHash.slice(0, 32)}.txt.gz`;
        const blobPath = path.join(this.blobsDir, blobFile);
        const compressed = zlib.gzipSync(Buffer.from(text, 'utf8'));
        if (!fs.existsSync(blobPath)) {
            fs.writeFileSync(blobPath, compressed);
        }

        const linesCount = text ? text.split(/\r?\n/).length : 0;
        const resolvedLineEnd = lineEnd ?? (Number(lineStart || 1) + Math.max(0, linesCount - 1));
        const resolvedByteEnd = byteEnd ?? (Number(byteStart || 0) + rawBytes);
        const now = Date.now();
        const pageId = `pg_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`;

        this.db.prepare(`
            INSERT INTO context_pages (
                page_id, parent_task, phase, tool_name, source_path, source_hash,
                content_hash, blob_file, tier, line_start, line_end, byte_start, byte_end,
                raw_bytes, compressed_bytes, summary, extracted_facts_json,
                unresolved_questions_json, evidence_links_json, stale,
                created_at, last_accessed_at, access_count
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'nvme', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 1)
        `).run(
            pageId,
            String(parentTask),
            String(phase),
            String(toolName || ''),
            String(sourcePath || ''),
            computedSourceHash,
            contentHash,
            blobFile,
            Number(lineStart || 1),
            Number(resolvedLineEnd),
            Number(byteStart || 0),
            Number(resolvedByteEnd),
            rawBytes,
            compressed.length,
            String(summary || ''),
            JSON.stringify(extractedFacts || []),
            JSON.stringify(unresolvedQuestions || []),
            JSON.stringify(evidenceLinks || []),
            now,
            now
        );

        this._putL1(pageId, text);
        this.recordEvent(parentTask, phase, 'page_stored', pageId, {
            toolName,
            sourcePath,
            rawBytes,
            compressedBytes: compressed.length,
            contentHash: contentHash.slice(0, 12)
        });

        return { ok: true, deduplicated: false, page: this.getPageMeta(pageId) };
    }

    getPageMeta(pageId) {
        const r = this.db.prepare('SELECT * FROM context_pages WHERE page_id = ?').get(pageId);
        if (!r) return null;
        return {
            pageId: r.page_id,
            parentTask: r.parent_task,
            phase: r.phase,
            toolName: r.tool_name,
            sourcePath: r.source_path,
            sourceHash: r.source_hash,
            contentHash: r.content_hash,
            blobFile: r.blob_file,
            tier: r.tier,
            lineStart: r.line_start,
            lineEnd: r.line_end,
            byteStart: r.byte_start,
            byteEnd: r.byte_end,
            rawBytes: r.raw_bytes,
            compressedBytes: r.compressed_bytes,
            summary: r.summary,
            extractedFacts: safeJsonParse(r.extracted_facts_json, []),
            unresolvedQuestions: safeJsonParse(r.unresolved_questions_json, []),
            evidenceLinks: safeJsonParse(r.evidence_links_json, []),
            stale: Boolean(r.stale),
            createdAt: r.created_at,
            lastAccessedAt: r.last_accessed_at,
            accessCount: r.access_count
        };
    }

    /**
     * Load full text of a page from L1 RAM -> L2 NVMe -> L3 optional archive.
     * Gracefully recovers if optional external archive is disconnected.
     */
    loadPageContent(pageId) {
        const meta = this.getPageMeta(pageId);
        if (!meta) return { ok: false, error: 'page_not_found' };

        // Tier 1: L1 RAM hit
        const l1 = this._getL1(pageId);
        if (l1 !== null) {
            this.db.prepare('UPDATE context_pages SET last_accessed_at = ?, access_count = access_count + 1 WHERE page_id = ?').run(Date.now(), pageId);
            return { ok: true, tier: 'ram', text: l1, meta };
        }

        // Tier 2: Internal NVMe compressed blob
        const nvmePath = path.join(this.blobsDir, meta.blobFile);
        if (fs.existsSync(nvmePath)) {
            const text = zlib.gunzipSync(fs.readFileSync(nvmePath)).toString('utf8');
            this.stats.l2Hits++;
            this._putL1(pageId, text);
            this.db.prepare('UPDATE context_pages SET last_accessed_at = ?, access_count = access_count + 1 WHERE page_id = ?').run(Date.now(), pageId);
            return { ok: true, tier: 'nvme', text, meta };
        }

        // Tier 3: Optional external archive (never required; graceful disconnect recovery)
        if (this.archiveDir) {
            try {
                const archivePath = path.join(this.archiveDir, meta.blobFile);
                if (fs.existsSync(archivePath)) {
                    const gz = fs.readFileSync(archivePath);
                    const text = zlib.gunzipSync(gz).toString('utf8');
                    // Re-hydrate to L2 NVMe + L1 RAM
                    fs.writeFileSync(nvmePath, gz);
                    this.stats.l3Hits++;
                    this._putL1(pageId, text);
                    this.db.prepare('UPDATE context_pages SET tier = ?, last_accessed_at = ?, access_count = access_count + 1 WHERE page_id = ?').run('nvme', Date.now(), pageId);
                    return { ok: true, tier: 'archive', text, meta };
                }
            } catch {
                this.stats.archiveDisconnects++;
            }
        }

        // Disconnect recovery fallback: if source file still exists on local NVMe, re-read if hash matches
        if (meta.sourcePath && fs.existsSync(meta.sourcePath)) {
            try {
                const text = fs.readFileSync(meta.sourcePath, 'utf8');
                const currentHash = sha256(text);
                return {
                    ok: true,
                    tier: 'source_reread',
                    stale: currentHash !== meta.sourceHash,
                    text,
                    meta
                };
            } catch { /* fall through */ }
        }

        this.stats.archiveDisconnects++;
        return { ok: false, archiveDisconnected: true, error: 'backing_blob_unavailable', meta };
    }

    /**
     * Exact line-range paging from a durable page.
     */
    loadLineRange(pageId, startLine = 1, endLine = 80) {
        const loaded = this.loadPageContent(pageId);
        if (!loaded.ok) return loaded;
        const allLines = loaded.text.split(/\r?\n/);
        const offset = Math.max(1, loaded.meta.lineStart || 1);
        const relStart = Math.max(0, Number(startLine) - offset);
        const relEnd = Math.min(allLines.length, Number(endLine) - offset + 1);
        const slice = allLines.slice(relStart, relEnd);
        return {
            ok: true,
            pageId,
            tier: loaded.tier,
            sourcePath: loaded.meta.sourcePath,
            sourceHash: loaded.meta.sourceHash,
            lineStart: offset + relStart,
            lineEnd: offset + relStart + Math.max(0, slice.length - 1),
            text: slice.join('\n')
        };
    }

    /**
     * Verify summary freshness against the physical source file hash on disk.
     * Never trusts a stale summary; marks stale=1 when source hash changed.
     */
    verifySummaryFreshness(pageId) {
        const meta = this.getPageMeta(pageId);
        if (!meta) return { fresh: false, reason: 'page_not_found' };

        // Verify backing blob or source pointer exists (honest memory invariant)
        const nvmeExists = fs.existsSync(path.join(this.blobsDir, meta.blobFile));
        const archiveExists = Boolean(this.archiveDir && fs.existsSync(path.join(this.archiveDir, meta.blobFile)));
        const sourceExists = Boolean(meta.sourcePath && fs.existsSync(meta.sourcePath));

        if (!nvmeExists && !archiveExists && !sourceExists) {
            return { fresh: false, pointerIntact: false, reason: 'backing_source_and_blob_missing', meta };
        }

        if (sourceExists && fs.statSync(meta.sourcePath).isFile()) {
            const diskHash = sha256(fs.readFileSync(meta.sourcePath));
            if (diskHash !== meta.sourceHash) {
                this.db.prepare('UPDATE context_pages SET stale = 1 WHERE page_id = ?').run(pageId);
                return {
                    fresh: false,
                    stale: true,
                    pointerIntact: true,
                    expectedHash: meta.sourceHash,
                    actualHash: diskHash,
                    reason: 'source_hash_changed_on_disk',
                    meta: { ...meta, stale: true }
                };
            }
        }

        return { fresh: true, stale: false, pointerIntact: true, meta };
    }

    /**
     * Move cold pages older than `olderThanMs` to optional external archiveDir.
     * If external archiveDir is unavailable/disconnected, returns cleanly without failing active work.
     */
    archiveColdPages({ olderThanMs = 24 * 60 * 60 * 1000 } = {}) {
        if (!this.archiveDir) return { archived: 0, skipped: true, reason: 'no_archive_dir_configured' };
        try {
            fs.mkdirSync(this.archiveDir, { recursive: true });
        } catch (err) {
            this.stats.archiveDisconnects++;
            return { archived: 0, disconnected: true, reason: err.message };
        }

        const cutoff = Date.now() - olderThanMs;
        const candidates = this.db.prepare(`
            SELECT page_id, blob_file FROM context_pages
            WHERE tier = 'nvme' AND last_accessed_at <= ?
        `).all(cutoff);

        let archived = 0;
        for (const row of candidates) {
            const src = path.join(this.blobsDir, row.blob_file);
            const dst = path.join(this.archiveDir, row.blob_file);
            if (!fs.existsSync(src)) continue;
            try {
                fs.copyFileSync(src, dst);
                fs.unlinkSync(src);
                this._l1.delete(row.page_id);
                this.db.prepare('UPDATE context_pages SET tier = ? WHERE page_id = ?').run('archive', row.page_id);
                archived++;
            } catch {
                this.stats.archiveDisconnects++;
            }
        }
        return { archived, disconnected: false };
    }

    /**
     * Detect conflicting summaries for the same sourcePath or parentTask
     * (different source hashes or contradictory extracted facts).
     */
    detectSummaryConflicts({ sourcePath = null, parentTask = null } = {}) {
        const rows = sourcePath
            ? this.db.prepare('SELECT * FROM context_pages WHERE source_path = ? ORDER BY created_at ASC').all(String(sourcePath))
            : this.db.prepare('SELECT * FROM context_pages WHERE parent_task = ? ORDER BY created_at ASC').all(String(parentTask || 'default'));

        const conflicts = [];
        // 1. Same source_path with multiple distinct source_hashes & non-empty summaries
        const bySource = new Map();
        for (const r of rows) {
            if (!r.source_path) continue;
            if (!bySource.has(r.source_path)) bySource.set(r.source_path, []);
            bySource.get(r.source_path).push(r);
        }
        for (const [src, list] of bySource.entries()) {
            const hashes = [...new Set(list.map(x => x.source_hash))];
            if (hashes.length > 1) {
                conflicts.push({
                    type: 'divergent_source_hash',
                    sourcePath: src,
                    pageIds: list.map(x => x.page_id),
                    hashes,
                    summary: `Conflicting summaries for ${src}: ${hashes.length} different source hashes recorded.`
                });
            }
        }

        // 2. Contradictory summaries across pages (positive vs negative polarity on same subject)
        const withSummary = rows.filter(r => r.summary && r.summary.trim().length > 10);
        const posRe = /\b(?:passed|enabled|supported|safe|valid|succeeded|works)\b/i;
        const negRe = /\b(?:failed|disabled|unsupported|unsafe|invalid|broken|does\s+not\s+work)\b/i;
        for (let i = 0; i < withSummary.length; i++) {
            for (let j = i + 1; j < withSummary.length; j++) {
                const a = withSummary[i];
                const b = withSummary[j];
                if (a.source_path && b.source_path && a.source_path === b.source_path) {
                    const aPos = posRe.test(a.summary);
                    const aNeg = negRe.test(a.summary);
                    const bPos = posRe.test(b.summary);
                    const bNeg = negRe.test(b.summary);
                    if ((aPos && !aNeg && bNeg && !bPos) || (aNeg && !aPos && bPos && !bNeg)) {
                        conflicts.push({
                            type: 'contradictory_summary_claims',
                            sourcePath: a.source_path,
                            pageIds: [a.page_id, b.page_id],
                            summary: `Summaries in ${a.page_id} and ${b.page_id} make opposing claims about ${a.source_path}.`
                        });
                    }
                }
            }
        }

        return conflicts;
    }

    listPages(parentTask = null, limit = 50) {
        const rows = parentTask
            ? this.db.prepare('SELECT page_id FROM context_pages WHERE parent_task = ? ORDER BY last_accessed_at DESC LIMIT ?').all(String(parentTask), limit)
            : this.db.prepare('SELECT page_id FROM context_pages ORDER BY last_accessed_at DESC LIMIT ?').all(limit);
        return rows.map(r => this.getPageMeta(r.page_id));
    }

    saveCheckpoint({ taskId, phase, goalText = '', pinned = [], ledger = {}, activePageIds = [], budget = {} }) {
        const info = this.db.prepare(`
            INSERT INTO context_checkpoints (
                task_id, phase, goal_text, pinned_json, ledger_json,
                active_page_ids_json, budget_json, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            String(taskId),
            String(phase || 'active'),
            String(goalText || ''),
            JSON.stringify(pinned || []),
            JSON.stringify(ledger || {}),
            JSON.stringify(activePageIds || []),
            JSON.stringify(budget || {}),
            Date.now()
        );
        this.recordEvent(taskId, phase || 'active', 'checkpoint_saved', null, { checkpointId: info.lastInsertRowid });
        return info.lastInsertRowid;
    }

    loadLatestCheckpoint(taskId) {
        const r = this.db.prepare(`
            SELECT * FROM context_checkpoints
            WHERE task_id = ?
            ORDER BY id DESC
            LIMIT 1
        `).get(String(taskId));
        if (!r) return null;
        return {
            id: r.id,
            taskId: r.task_id,
            phase: r.phase,
            goalText: r.goal_text,
            pinned: safeJsonParse(r.pinned_json, []),
            ledger: safeJsonParse(r.ledger_json, {}),
            activePageIds: safeJsonParse(r.active_page_ids_json, []),
            budget: safeJsonParse(r.budget_json, {}),
            createdAt: r.created_at
        };
    }

    recordEvent(taskId, phase, eventType, pageId = null, payload = {}) {
        this.db.prepare(`
            INSERT INTO context_events (task_id, phase, event_type, page_id, payload_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(String(taskId || 'default'), String(phase || 'active'), String(eventType), pageId, JSON.stringify(payload || {}), Date.now());
    }

    replayTask(taskId) {
        return this.db.prepare(`
            SELECT * FROM context_events
            WHERE task_id = ?
            ORDER BY id ASC
        `).all(String(taskId)).map(r => ({
            id: r.id,
            taskId: r.task_id,
            phase: r.phase,
            eventType: r.event_type,
            pageId: r.page_id,
            payload: safeJsonParse(r.payload_json, {}),
            createdAt: r.created_at
        }));
    }

    close() {
        try { this.db.close(); } catch {}
    }
}
