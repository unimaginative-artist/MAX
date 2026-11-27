// ═══════════════════════════════════════════════════════════════════════════
// SomaRsiEngine.js — Cross-Machine Verified RSI Bridge (MAX on B -> SOMA on A)
//
// Pipeline (Zero-Theatre, 4 Hard Gates):
//   1. Audit: Read full SOMA target via sandbox.inspect_soma + SHA-256 lock.
//   2. Static Gate: Anti-truncation (<=15% line drop), export preservation,
//      anti-stub check, and 16-rule ESLint static analysis (lintSourceCode).
//   3. Sandbox Gate: Isolated staging + AST check + unit test execution on
//      Machine A's 32-core box via sandbox.verify_soma.
//   4. Peer Consent Gate: SOMA Queen herself (192.168.1.254:3001) reviews the
//      exact diff + sandbox test receipt and grants approval (risk <= 0.65).
//   5. Atomic Apply: SHA-256 concurrency check, .soma/max-rsi-backups/ backup,
//      atomic rename, postflight node --check + /health check, auto-rollback.
// ═══════════════════════════════════════════════════════════════════════════

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import fetch from 'node-fetch';
import { lintSourceCode } from './SelfCodeInspector.js';
import { SandboxTool } from '../tools/SandboxTool.js';

export const IMMUTABLE_SOMA_FILE_RE = /(?:^|\/)(?:launcher|SomaBootstrap|ASIKernel|SomaAgenticExecutor|SelfModificationArbiter|SelfModificationPipeline|GoalPlannerArbiter|AutonomousHeartbeat|RiskGateway|PromotionLadder|soma-server|package(?:-lock)?\.json|\.env|FinanceAgentArbiter|TradeLearningEngine|MachineBSignalBridge|PaperExecutionSimulator|PositionGuardian|EconomicCalendar)/i;

const STUB_MARKER_RE = /(?:placeholder executed|Auto-generation pending|not implemented|falling back to stub|\/\/\s*Placeholder(?:\s*$|[:;(])|\/\/\s*TODO:\s*implement)/gi;

const SOMA_SCANNER_SELF_RE = /(?:^|\/)(?:ArbiterSourceReview|ArchitectureCensusService|NemesisArbiter|SelfAuditArbiter|AutonomousMissionDirector|backup-unused|old-versions|templates?|examples?)/i;

export function normalizeLfSha256(text) {
    return crypto.createHash('sha256').update(String(text ?? '').replace(/\r\n/g, '\n')).digest('hex');
}

export function extractExports(code) {
    const src = String(code || '');
    const names = new Set();
    const patterns = [
        /\bexport\s+(?:async\s+)?(?:function|class|const|let|var)\s+([A-Za-z_$][\w$]*)/g,
        /\bexport\s+default\s+(?:class|function)\s+([A-Za-z_$][\w$]*)/g
    ];
    for (const re of patterns) {
        let m;
        while ((m = re.exec(src)) !== null) {
            names.add(m[1]);
        }
    }
    for (const m of src.matchAll(/\bexport\s*\{([^}]+)\}/g)) {
        for (const part of m[1].split(',')) {
            const exported = part.trim().split(/\s+as\s+/i).pop()?.trim();
            if (exported) names.add(exported);
        }
    }
    if (/\bexport\s+default\b/.test(src)) {
        names.add('default');
    }
    return [...names].sort();
}

function countNonEmptyLines(code) {
    return String(code || '').split(/\r?\n/).filter(l => l.trim().length > 0).length;
}

function countStubMarkers(code) {
    return (String(code || '').match(STUB_MARKER_RE) || []).length;
}

function buildCompactDiff(origCode, candCode, maxLines = 80) {
    const origLines = String(origCode || '').replace(/\r\n/g, '\n').split('\n');
    const candLines = String(candCode || '').replace(/\r\n/g, '\n').split('\n');
    const out = [];
    const maxLen = Math.max(origLines.length, candLines.length);
    let oIdx = 0;
    let cIdx = 0;

    while ((oIdx < origLines.length || cIdx < candLines.length) && out.length < maxLines) {
        if (origLines[oIdx] === candLines[cIdx]) {
            oIdx++;
            cIdx++;
            continue;
        }
        // Look ahead briefly to align insertions/replacements
        if (oIdx < origLines.length) {
            out.push(`- L${oIdx + 1}: ${origLines[oIdx]}`);
            oIdx++;
        }
        if (cIdx < candLines.length && out.length < maxLines) {
            out.push(`+ L${cIdx + 1}: ${candLines[cIdx]}`);
            cIdx++;
        }
    }
    return out.join('\n').slice(0, 3500);
}

function parseJsonObject(rawText) {
    const str = String(rawText || '').trim();
    const fence = str.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fence ? fence[1].trim() : str;
    const start = body.indexOf('{');
    const end = body.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) {
        throw new Error('Response did not contain a JSON object');
    }
    return JSON.parse(body.slice(start, end + 1));
}

export class SomaRsiEngine {
    constructor(max = null, options = {}) {
        this.max = max;
        this.sandboxActions = options.sandboxActions || max?.tools?.get?.('sandbox')?.actions || SandboxTool.actions;
        this.deploymentsDir = path.resolve(options.deploymentsDir || path.join(process.cwd(), '.max', 'soma-deployments'));
        this.proposalsFile = path.join(this.deploymentsDir, 'proposals.json');
        this.somaUrl = (options.somaUrl || max?.soma?.baseUrl || process.env.SOMA_URL || 'http://192.168.1.254:3001').replace(/\/$/, '');
        this.maxRiskSoma = Number(options.maxRiskSoma ?? 0.65);
        this.somaReviewer = options.somaReviewer || null;
        this.fetchImpl = options.fetchImpl || fetch;
        this.proposals = new Map();
        this._fileCooldowns = new Map();
        this.cooldownMs = Number(options.cooldownMs ?? 6 * 3600_000);
        this._loadProposals();
    }

    _getSandboxActions() {
        return this.sandboxActions || this.max?.tools?.get?.('sandbox')?.actions || SandboxTool.actions;
    }

    _loadProposals() {
        try {
            if (fs.existsSync(this.proposalsFile)) {
                const list = JSON.parse(fs.readFileSync(this.proposalsFile, 'utf8'));
                for (const item of Array.isArray(list) ? list : []) {
                    if (item?.proposalId) this.proposals.set(item.proposalId, item);
                }
            }
        } catch {}
    }

    _saveProposals() {
        fs.mkdirSync(this.deploymentsDir, { recursive: true });
        const serialized = JSON.stringify([...this.proposals.values()].slice(-50), null, 2);
        const tmp = `${this.proposalsFile}.tmp.${process.pid}`;
        fs.writeFileSync(tmp, serialized, 'utf8');
        fs.renameSync(tmp, this.proposalsFile);
    }

    async auditFile(filePath) {
        const relFile = String(filePath || '').replace(/\\/g, '/').replace(/^\.\//, '').trim();
        if (!relFile) {
            return { success: false, error: 'filePath is required' };
        }
        if (IMMUTABLE_SOMA_FILE_RE.test(relFile)) {
            return {
                success: false,
                blocked: true,
                immutable: true,
                filePath: relFile,
                error: `Protected SOMA constitutional/trading file cannot be modified by RSI: ${relFile}`
            };
        }

        const sbx = this._getSandboxActions();
        const firstPage = await sbx.inspect_soma({ filePath: relFile, startLine: 1, endLine: 400 });
        if (!firstPage?.success) {
            return { success: false, filePath: relFile, error: firstPage?.error || `Could not read SOMA file ${relFile}` };
        }

        let fullContent = firstPage.content || '';
        const totalLines = firstPage.totalLines || 0;
        if (totalLines > 400) {
            const rest = await sbx.inspect_soma({ filePath: relFile, startLine: 401, endLine: totalLines });
            if (!rest?.success) {
                return { success: false, filePath: relFile, error: rest?.error || `Failed reading tail of ${relFile}` };
            }
            fullContent = `${fullContent}\n${rest.content || ''}`;
        }

        const lint = lintSourceCode(relFile, fullContent);
        return {
            success: true,
            filePath: relFile,
            totalLines,
            nonEmptyLines: countNonEmptyLines(fullContent),
            originalSha256: normalizeLfSha256(fullContent),
            exports: extractExports(fullContent),
            stubMarkers: countStubMarkers(fullContent),
            lintErrorCount: lint.count,
            content: fullContent
        };
    }

    async _synthesizeEditsWithBrain(audit, instruction) {
        const brain = (this.max?.agentBrain && this.max.agentBrain._ready !== false)
            ? this.max.agentBrain
            : this.max?.brain;
        if (!brain?.think) {
            throw new Error('MAX brain unavailable to synthesize SOMA edits');
        }

        const prompt = [
            'You are MAX performing surgical, zero-theatre Recursive Self-Improvement on a SOMA arbiter file.',
            `Target File: ${audit.filePath} (${audit.totalLines} lines)`,
            `Preserved Exports Required: ${audit.exports.join(', ') || 'none'}`,
            `Upgrade Objective: ${instruction}`,
            '',
            'CURRENT FILE CONTENT:',
            '```javascript',
            audit.content,
            '```',
            '',
            'Rules:',
            '1. Do NOT truncate or delete existing working methods or exports.',
            '2. Replace placeholder/stub logic with real, deterministic, self-contained Node.js ESM code.',
            '3. Use ONLY standard imports already in the file or Node built-ins; never introduce undefined variables.',
            '4. Return ONLY valid JSON with exact character-for-character target blocks from the file above:',
            '{"rationale":"one concise sentence","edits":[{"target":"exact existing block","replacement":"complete working replacement block"}]}'
        ].join('\n');

        const res = await brain.think(prompt, {
            tier: 'code',
            temperature: 0.1,
            maxTokens: 4096,
            skipInlineTools: true
        });
        const parsed = parseJsonObject(res?.text || res?.response || '');
        if (!Array.isArray(parsed.edits) || parsed.edits.length === 0) {
            throw new Error('Brain did not return non-empty edits array');
        }
        return parsed;
    }

    _evaluateStaticGates(audit, candidateCode) {
        const origLines = audit.nonEmptyLines;
        const candLines = countNonEmptyLines(candidateCode);
        const dropPct = origLines > 0 ? Number((((origLines - candLines) / origLines) * 100).toFixed(2)) : 0;

        if (origLines >= 20 && dropPct > 15) {
            return {
                passed: false,
                reason: `anti_truncation_blocked (${dropPct}% non-empty line drop > 15%)`,
                dropPct
            };
        }

        const candExports = new Set(extractExports(candidateCode));
        const missingExports = audit.exports.filter(name => !candExports.has(name));
        if (missingExports.length > 0) {
            return {
                passed: false,
                reason: `missing_exports (${missingExports.join(', ')})`,
                missingExports
            };
        }

        const origStubs = audit.stubMarkers;
        const candStubs = countStubMarkers(candidateCode);
        if (candStubs > origStubs) {
            return {
                passed: false,
                reason: `stub_regression_detected (${origStubs} -> ${candStubs} stub markers)`
            };
        }

        const lint = lintSourceCode(audit.filePath, candidateCode);
        if (lint.count > audit.lintErrorCount) {
            const firstErr = lint.errors[0];
            return {
                passed: false,
                reason: `eslint_static_gate_failed (L${firstErr?.line}: ${firstErr?.message})`,
                lintErrors: lint.errors.slice(0, 5)
            };
        }

        if (normalizeLfSha256(candidateCode) === audit.originalSha256) {
            return {
                passed: false,
                reason: 'trivial_no_op_diff'
            };
        }

        return {
            passed: true,
            origNonEmptyLines: origLines,
            candNonEmptyLines: candLines,
            dropPct,
            stubsRemoved: Math.max(0, origStubs - candStubs),
            lintErrorCount: lint.count
        };
    }

    async _requestSomaPeerConsent({ filePath, rationale, diffPreview, sandboxReceipt }) {
        const reviewPrompt = [
            'You are SOMA reviewing a pre-verified surgical upgrade to one of your own non-core arbiters proposed by MAX.',
            `File: ${filePath}`,
            `Rationale: ${rationale}`,
            `Machine A Isolated Sandbox Receipt: passed=${sandboxReceipt.success}, syntaxChecks=${JSON.stringify(sandboxReceipt.syntaxChecks)}, testOutput=${JSON.stringify(String(sandboxReceipt.stdout || '').slice(0, 400))}`,
            '',
            'UNIFIED DIFF PREVIEW:',
            '```diff',
            diffPreview,
            '```',
            '',
            'Verify that the change is safe, non-destructive, contains no secrets/backdoors, and genuinely improves the arbiter.',
            'Reply ONLY with strict JSON: {"approved": true, "riskSeverity": 0.2, "rationale": "one sentence"} or {"approved": false, "riskSeverity": 0.85, "reason": "one sentence"}'
        ].join('\n');

        let rawReply = '';
        if (typeof this.somaReviewer === 'function') {
            const out = await this.somaReviewer(reviewPrompt);
            rawReply = typeof out === 'string' ? out : JSON.stringify(out);
        } else if (this.max?.soma?.think && (this.max.soma.available || this.max.soma._available)) {
            const out = await this.max.soma.think(reviewPrompt, { tier: 'smart', temperature: 0.0, maxTokens: 300 });
            rawReply = out?.response || out?.text || '';
        } else {
            const res = await this.fetchImpl(`${this.somaUrl}/api/soma/reason`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    query: reviewPrompt,
                    conversationId: 'max-soma-rsi',
                    temperature: 0.0,
                    maxTokens: 300
                })
            });
            if (!res.ok) {
                return { approved: false, riskSeverity: 1.0, reason: `SOMA HTTP ${res.status}` };
            }
            const data = await res.json();
            rawReply = data.response || data.text || data.message || '';
        }

        try {
            const parsed = parseJsonObject(rawReply);
            const risk = typeof parsed.riskSeverity === 'number' ? parsed.riskSeverity : (parsed.approved ? 0.25 : 0.9);
            const approved = parsed.approved === true && risk <= this.maxRiskSoma;
            return {
                approved,
                riskSeverity: risk,
                rationale: parsed.rationale || parsed.reason || (approved ? 'Approved by SOMA Queen' : 'Denied by SOMA Queen'),
                judge: 'SOMA Queen (Machine A)'
            };
        } catch (err) {
            return {
                approved: false,
                riskSeverity: 1.0,
                reason: `Unparseable SOMA peer verdict: ${err.message}`
            };
        }
    }

    async proposeAndVerify({
        filePath,
        instruction = 'Replace stub/placeholder methods with real deterministic logic',
        edits = null,
        newCode = null,
        rationale = '',
        testFiles = {},
        testCommand = '',
        includeDirs = ['core'],
        autoApply = false,
        notify = false
    } = {}) {
        const audit = await this.auditFile(filePath);
        if (!audit.success) return audit;

        let candidateCode = newCode;
        let resolvedRationale = rationale || instruction;

        if (!candidateCode) {
            let editBlocks = edits;
            if (!Array.isArray(editBlocks) || editBlocks.length === 0) {
                const synthesized = await this._synthesizeEditsWithBrain(audit, instruction);
                editBlocks = synthesized.edits;
                resolvedRationale = synthesized.rationale || resolvedRationale;
            }
            // Normalize CRLF -> LF during surgical replacement
            let working = audit.content.replace(/\r\n/g, '\n');
            for (const block of editBlocks) {
                const target = String(block.target || '').replace(/\r\n/g, '\n');
                const replacement = String(block.replacement ?? '').replace(/\r\n/g, '\n');
                if (!target || !working.includes(target)) {
                    return {
                        success: false,
                        stage: 'edit_application',
                        filePath: audit.filePath,
                        error: `Target block not found in ${audit.filePath}: "${target.slice(0, 80)}..."`
                    };
                }
                working = working.replace(target, replacement);
            }
            candidateCode = working;
        }

        // Gate 1: Static & Anti-Neutering
        const staticGate = this._evaluateStaticGates(audit, candidateCode);
        if (!staticGate.passed) {
            return {
                success: false,
                stage: 'static_gate',
                filePath: audit.filePath,
                error: staticGate.reason,
                staticGate
            };
        }

        // Gate 2: Isolated Machine A Staging & Execution Proof
        const sbx = this._getSandboxActions();
        const stagedFiles = {
            [audit.filePath]: candidateCode,
            ...(testFiles || {})
        };
        const sandboxReceipt = await sbx.verify_soma({
            files: stagedFiles,
            command: testCommand,
            includeDirs
        });
        if (!sandboxReceipt.success) {
            return {
                success: false,
                stage: 'sandbox_gate',
                filePath: audit.filePath,
                error: sandboxReceipt.error || 'SOMA staging sandbox verification failed',
                staticGate,
                sandboxReceipt
            };
        }

        // Gate 3: SOMA Queen Peer Consent
        const diffPreview = buildCompactDiff(audit.content, candidateCode);
        const peerReview = await this._requestSomaPeerConsent({
            filePath: audit.filePath,
            rationale: resolvedRationale,
            diffPreview,
            sandboxReceipt
        });

        const proposalId = `soma_rsi_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const verified = Boolean(peerReview.approved);
        const proposal = {
            proposalId,
            createdAt: new Date().toISOString(),
            status: verified ? 'verified' : 'denied_by_soma',
            verified,
            filePath: audit.filePath,
            rationale: resolvedRationale,
            originalSha256: audit.originalSha256,
            candidateSha256: normalizeLfSha256(candidateCode),
            candidateCode,
            diffPreview,
            gates: {
                lintPassed: true,
                sandboxPassed: true,
                somaApproved: verified
            },
            staticGate,
            sandboxReceipt: {
                success: sandboxReceipt.success,
                syntaxChecks: sandboxReceipt.syntaxChecks,
                lineDeltas: sandboxReceipt.lineDeltas,
                stdout: String(sandboxReceipt.stdout || '').slice(0, 1200),
                durationMs: sandboxReceipt.durationMs
            },
            peerReview
        };

        this.proposals.set(proposalId, proposal);
        this._saveProposals();

        if (!verified) {
            return {
                success: false,
                stage: 'soma_peer_consent',
                proposalId,
                filePath: audit.filePath,
                error: peerReview.reason || peerReview.rationale || 'SOMA Queen denied proposal',
                proposal
            };
        }

        if (autoApply) {
            return await this.applyVerified(proposalId, { notify });
        }

        return {
            success: true,
            proposalId,
            status: 'verified',
            filePath: audit.filePath,
            rationale: resolvedRationale,
            staticGate,
            sandboxReceipt: proposal.sandboxReceipt,
            peerReview
        };
    }

    async applyVerified(proposalId, { notify = true } = {}) {
        const proposal = this.proposals.get(proposalId);
        if (!proposal) {
            return { success: false, error: `Unknown SOMA RSI proposalId: ${proposalId}` };
        }
        if (!proposal.verified || !proposal.gates?.lintPassed || !proposal.gates?.sandboxPassed || !proposal.gates?.somaApproved) {
            return { success: false, error: `Proposal ${proposalId} has not passed all 3 verification & SOMA consent gates` };
        }

        const sbx = this._getSandboxActions();
        const applyRes = await sbx.apply_soma_verified({
            filePath: proposal.filePath,
            newCode: proposal.candidateCode,
            expectedSha256: proposal.originalSha256,
            proposalId
        });

        if (!applyRes?.success) {
            proposal.status = 'apply_failed';
            proposal.applyError = applyRes?.error || 'apply_soma_verified failed';
            this._saveProposals();
            return {
                success: false,
                proposalId,
                filePath: proposal.filePath,
                rolledBack: Boolean(applyRes?.rolledBack),
                error: proposal.applyError
            };
        }

        proposal.status = 'applied';
        proposal.appliedAt = new Date().toISOString();
        proposal.backupPath = applyRes.backupPath;
        proposal.afterSha256 = applyRes.afterSha256;
        this._saveProposals();

        const receipt = {
            proposalId,
            appliedAt: proposal.appliedAt,
            filePath: proposal.filePath,
            rationale: proposal.rationale,
            beforeSha256: applyRes.beforeSha256,
            afterSha256: applyRes.afterSha256,
            backupPath: applyRes.backupPath,
            staticGate: proposal.staticGate,
            sandboxReceipt: proposal.sandboxReceipt,
            peerReview: proposal.peerReview
        };
        const receiptFile = path.join(this.deploymentsDir, `${proposalId}-receipt.json`);
        fs.writeFileSync(receiptFile, JSON.stringify(receipt, null, 2), 'utf8');

        // Best-effort log outcome back to SOMA
        this.fetchImpl(`${this.somaUrl}/api/soma/modification-result`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                taskId: proposalId,
                approvedBy: 'SOMA_peer_review_and_MAX_RSI',
                applied: true,
                file: proposal.filePath,
                rationale: proposal.rationale
            })
        }).catch(() => {});

        if (notify && this.max?.notifier?.sendReceipt) {
            await this.max.notifier.sendReceipt({
                title: `SOMA Upgrade Applied (${proposal.filePath})`,
                status: 'completed',
                summary: `${proposal.rationale} | Sandbox: ${proposal.sandboxReceipt.durationMs}ms | Judge: SOMA Queen (risk ${proposal.peerReview.riskSeverity})`,
                dm: true
            }).catch(() => {});
        }

        return {
            success: true,
            status: 'applied',
            proposalId,
            receiptFile,
            ...receipt
        };
    }

    async rollback(proposalId) {
        const proposal = this.proposals.get(proposalId);
        if (!proposal?.backupPath) {
            return { success: false, error: `No applied backup found for proposal ${proposalId}` };
        }
        const sbx = this._getSandboxActions();
        const res = await sbx.rollback_soma({
            filePath: proposal.filePath,
            backupPath: proposal.backupPath
        });
        if (!res?.success) {
            return { success: false, proposalId, error: res?.error || 'Rollback failed' };
        }
        proposal.status = 'rolled_back';
        proposal.rolledBackAt = new Date().toISOString();
        this._saveProposals();
        return {
            success: true,
            status: 'rolled_back',
            proposalId,
            filePath: proposal.filePath,
            restoredSha256: res.restoredSha256,
            matchesOriginal: res.restoredSha256 === proposal.originalSha256
        };
    }

    listProposals(limit = 15) {
        return [...this.proposals.values()].slice(-limit).reverse().map(({ candidateCode, ...rest }) => rest);
    }

    async scanStubs({ dirs = ['arbiters', 'core', 'microagents'], limit = 25 } = {}) {
        const sbx = this._getSandboxActions();
        const probes = [
            { pattern: 'not implemented', weight: 3 },
            { pattern: 'placeholder', weight: 2 },
            { pattern: 'falling back to stub', weight: 2 },
            { pattern: 'TODO:', weight: 1 },
            { pattern: 'FIXME:', weight: 2 }
        ];

        const byFile = new Map();
        const now = Date.now();

        for (const dir of dirs) {
            for (const probe of probes) {
                const res = await sbx.inspect_soma({ dir, pattern: probe.pattern });
                if (!res?.success) continue;
                for (const match of res.matches || []) {
                    const file = String(match.file || '').replace(/\\/g, '/');
                    if (!file || IMMUTABLE_SOMA_FILE_RE.test(file) || SOMA_SCANNER_SELF_RE.test(file)) continue;
                    // Ignore regex pattern definitions, SQL ? placeholder arrays, and abstract base throw lines
                    if (/const\s+\w*PATTERN\w*\s*=|\bconst\s+placeholders\s*=|must be implemented by child class/i.test(match.text || '')) continue;

                    let entry = byFile.get(file);
                    if (!entry) {
                        const cooldownUntil = this._fileCooldowns.get(file) || 0;
                        entry = {
                            filePath: file,
                            score: 0,
                            onCooldown: cooldownUntil > now,
                            findings: [],
                            seenLines: new Set()
                        };
                        byFile.set(file, entry);
                    }
                    const lineKey = `${match.line}`;
                    if (!entry.seenLines.has(lineKey)) {
                        entry.seenLines.add(lineKey);
                        entry.score += probe.weight;
                        entry.findings.push({
                            line: match.line,
                            pattern: probe.pattern,
                            text: match.text
                        });
                    }
                }
            }
        }

        // Deduplicate .cjs shadow files when a .js ESM counterpart is already present
        for (const key of [...byFile.keys()]) {
            if (key.endsWith('.cjs')) {
                const esmSibling = key.slice(0, -4) + '.js';
                if (byFile.has(esmSibling)) {
                    byFile.delete(key);
                }
            }
        }

        const targets = [...byFile.values()]
            .map(({ seenLines, ...rest }) => rest)
            .sort((a, b) => b.score - a.score || b.findings.length - a.findings.length)
            .slice(0, Math.max(1, Number(limit) || 25));

        try {
            fs.mkdirSync(this.deploymentsDir, { recursive: true });
            fs.writeFileSync(
                path.join(this.deploymentsDir, 'latest_stub_scan.json'),
                JSON.stringify({ scannedAt: new Date().toISOString(), totalTargets: targets.length, targets }, null, 2),
                'utf8'
            );
        } catch {}

        return {
            success: true,
            scannedAt: new Date().toISOString(),
            totalTargets: targets.length,
            targets
        };
    }

    async _synthesizeEditsAndTestWithBrain(audit, findings = []) {
        const brain = (this.max?.agentBrain && this.max.agentBrain._ready !== false)
            ? this.max.agentBrain
            : this.max?.brain;
        if (!brain?.think) {
            throw new Error('MAX brain unavailable for autonomous SOMA sweep');
        }

        const findingLines = findings.map(f => `  - L${f.line} (${f.pattern}): ${f.text}`).join('\n');
        const prompt = [
            'You are MAX executing an autonomous, zero-theatre upgrade on a SOMA file.',
            `Target File: ${audit.filePath} (${audit.totalLines} lines)`,
            `Detected Stubs / Placeholders:\n${findingLines || '  - General stub audit'}`,
            `Preserved Exports Required: ${audit.exports.join(', ') || 'none'}`,
            '',
            'CURRENT FILE CONTENT:',
            '```javascript',
            audit.content,
            '```',
            '',
            'Return ONLY valid JSON with:',
            '1. "rationale": one concise sentence explaining the real logic replacing the stub(s).',
            '2. "edits": [{"target":"exact character-for-character snippet from file","replacement":"complete working replacement"}]',
            `3. "behaviorTest": a self-contained Node ESM script (__verify_sweep.mjs) that imports "./${audit.filePath}", exercises the upgraded logic, asserts real non-placeholder behavior, and calls process.exit(0) on success.`
        ].join('\n');

        const res = await brain.think(prompt, {
            tier: 'code',
            temperature: 0.1,
            maxTokens: 5000,
            skipInlineTools: true
        });
        const parsed = parseJsonObject(res?.text || res?.response || '');
        if (!Array.isArray(parsed.edits) || parsed.edits.length === 0) {
            throw new Error('Brain sweep synthesis returned no edits');
        }
        return parsed;
    }

    async runAutonomousSweep({ maxTargets = 1, autoApply = true, notify = true } = {}) {
        const scan = await this.scanStubs({ limit: 25 });
        const eligible = (scan.targets || []).filter(t => !t.onCooldown);
        if (eligible.length === 0) {
            return { success: true, swept: 0, message: 'No eligible un-cooled-down SOMA stub targets found', targets: scan.targets };
        }

        const results = [];
        for (const target of eligible.slice(0, Math.max(1, Number(maxTargets) || 1))) {
            this._fileCooldowns.set(target.filePath, Date.now() + this.cooldownMs);
            try {
                const audit = await this.auditFile(target.filePath);
                if (!audit.success) {
                    results.push({ filePath: target.filePath, success: false, error: audit.error });
                    continue;
                }
                const synth = await this._synthesizeEditsAndTestWithBrain(audit, target.findings);
                const testFiles = synth.behaviorTest
                    ? { '__verify_sweep.mjs': String(synth.behaviorTest) }
                    : {};
                const testCommand = synth.behaviorTest ? 'node __verify_sweep.mjs' : '';

                const upgradeRes = await this.proposeAndVerify({
                    filePath: target.filePath,
                    rationale: synth.rationale,
                    edits: synth.edits,
                    testFiles,
                    testCommand,
                    autoApply,
                    notify
                });
                results.push({ filePath: target.filePath, ...upgradeRes });
            } catch (err) {
                results.push({ filePath: target.filePath, success: false, error: err.message });
            }
        }

        return {
            success: results.some(r => r.success),
            swept: results.length,
            results
        };
    }
}

export function createSomaRsiTool(max) {
    const getEngine = () => max?.somaRsi || new SomaRsiEngine(max);
    return {
        name: 'soma_rsi',
        description: `Safely scan SOMA for stubbed/placeholder code, audit files, stage-test upgrades on Machine A, obtain SOMA Queen peer consent, and atomically apply or roll back upgrades.
Actions:
  - scan_stubs: { dirs, limit } -> scan SOMA over LAN and return ranked stub/placeholder targets
  - sweep: { maxTargets, autoApply, notify } -> autonomously upgrade top stubbed SOMA file(s) through all 4 safety gates
  - audit: { filePath } -> inspect SOMA file, SHA-256 lock, exports, stub count, and ESLint status
  - upgrade: { filePath, instruction, edits, testFiles, testCommand, autoApply } -> run all gates and optionally apply
  - apply: { proposalId } -> atomically apply a verified proposal with backup + SHA-256 lock + /health check
  - rollback: { proposalId } -> restore byte-for-byte backup on Machine A
  - list: { limit } -> list recent SOMA RSI proposals and receipts`,
        actions: {
            scan_stubs: (args = {}) => getEngine().scanStubs(args),
            sweep: (args = {}) => getEngine().runAutonomousSweep(args),
            audit: (args = {}) => getEngine().auditFile(args.filePath),
            upgrade: (args = {}) => getEngine().proposeAndVerify(args),
            apply: (args = {}) => getEngine().applyVerified(args.proposalId, args),
            rollback: (args = {}) => getEngine().rollback(args.proposalId),
            list: (args = {}) => ({ success: true, proposals: getEngine().listProposals(args.limit) })
        }
    };
}

export default SomaRsiEngine;
