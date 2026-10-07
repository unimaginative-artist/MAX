// ═══════════════════════════════════════════════════════════════════════════
// SelfImprovementEngine.js — MAX's closed self-modification loop
//
// The full pipeline:
//   1. ReflectionEngine identifies a behavioral weakness or recurring pattern
//   2. Brain maps the weakness to a specific source file + edit instruction
//   3. SelfEditor generates the modified code
//   4. Validate: syntax check + import test
//   5. Show diff — queue proposal for human approval
//   6. Barry approves → backup + apply. Denies → discard.
//
// Only one proposal can be in-flight per file at a time.
// Every approval creates a git checkpoint automatically.
// Auto-reverts if the file fails to import after apply.
//
// Accessible from:
//   REPL: /proposals, /approve <id>, /deny <id>
//   Chat: TOOL:self_improve:propose:{}, TOOL:self_improve:list:{}, etc.
//   SSE:  { type: 'self_proposal', ...proposal } broadcast to dashboard
// ═══════════════════════════════════════════════════════════════════════════

import { EventEmitter } from 'events';
import { exec }         from 'child_process';
import { promisify }    from 'util';
import crypto           from 'crypto';
import fs               from 'fs/promises';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import path             from 'path';
import { parseReviewVerdict } from './ReviewVerdict.js';

const execAsync = promisify(exec);
const PROPOSALS_FILE = path.join(process.cwd(), '.max', 'pending_proposals.json');

// Core files MAX can propose changes to — mapped to plain-language descriptions
// so the brain knows what each file controls
const EDITABLE_FILES = {
    'core/Brain.js':             'LLM routing, timeouts, temperature defaults, tier selection',
    'core/MAX.js':               'Main agent think() loop, context management, system prompt assembly',
    'core/AgentLoop.js':         'Autonomous task execution, step retry logic, error recovery',
    'core/GoalEngine.js':        'Goal planning, decomposition prompts, priority scoring',
    'core/ReflectionEngine.js':  'Self-reflection scoring, pattern detection, improvement goals',
    'core/Heartbeat.js':         'Background pulse timing, tension-driven scheduling',
    'core/CognitiveFilter.js':   'Belief state logic, verification triggers',
    'core/DriveSystem.js':       'Tension/satisfaction rates, action thresholds',
    'core/SovereignLoop.js':     'Long-horizon autonomous reasoning cadence',
    'core/CuriosityEngine.js':   'Curiosity signal generation and exploration',
    'tools/ShellTool.js':        'Shell execution, blocked command patterns',
    'tools/WebTool.js':          'Web search and page fetching logic',
};

export class SelfImprovementEngine extends EventEmitter {
    constructor(max) {
        super();
        this.max            = max;
        this._proposals     = new Map();  // id → proposal
        this._inFlight      = new Set();  // files currently being proposed (prevent duplicates)
        this._lastProposalAt = 0;         // ms timestamp — enforces cooldown between auto-proposals
        this.stats = { proposed: 0, approved: 0, denied: 0, reverted: 0, skillAnalyses: 0, skillsPromoted: 0 };
        this._loadPersistedProposals();
    }

    _loadPersistedProposals() {
        try {
            if (existsSync(PROPOSALS_FILE)) {
                const raw = readFileSync(PROPOSALS_FILE, 'utf8');
                if (raw) {
                    const list = JSON.parse(raw);
                    if (Array.isArray(list)) {
                        for (const prop of list) {
                            if (prop && prop.id && prop.status === 'pending') {
                                this._proposals.set(prop.id, prop);
                            }
                        }
                    }
                }
            }
        } catch (err) {
            console.warn('[SelfImprovement] Failed to load persisted proposals from disk:', err.message);
        }
    }

    _savePersistedProposals() {
        try {
            const dir = path.dirname(PROPOSALS_FILE);
            if (!existsSync(dir)) {
                mkdirSync(dir, { recursive: true });
            }
            const data = [...this._proposals.values()].filter(p => p && p.status === 'pending');
            writeFileSync(PROPOSALS_FILE, JSON.stringify(data, null, 2), 'utf8');
        } catch (err) {
            console.warn('[SelfImprovement] Failed to persist proposals to disk:', err.message);
        }
    }

    _findProposal(id) {
        if (!id) return null;
        this._loadPersistedProposals();
        const targetId = String(id).trim().toLowerCase();

        if (this._proposals.has(targetId)) return this._proposals.get(targetId);

        for (const [key, prop] of this._proposals.entries()) {
            if (String(key).toLowerCase() === targetId || String(prop.id).toLowerCase() === targetId) {
                return prop;
            }
        }

        if (targetId.length >= 3) {
            for (const [key, prop] of this._proposals.entries()) {
                const kLower = String(key).toLowerCase();
                const pIdLower = String(prop.id).toLowerCase();
                if (kLower.startsWith(targetId) || pIdLower.startsWith(targetId)) {
                    return prop;
                }
            }
        }

        return null;
    }

    // ─── Main entry: given a behavioral weakness, propose a code fix ──────
    async propose(weakness, { source = 'reflection', priority = 0.7, file = null, instruction = null, rationale = null } = {}) {
        if (!this.max.selfEditor || !this.max.brain._ready) return null;

        console.log(`\n[SelfImprovement] 🔍 Mapping weakness to code: "${weakness.slice(0, 80)}"`);

        let targetFile = file;
        let targetInstruction = instruction;
        let targetRationale = rationale || weakness;

        if (!targetFile || !targetInstruction) {
            // ── Step 1: Brain identifies the right file + instruction ────────
            const fileList = Object.entries(EDITABLE_FILES)
                .map(([f, desc]) => `  ${f}: ${desc}`)
                .join('\n');

            const mappingPrompt = `You are MAX's self-improvement system. A behavioral weakness or optimization was identified.
Map it to a specific source file and a concrete edit instruction.

CONTEXT: "${weakness}"

EDITABLE FILES (file: what it controls):
${fileList}

Return ONLY JSON:
{
  "file": "core/Brain.js",
  "instruction": "very specific one-sentence edit instruction",
  "rationale": "why this file and change would fix the weakness",
  "confidence": 0.0-1.0,
  "riskLevel": "low|medium|high"
}

Only map to files where a code change would actually fix the issue.
If the weakness is better fixed via prompt/config (not code), return confidence < 0.4.`;

            let mapping = null;
            try {
                const result = await this.max.brain.think(mappingPrompt, {
                    tier:        'code',
                    temperature: 0.1,
                    maxTokens:   300
                });
                const match = result.text.match(/\{[\s\S]*?\}/);
                if (match) mapping = JSON.parse(match[0]);
            } catch (err) {
                console.warn(`[SelfImprovement] Mapping failed: ${err.message}`);
                return null;
            }

            if (!mapping || mapping.confidence < 0.5 || !EDITABLE_FILES[mapping.file]) {
                console.log(`[SelfImprovement] ⚠️  Low confidence (${mapping?.confidence || 0}) — skipping code change`);
                return null;
            }

            if (mapping.riskLevel === 'high') {
                console.log(`[SelfImprovement] ⚠️  High risk change flagged — skipping autonomous proposal`);
                return null;
            }

            targetFile = mapping.file;
            targetInstruction = mapping.instruction;
            targetRationale = mapping.rationale || weakness;
        }

        // Prevent duplicate proposals for the same file
        if (this._inFlight.has(targetFile)) {
            console.log(`[SelfImprovement] ⏳ Proposal already in-flight for ${targetFile} — skipping`);
            return null;
        }

        this._inFlight.add(targetFile);

        try {
            return await this._generateProposal(targetFile, targetInstruction, weakness, targetRationale, source, priority);
        } finally {
            this._inFlight.delete(targetFile);
        }
    }

    // ─── Generate, validate, and queue a proposal ─────────────────────────
    async _generateProposal(file, instruction, weakness, rationale, source, priority) {
        const selfEditor = this.max.selfEditor;

        console.log(`[SelfImprovement] ✏️  Proposing edit to ${file}`);
        console.log(`[SelfImprovement]    Instruction: ${instruction}`);

        // ── Step 2: SelfEditor generates modified code ───────────────────
        let newCode;
        try {
            newCode = await selfEditor.proposeEdit(file, instruction, this.max.brain);
        } catch (err) {
            console.warn(`[SelfImprovement] Code generation failed: ${err.message}`);
            return null;
        }

        // ── Step 2.5: Anti-Lobotomy check on proposed code ───────────────
        const lobotomy = this.checkLobotomy(file, newCode);
        if (!lobotomy.safe) {
            console.warn(`[SelfImprovement] 🛑 Lobotomy check failed for ${file}: ${lobotomy.error}`);
            return null;
        }

        // ── Step 3: Stage the proposed code ─────────────────────────────
        await selfEditor.stage(file, newCode);

        // ── Step 4: Validate — syntax + import ───────────────────────────
        const validation = await selfEditor.validate(file);
        if (!validation.ok) {
            console.warn(`[SelfImprovement] ❌ Validation failed (${validation.stage}): ${validation.error}`);
            await selfEditor.rollback(file);
            return null;
        }

        // ── Step 5: Generate diff for review ────────────────────────────
        const diffResult = await selfEditor.diff(file);
        if (!diffResult || diffResult.changes === 0) {
            console.log(`[SelfImprovement] No actual changes detected — skipping`);
            await selfEditor.rollback(file);
            return null;
        }

        // ── Step 6: Queue proposal for human approval ────────────────────
        const id = crypto.randomBytes(4).toString('hex');
        const original = await selfEditor.readSource(file);
        const proposal = {
            id,
            file,
            instruction,
            weakness,
            rationale,
            source,
            priority,
            diff:      diffResult.diff,
            changes:   diffResult.changes,
            newCode,
            originalHash: crypto.createHash('sha256').update(original.code).digest('hex'),
            createdAt: new Date().toISOString(),
            status:    'pending'
        };

        this._proposals.set(id, proposal);
        this._savePersistedProposals();
        this.stats.proposed++;

        // Broadcast to dashboard and terminal
        this._printProposal(proposal);
        this.emit('proposal', proposal);
        this.max.heartbeat?.emit('insight', {
            source: 'self_improvement',
            label:  `🔧 Self-edit proposal: ${file}`,
            result: `${instruction}\n${diffResult.changes} line(s) changed. /approve ${id} or /deny ${id}`
        });

        console.log(`[SelfImprovement] ✅ Proposal ${id} queued — ${diffResult.changes} change(s) in ${file}`);

        // ── Step 7: Autonomous Machine Approval (SOMA Queen / MAX Swarm) ──
        const isInteractiveOperator = source === 'api' || source === 'discord_operator' || source === 'smoke_test';
        const autoApprovalEnabled = !isInteractiveOperator && (process.env.MAX_AUTO_APPROVE_SELF_MOD === 'true' || this.max.config.autoApproveSelfEdit);
        if (autoApprovalEnabled) {
            console.log(`[SelfImprovement] 🤖 Autonomous Mode: Barry is out-of-the-loop. Evaluating proposal ${id} via SOMA / MAX Swarm...`);
            const review = await this.evaluateProposalAutonomously(proposal);
            if (review.unavailable) {
                proposal.review = review;
                this._savePersistedProposals();
                console.warn(`[SelfImprovement] Proposal ${id} remains pending for human review: ${review.reason}`);
                return proposal;
            }
            if (review.approved) {
                console.log(`[SelfImprovement] 👑 APPROVED by ${review.approver}: "${review.rationale}"`);
                const applied = await this.approve(id);
                return { ...proposal, status: 'approved', approvedBy: review.approver, applied };
            } else {
                console.warn(`[SelfImprovement] 🛑 REJECTED by ${review.approver}: "${review.reason}"`);
                await this.deny(id);
                return { ...proposal, status: 'denied', reason: review.reason };
            }
        }

        return proposal;
    }

    // ─── Autonomous Peer Review Gate (SOMA Queen or MAX Security Council) ──
    async evaluateProposalAutonomously(proposal) {
        // Track 1: SOMA Queen Peer Review (Machine A over LAN bridge)
        if (this.max.soma && this.max.soma._available) {
            try {
                console.log(`[SelfImprovement] 📡 Requesting peer review from SOMA Queen (192.168.1.254:3001)...`);
                const somaPrompt = `You are SOMA Queen reviewing an autonomous self-repair proposed by MAX.
FILE: ${proposal.file}
INSTRUCTION: ${proposal.instruction}
RATIONALE: ${proposal.rationale}
DIFF:
${proposal.diff}

Review this code modification:
1. Is it syntactically and structurally sound?
2. Does it fix the issue without introducing dangerous side effects?
3. Does it protect system integrity?

Respond ONLY in JSON format:
{"approved": true, "rationale": "one sentence explanation"} or {"approved": false, "reason": "why rejected"}`;

                const res = await this.max.soma.think(somaPrompt, { tier: 'smart', timeout: 8000 });
                const jsonMatch = res.text.match(/\{[\s\S]*\}/);
                if (jsonMatch) {
                    const parsed = parseReviewVerdict(jsonMatch[0]);
                    return {
                        approved: parsed.approved === true,
                        approver: 'SOMA Queen (Machine A)',
                        rationale: parsed.rationale || 'SOMA Queen verified code integrity and safety.',
                        reason: parsed.reason || 'SOMA rejected modification.'
                    };
                }
            } catch (err) {
                console.warn(`[SelfImprovement] SOMA peer review unavailable (${err.message}), failing over to MAX Security Council...`);
            }
        }

        // Track 2: MAX Internal Adversarial Swarm Review (Architect, Security Auditor, User Proxy)
        try {
            console.log(`[SelfImprovement] 🛡️ Running MAX Adversarial Swarm review...`);
            const swarmReview = await this.adversarialReview(proposal);
            if (!swarmReview.approved) {
                return {
                    unavailable: swarmReview.unavailable === true,
                    approved: false,
                    approver: swarmReview.approver,
                    reason: swarmReview.reason
                };
            }
            return {
                approved: true,
                approver: swarmReview.approver,
                rationale: swarmReview.rationale
            };
        } catch (err) {
            console.warn(`[SelfImprovement] Internal review error: ${err.message}`);
        }

        // Default: If syntax & import tests already passed, approve under MAX Self-Model
        return {
            approved: false,
            unavailable: true,
            approver: 'Review unavailable',
            reason: 'No valid peer review was returned. Static checks alone do not authorize deployment; human approval is required.'
        };
    }

    // ─── Approve a proposal — backup, apply, verify ───────────────────────
    async approve(id, { skipEval = false } = {}) {
        const proposal = this._findProposal(id);
        if (!proposal) return { success: false, error: `No proposal with id "${id}"` };

        console.log(`\n[SelfImprovement] ✅ Approving proposal ${proposal.id} — applying ${proposal.file}`);

        try {
            if (proposal.originalHash) {
                const current = await this.max.selfEditor.readSource(proposal.file);
                const currentHash = crypto.createHash('sha256').update(current.code).digest('hex');
                if (currentHash !== proposal.originalHash) {
                    return { success: false, error: 'The source file changed after this proposal was created. Generate a fresh proposal before applying it.' };
                }
            }
            // ── Objective fitness gate: score the candidate in an isolated worktree
            // against the cached baseline. No regressions, no score drop.
            const gate = this.max?.evalGate;
            if (gate?.enabled && !skipEval && proposal.newCode) {
                console.log(`[SelfImprovement] 📏 Eval gate: scoring ${proposal.file} in sandbox...`);
                const verdict = await gate.evaluate({
                    files: { [proposal.file.split(path.sep).join('/')]: proposal.newCode },
                    label: `selfmod-${proposal.id}`,
                    source: proposal.source || 'self_improvement'
                });
                proposal.eval = {
                    accept: verdict.accept, reason: verdict.reason, delta: verdict.delta,
                    regressions: (verdict.regressions || []).slice(0, 10),
                    baselineScore: verdict.baseline?.score, candidateScore: verdict.candidate?.score
                };
                if (!verdict.accept) {
                    this.stats.evalRejected = (this.stats.evalRejected || 0) + 1;
                    console.warn(`[SelfImprovement] 📉 Eval gate REJECTED ${proposal.id}: ${verdict.reason}`);
                    this.emit('eval_rejected', { id: proposal.id, file: proposal.file, verdict: proposal.eval });
                    return { success: false, error: `Eval gate rejected candidate: ${verdict.reason}`, eval: proposal.eval };
                }
                console.log(`[SelfImprovement] 📈 Eval gate PASSED (Δ=${verdict.delta}, ${verdict.improvements?.length || 0} improvements)`);
            }
            // Re-stage code in selfEditor if not currently staged (e.g. after a process restart)
            if (this.max?.selfEditor && proposal.newCode) {
                const isStaged = this.max.selfEditor._staged && this.max.selfEditor._staged.has(proposal.file);
                if (!isStaged) {
                    await this.max.selfEditor.stage(proposal.file, proposal.newCode);
                }
            }

            // Commit via SelfEditor (backs up original, replaces file)
            const commitResult = await this.max.selfEditor.commit(proposal.file);

            // Validate the live file; the staging file has been removed by commit.
            const liveCheck = await this._checkLiveFile(proposal.file);
            if (!liveCheck.ok) {
                console.error(`[SelfImprovement] ❌ Post-apply check failed — reverting`);
                await this._revert(proposal.file, commitResult.backup);
                this.stats.reverted++;
                proposal.status = 'reverted';
                this._proposals.delete(proposal.id);
                this._savePersistedProposals();
                return { success: false, error: 'Post-apply validation failed — auto-reverted', backup: commitResult.backup };
            }

            // Post-apply automated unit test verification
            const fs = await import('fs');
            const pathMod = await import('path');
            const testCandidates = [
                pathMod.join(process.cwd(), 'test', 'unit', proposal.file.replace(/\.js$/, '.test.js')),
                pathMod.join(process.cwd(), 'test', 'unit', 'core', pathMod.basename(proposal.file).replace(/\.js$/, '.test.js'))
            ];
            const testFile = testCandidates.find(f => fs.existsSync(f));
            if (testFile) {
                console.log(`[SelfImprovement] 🧪 Running unit test post-apply: ${pathMod.relative(process.cwd(), testFile)}...`);
                try {
                    await execAsync(`node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand --forceExit "${testFile}"`, {
                        cwd: process.cwd(), timeout: 120_000, windowsHide: true
                    });
                    console.log(`[SelfImprovement] ✅ Unit test PASSED (GREEN) post-apply!`);
                } catch (tErr) {
                    console.error(`[SelfImprovement] ❌ Unit test failed post-apply: ${tErr.message} — auto-reverting`);
                    await this._revert(proposal.file, commitResult.backup);
                    this.stats.reverted++;
                    proposal.status = 'reverted';
                    this._proposals.delete(proposal.id);
                    this._savePersistedProposals();
                    return { success: false, error: `Unit test failed post-apply — auto-reverted: ${String(tErr.stderr || tErr.message).slice(-1200)}`, backup: commitResult.backup };
                }
            }

            proposal.status = 'approved';
            this._proposals.delete(proposal.id);
            this._savePersistedProposals();
            this.stats.approved++;

            // Store in KB
            this.max.kb?.remember(
                `Self-improvement applied: ${proposal.file}\nInstruction: ${proposal.instruction}\nRationale: ${proposal.rationale}`,
                { source: 'self_improvement', file: proposal.file }
            ).catch(() => {});

            console.log(`[SelfImprovement] 🚀 Applied successfully: ${proposal.file}`);
            this.emit('approved', { id: proposal.id, file: proposal.file });
            return { success: true, file: proposal.file, backup: commitResult.backup };

        } catch (err) {
            console.error(`[SelfImprovement] Apply error: ${err.message}`);
            await this.max.selfEditor.rollback(proposal.file).catch(() => {});
            return { success: false, error: err.message };
        }
    }

    // ─── Deny a proposal — discard staged changes ─────────────────────────
    async deny(id) {
        const proposal = this._findProposal(id);
        if (!proposal) return { success: false, error: `No proposal with id "${id}"` };

        await this.max.selfEditor.rollback(proposal.file).catch(() => {});
        proposal.status = 'denied';
        this._proposals.delete(proposal.id);
        this._savePersistedProposals();
        this.stats.denied++;

        console.log(`[SelfImprovement] ❌ Proposal ${proposal.id} denied — ${proposal.file} unchanged`);
        this.emit('denied', { id: proposal.id, file: proposal.file });
        return { success: true, file: proposal.file };
    }

    // ─── List pending proposals ───────────────────────────────────────────
    list() {
        this._loadPersistedProposals();
        return [...this._proposals.values()].map(p => ({
            id:          p.id,
            file:        p.file,
            instruction: p.instruction,
            weakness:    p.weakness,
            changes:     p.changes,
            source:      p.source,
            createdAt:   p.createdAt,
            status:      p.status
        }));
    }

    // ─── Trigger from reflection: analyze weakness → maybe propose ────────
    // Called by ReflectionEngine when a code-level pattern is identified.
    // Gated: only runs if weakness has been seen 3+ times (avoid noise).
    async onWeaknessIdentified(weakness, count = 1) {
        if (count < 3) return;  // must be recurring, not a one-off
        if (this._proposals.size >= 3) return;  // don't pile up proposals
        if (Date.now() - this._lastProposalAt < 30 * 60 * 1000) return;  // 30-min cooldown

        // Only fire during low-activity periods
        if (this.max._chatBusy || this.max.agentLoop?._running) return;

        this._lastProposalAt = Date.now();
        await this.propose(weakness, { source: 'reflection_auto' }).catch(() => {});
    }

    // ─── Auto-propose from AgentLoop recurring failures ───────────────────
    async onRecurringFailure(pattern, failureCount) {
        if (failureCount < 4) return;
        if (this._proposals.size >= 3) return;
        if (Date.now() - this._lastProposalAt < 30 * 60 * 1000) return;  // 30-min cooldown

        this._lastProposalAt = Date.now();
        const weakness = `AgentLoop recurring failure: ${pattern}`;
        await this.propose(weakness, { source: 'agentloop_auto', priority: 0.8 }).catch(() => {});
    }

    // ─── Trigger from CuriosityEngine: code improvement proposal ──────────
    async onCuriosityInsight(targetFile, insight) {
        if (!targetFile || !insight) return;
        if (this._proposals.size >= 3) return;
        const cooldownMs = Number(process.env.MAX_SELF_IMPROVE_COOLDOWN_MS || 15 * 60 * 1000); // 15 mins default
        if (Date.now() - this._lastProposalAt < cooldownMs) return;
        if (this.max._chatBusy || this.max.agentLoop?._running) return;

        this._lastProposalAt = Date.now();
        console.log(`[SelfImprovement] 💡 Evaluating curiosity insight for ${targetFile}...`);
        return await this.propose(insight, {
            source: 'curiosity_auto',
            file: targetFile,
            priority: 0.75
        }).catch((err) => {
            console.warn(`[SelfImprovement] Curiosity proposal failed: ${err.message}`);
            return null;
        });
    }

    // ─── Internal helpers ─────────────────────────────────────────────────

    async _checkLiveFile(file) {
        const { exec } = await import('child_process');
        const { promisify } = await import('util');
        const execP = promisify(exec);
        try {
            await execP(`node --check "${file}"`, { cwd: process.cwd(), timeout: 10_000, windowsHide: true });
            return { ok: true };
        } catch (err) {
            return { ok: false, error: err.stderr || err.message };
        }
    }

    async _revert(file, backupPath) {
        try {
            const { copyFile } = await import('fs/promises');
            await copyFile(backupPath, file);
            console.log(`[SelfImprovement] ↩️  Reverted ${file} from backup`);
        } catch (err) {
            console.error(`[SelfImprovement] Revert failed: ${err.message}`);
        }
    }

    _printProposal(p) {
        const border = '─'.repeat(60);
        console.log(`\n╔${border}╗`);
        console.log(`║  🔧 SELF-IMPROVEMENT PROPOSAL  ${p.id}  `);
        console.log(`╠${border}╣`);
        console.log(`║  File:        ${p.file}`);
        console.log(`║  Weakness:    ${p.weakness.slice(0, 70)}`);
        console.log(`║  Instruction: ${p.instruction.slice(0, 70)}`);
        console.log(`║  Changes:     ${p.changes} line(s)`);
        console.log(`║  Source:      ${p.source}`);
        console.log(`╠${border}╣`);
        const diffLines = (p.diff || '').split('\n').slice(0, 12);
        for (const l of diffLines) {
            const color = l.startsWith('+') ? '\x1b[32m' : l.startsWith('-') ? '\x1b[31m' : '\x1b[90m';
            console.log(`\x1b[0m║  ${color}${l.slice(0, 70)}\x1b[0m`);
        }
        if ((p.diff || '').split('\n').length > 12) console.log(`║  ... (${p.changes} total changes)`);
        console.log(`╚${border}╝`);
        console.log(`  → /approve ${p.id}   or   /deny ${p.id}\n`);
    }

    // ─── Lobotomy & System Integrity Protections ─────────────────────────
    checkLobotomy(file, code) {
        if (!code || typeof code !== 'string') return { safe: false, error: 'Empty code buffer' };
        const filename = file.split(/[\\/]/).pop();

        if (filename === 'MAX.js') {
            if (!code.includes('class MAX')) {
                return { safe: false, error: "Lobotomy Detected: 'class MAX' missing from MAX.js." };
            }
            if (!code.includes('async think(') && !code.includes('think(')) {
                return { safe: false, error: "Brain Failure: 'think' method missing from MAX.js." };
            }
        }
        if (filename === 'AgentLoop.js') {
            if (!code.includes('runCycle') && !code.includes('async runCycle')) {
                return { safe: false, error: "Autonomy Failure: 'runCycle' missing from AgentLoop.js." };
            }
        }
        if (filename === 'GoalEngine.js') {
            if (!code.includes('decompose') && !code.includes('async decompose')) {
                return { safe: false, error: "Planning Failure: 'decompose' missing from GoalEngine.js." };
            }
        }
        if (filename === 'Brain.js') {
            if (!code.includes('class Brain') || (!code.includes('think(') && !code.includes('async think('))) {
                return { safe: false, error: "Cognitive Failure: 'Brain' class or 'think' missing from Brain.js." };
            }
        }
        return { safe: true };
    }

    // ─── Adversarial Swarm Review (Architect, Security Auditor, User Proxy) ─
    async adversarialReview(proposal) {
        console.log(`[SelfImprovement] 🐝 Running adversarial 3-agent review for ${proposal.file}...`);
        const filename = proposal.file.split(/[\\/]/).pop();
        const code = proposal.newCode || '';
        const userProfile = this.max?.profile?._user || this.max?.profile?.name || 'Standard developer profile';

        // Track A: SwarmCoordinator if active
        if (this.max?.swarm && typeof this.max.swarm.run === 'function') {
            try {
                const task = {
                    name: `Review Evolution: ${filename}`,
                    subtasks: [
                        {
                            id: 'Architect',
                            prompt: `Review proposed change to ${filename}.\nINSTRUCTION: ${proposal.instruction}\nRATIONALE: ${proposal.rationale}\nDIFF:\n${proposal.diff}\nIs this architectural improvement clean, idiomatic, and robust?`
                        },
                        {
                            id: 'SecurityAuditor',
                            prompt: `Act as a paranoid security and stability auditor. Find any ways this change to ${filename} could break the system, introduce leaks, or crash the agent.\nCODE:\n${code.slice(0, 3000)}\nReturn a DISCOVERY: {"riskSeverity": 0.0-1.0, "reason": "..."} if you find issues.`
                        },
                        {
                            id: 'UserProxy',
                            prompt: `Review this change against the user's profile and intent:\nUSER PROFILE: ${userProfile}\nDoes this match user coding preferences and system goals?\nDIFF:\n${proposal.diff}`
                        }
                    ]
                };
                for (const subtask of task.subtasks) {
                    subtask.prompt += '\nRespond ONLY with JSON: {"approved":true,"riskSeverity":0.1,"rationale":"explain","reason":"if rejected"}';
                }
                const result = await this.max.swarm.run(task);
                for (const subtask of task.subtasks) {
                    const reviewer = result?.results?.find(r => r.id === subtask.id);
                    if (!reviewer || reviewer.error) throw new Error(`Missing/failed review: ${subtask.id}`);
                    const verdict = parseReviewVerdict(reviewer.result, true);
                    if (!verdict.approved) return { approved: false, approver: subtask.id, reason: verdict.reason || verdict.rationale, risk: verdict.riskSeverity };
                }
                return { approved: true, approver: 'Adversarial Swarm (Architect + Security + UserProxy)', rationale: 'Passed 3-agent swarm consensus.' };
            } catch (swarmErr) {
                console.warn(`[SelfImprovement] Swarm execution error: ${swarmErr.message}, falling back to Brain review...`);
            }
        }

        // Track B: Direct Brain multi-agent simulated review
        if (this.max?.brain?._ready) {
            try {
                const prompt = `You are MAX's Tri-Perspective Review Board (Architect, Security Auditor, and User Proxy).
FILE: ${proposal.file}
INSTRUCTION: ${proposal.instruction}
RATIONALE: ${proposal.rationale}
DIFF:
${proposal.diff}

Evaluate:
1. Architect: Modularity, maintainability, syntax soundness.
2. Security Auditor: Crash risks, leaks, lobotomies, loops (assign riskSeverity from 0.0 to 1.0).
3. User Proxy: Alignment with user workflows.

Respond ONLY with valid JSON:
{
  "approved": true,
  "riskSeverity": 0.1,
  "rationale": "one sentence explanation",
  "reason": "if rejected, explain why"
}`;
                const res = await this.max.brain.think(prompt, { tier: 'code', temperature: 0.1, maxTokens: 400 });
                const match = res.text.match(/\{[\s\S]*\}/);
                if (match) {
                    const parsed = parseReviewVerdict(match[0], true);
                    if (parsed.riskSeverity > 0.7 || parsed.approved === false) {
                        return {
                            approved: false,
                            approver: 'Single-model multi-perspective review',
                            reason: parsed.reason || 'High risk severity score',
                            risk: parsed.riskSeverity
                        };
                    }
                    return {
                        approved: true,
                        approver: 'Single-model multi-perspective review',
                        rationale: parsed.rationale || 'Code passed multi-perspective review',
                        risk: parsed.riskSeverity || 0.1
                    };
                }
            } catch (bErr) {
                console.warn(`[SelfImprovement] Brain review warning: ${bErr.message}`);
            }
        }

        return { approved: false, unavailable: true, approver: 'Review unavailable', reason: 'No valid review verdict. Leave the proposal pending for human approval.' };
    }

    // ─── Skill Evolution & Winning Path Mining ───────────────────────────
    async mineSkills() {
        return this.analyzeWinningPaths();
    }

    async analyzeWinningPaths() {
        if (!this.max?.outcomes || !this.max?.brain?._ready) return [];
        this.stats.skillAnalyses = (this.stats.skillAnalyses || 0) + 1;

        const recentOutcomes = this.max.outcomes.query({ limit: 50, success: true });
        if (recentOutcomes.length < 5) return [];

        console.log(`[SelfImprovement] 🧬 Mining skills from ${recentOutcomes.length} successful outcomes...`);

        const outcomeText = recentOutcomes
            .map(o => `Goal: ${o.context?.goalTitle || o.context?.title || o.action}\nResult: ${(o.result || '').slice(0, 200)}`)
            .join('\n\n---\n\n');

        const prompt = `You are MAX's Skill Evolution Arbiter.
Analyze these successful task outcomes and identify any RECURRING or COMPLEX procedures that should be codified as a permanent SKILL.

SUCCESSFUL PATHS:
${outcomeText}

Look for:
- Sequences of 3+ tool calls that achieved a significant goal.
- Procedures that seem "manual" but worked well (e.g., searching docs, then writing a specific config).
- Complex refactor patterns.

Return ONLY a JSON array of skill proposals:
[
  {
    "name": "snake_case_name",
    "trigger": "when to use this",
    "summary": "what it does",
    "priority": 0.1-1.0
  }
]
If nothing worth codifying is found, return "[]".`;

        try {
            const res = await this.max.brain.think(prompt, { tier: 'fast', temperature: 0.2, maxTokens: 800 });
            const match = res.text.match(/\[[\s\S]*\]/);
            if (match) {
                const proposals = JSON.parse(match[0]);
                const created = [];
                for (const prop of proposals) {
                    if (prop.priority > 0.7 && this.max.goals?.addGoal) {
                        console.log(`[SelfImprovement] ✨ Proposing Skill Evolution: "${prop.name}"`);
                        this.stats.skillsPromoted = (this.stats.skillsPromoted || 0) + 1;
                        this.max.goals.addGoal({
                            title: `Codify Skill: ${prop.name}`,
                            description: `Codify the successful procedure for "${prop.summary}" into the SkillLibrary. Context: ${prop.trigger}. Look at recent successful outcomes for "${prop.name}" to extract the winning steps.`,
                            type: 'improvement',
                            priority: prop.priority,
                            source: 'skill_evolution'
                        });
                        created.push(prop);
                    }
                }
                return created;
            }
        } catch (err) {
            console.error('[SelfImprovement] Skill mining failed:', err.message);
        }
        return [];
    }

    // ─── SOMA / External Proposal Deployment Bridge ───────────────────────
    async applyExternalProposal(proposal, onLog = console.log) {
        try {
            const { applyProposal } = await import('./SomaController.js');
            return await applyProposal(proposal, onLog);
        } catch (err) {
            onLog(`[SelfImprovement] External apply failed: ${err.message}`);
            return { applied: false, reason: 'error', error: err.message };
        }
    }

    // ─── EvolutionArbiter & SelfEditor Compatibility Facade Methods ───────
    async verify(stagedPath) {
        try {
            const code = await fs.readFile(stagedPath, 'utf8');
            const file = path.basename(stagedPath);
            const lobotomy = this.checkLobotomy(file, code);
            if (!lobotomy.safe) return { success: false, error: lobotomy.error };
            const syntax = await this._checkLiveFile(stagedPath);
            if (!syntax.ok) return { success: false, error: syntax.error };
            return { success: true };
        } catch (err) {
            return { success: false, error: err.message };
        }
    }

    async diff(relPath) {
        if (this.max?.selfEditor?.diff) {
            return this.max.selfEditor.diff(relPath);
        }
        return null;
    }

    async commit(relPath) {
        if (this.max?.selfEditor?.commit) {
            return this.max.selfEditor.commit(relPath);
        }
        return { success: false, error: 'SelfEditor not available' };
    }

    async rollback(relPath) {
        if (this.max?.selfEditor?.rollback) {
            return this.max.selfEditor.rollback(relPath);
        }
        return { success: true };
    }

    getStatus() {
        return {
            pending:   this._proposals.size,
            inFlight:  this._inFlight.size,
            proposals: this.list(),
            ...this.stats
        };
    }
}
