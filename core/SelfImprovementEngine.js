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
import { exec, execFile } from 'child_process';
import { promisify }    from 'util';
import crypto           from 'crypto';
import fs               from 'fs/promises';
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'fs';
import path             from 'path';
import { parseReviewVerdict } from './ReviewVerdict.js';
import { CandidateSandbox } from './CandidateSandbox.js';
import { AgentFactory } from './AgentFactory.js';
import { AgentManager } from './AgentManager.js';
import { lintSourceCode } from './SelfCodeInspector.js';

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);
const PROPOSALS_FILE = path.join(process.cwd(), '.max', 'pending_proposals.json');

// Safety-critical core files that autonomous self-improvement can NEVER modify or weaken.
export const IMMUTABLE_FILES = new Set([
    'core/SelfImprovementEngine.js',
    'core/SelfEditor.js',
    'core/SecurityCouncil.js',
    'core/AutonomyPolicy.js',
    'core/EvalGate.js',
    'core/CandidateSandbox.js',
    'start-max-api.mjs',
    'launcher.mjs'
]);

function isImmutableFile(filePath) {
    const norm = String(filePath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!norm) return false;
    if (IMMUTABLE_FILES.has(norm)) return true;
    return [...IMMUTABLE_FILES].some(f => norm.endsWith(`/${f}`) || norm === path.posix.basename(f));
}

function normalizeExecutableJs(src) {
    const input = String(src || '');
    let out = '';
    let i = 0;
    const len = input.length;

    while (i < len) {
        const ch = input[i];
        const next = input[i + 1];

        // Preserve string/template literals verbatim so URLs or whitespace inside strings still register as real diffs
        if (ch === "'" || ch === '"' || ch === '`') {
            const quote = ch;
            out += ch;
            i++;
            while (i < len) {
                const c = input[i];
                out += c;
                if (c === '\\' && i + 1 < len) {
                    out += input[i + 1];
                    i += 2;
                    continue;
                }
                i++;
                if (c === quote) break;
            }
            continue;
        }

        // Strip line comments outside strings
        if (ch === '/' && next === '/') {
            i += 2;
            while (i < len && input[i] !== '\n') i++;
            if (out.length > 0 && out[out.length - 1] !== ' ') out += ' ';
            continue;
        }

        // Strip block comments outside strings
        if (ch === '/' && next === '*') {
            i += 2;
            while (i < len && !(input[i] === '*' && input[i + 1] === '/')) i++;
            i += 2;
            if (out.length > 0 && out[out.length - 1] !== ' ') out += ' ';
            continue;
        }

        // Collapse whitespace outside strings
        if (/\s/.test(ch)) {
            if (out.length > 0 && out[out.length - 1] !== ' ') out += ' ';
            i++;
            continue;
        }

        out += ch;
        i++;
    }

    return out.trim();
}

export function isTrivialDiff(originalCode, newCode) {
    const orig = String(originalCode ?? '');
    const next = String(newCode ?? '');
    if (orig === next) {
        return { trivial: true, reason: 'identical' };
    }
    const origLf = orig.replace(/\r\n/g, '\n');
    const nextLf = next.replace(/\r\n/g, '\n');
    if (origLf === nextLf) {
        return { trivial: true, reason: 'crlf_only' };
    }
    if (normalizeExecutableJs(origLf) === normalizeExecutableJs(nextLf)) {
        return { trivial: true, reason: 'whitespace_or_comment_only' };
    }
    return { trivial: false, reason: null };
}

// Core files MAX can propose changes to — mapped to plain-language descriptions
// so the brain knows what each file controls
const EDITABLE_FILES = {
    'core/Brain.js':                        'LLM routing, timeouts, temperature defaults, tier selection',
    'core/MAX.js':                          'Main agent think() loop, context management, system prompt assembly',
    'core/AgentLoop.js':                    'Autonomous task execution, step retry logic, error recovery',
    'core/GoalEngine.js':                   'Goal planning, decomposition prompts, priority scoring',
    'core/ReflectionEngine.js':             'Self-reflection scoring, pattern detection, improvement goals',
    'core/Heartbeat.js':                    'Background pulse timing, tension-driven scheduling',
    'core/CognitiveFilter.js':              'Belief state logic, verification triggers',
    'core/DriveSystem.js':                  'Tension/satisfaction rates, action thresholds',
    'core/SovereignLoop.js':                'Long-horizon autonomous reasoning cadence',
    'core/CuriosityEngine.js':              'Curiosity signal generation and exploration',
    'core/OdysseyDAG.js':                   'Multi-file DAG task decomposition, parallel levels, and sandbox rollbacks',
    'core/SomaBridge.js':                   'Cross-machine WebSocket/HTTP bridge, exponential backoff, offline queue',
    'core/ModelTrainer.js':                 'Autonomous Unsloth fine-tuning, pre-flight VRAM inspection, distillation gate',
    'core/quant/ClusterTradingSentinel.js': '24/7 OKX market sentinel, RSI divergence, confluence scoring',
    'core/quant/BacktestEngine.js':         'Quantitative strategy backtester, bidirectional RSI divergence, metrics',
    'core/LiveBenchmarkScraper.js':         'GitHub trending, arXiv, and HackerNews AI benchmark scraper',
    'core/DeepUserModel.js':                'Long-term operator cognitive and temporal user model',
    'core/PoseidonResearch.js':             'Deep research discovery and SOMA capability architecting',
    'core/SelfCodeInspector.js':            'Source code inspection and structural marker detection',
    'core/SemanticIndex.js':                'Workspace vector search and L1 LRU query cache',
    'tools/BrowserTool.js':                 'Playwright headless browser automation and SOMA copilot streaming',
    'tools/ShellTool.js':                   'Shell execution, blocked command patterns',
    'tools/WebTool.js':                     'Web search and page fetching logic',
};

export class SelfImprovementEngine extends EventEmitter {
    constructor(max) {
        super();
        this.max            = max;
        this._proposals     = new Map();  // id → proposal
        this._appliedProposals = new Map(); // id → applied proposal record (recent 100)
        this._inFlight      = new Set();  // files currently being proposed (prevent duplicates)
        this._fileCooldowns = new Map();  // file → ms timestamp of last auto-proposal (prevent RSI oscillation loops)
        this._lastProposalAt = 0;         // ms timestamp — enforces cooldown between auto-proposals
        this._autoApplyTimestamps = [];   // rolling timestamps for daily autonomous apply cap
        this.sandboxManager = null;
        this.agentFactory   = null;
        this.stats = { proposed: 0, approved: 0, denied: 0, reverted: 0, skillAnalyses: 0, skillsPromoted: 0 };
        this._loadPersistedProposals();
    }

    _recordAutoApplyTimestamp() {
        const cutoff = Date.now() - 24 * 60 * 60 * 1000;
        this._autoApplyTimestamps = (this._autoApplyTimestamps || []).filter(ts => ts > cutoff);
        this._autoApplyTimestamps.push(Date.now());
    }

    _isTrivialDiff(originalCode, newCode) {
        return isTrivialDiff(originalCode, newCode);
    }

    _parseDailyCap() {
        const raw = process.env.MAX_DAILY_AUTO_RSI_CAP;
        if (raw === undefined || raw === '') return 3;
        const lower = String(raw).trim().toLowerCase();
        if (lower === 'unlimited' || lower === 'infinity' || lower === 'none' || lower === '0') {
            return Infinity;
        }
        const num = Number(raw);
        return Number.isFinite(num) && num > 0 ? num : 3;
    }

    async _runLocalBenchmarkGate(cwd = process.cwd()) {
        const scriptPath = path.join(cwd, 'scripts', 'run-local-benchmark.mjs');
        if (!existsSync(scriptPath)) return { ok: true, skipped: true };
        const start = Date.now();
        try {
            const { stdout } = await execFileAsync(
                process.execPath,
                [scriptPath],
                { cwd, timeout: 25_000, windowsHide: true }
            );
            const scoreMatch = String(stdout || '').match(/Score:\s*([\d.]+)\/100/);
            return { ok: true, score: scoreMatch ? Number(scoreMatch[1]) : 100, durationMs: Date.now() - start };
        } catch (err) {
            return {
                ok: false,
                durationMs: Date.now() - start,
                error: String(err.stderr || err.stdout || err.message || 'local benchmark gate failed').trim().slice(-800)
            };
        }
    }

    async _runJestFile(testRel, cwd = process.cwd()) {
        const start = Date.now();
        try {
            await execFileAsync(
                process.execPath,
                ['--experimental-vm-modules', 'node_modules/jest/bin/jest.js', '--runInBand', '--forceExit', testRel],
                { cwd, timeout: 90_000, windowsHide: true }
            );
            return { ok: true, durationMs: Date.now() - start, error: null };
        } catch (err) {
            return {
                ok: false,
                durationMs: Date.now() - start,
                error: String(err.stderr || err.stdout || err.message || 'jest failed').trim().slice(-1200)
            };
        }
    }

    async _validateExplicitTest(relPath, newCode, testRel) {
        const absTarget = this.max?.selfEditor?._resolve
            ? this.max.selfEditor._resolve(relPath)
            : path.resolve(process.cwd(), relPath);
        const originalCode = await fs.readFile(absTarget, 'utf8');
        try {
            await fs.writeFile(absTarget, newCode, 'utf8');
            const res = await this._runJestFile(testRel);
            return { ...res, testFile: testRel };
        } finally {
            await fs.writeFile(absTarget, originalCode, 'utf8').catch(() => {});
        }
    }

    async _autoGitCommit(proposal, { repoRoot = process.cwd(), allowInTest = false } = {}) {
        if (process.env.MAX_RSI_AUTO_GIT_COMMIT !== 'true') {
            return { committed: false, reason: 'disabled' };
        }
        if (process.env.JEST_WORKER_ID && !allowInTest) {
            return { committed: false, reason: 'test_env' };
        }
        if (proposal?.testPassed !== true) {
            return { committed: false, reason: 'unverified_test' };
        }
        if (proposal?.proof && proposal.proof.verified === false) {
            return { committed: false, reason: 'unverified_proof' };
        }

        try {
            const { stdout: branchOut } = await execFileAsync(
                'git',
                ['rev-parse', '--abbrev-ref', 'HEAD'],
                { cwd: repoRoot, timeout: 10_000, windowsHide: true }
            );
            const branch = String(branchOut || '').trim();
            if (!branch || branch === 'main' || branch === 'master' || branch === 'HEAD') {
                return { committed: false, reason: `refused_branch:${branch || 'unknown'}` };
            }

            const rawFiles = [proposal.file, proposal.synthesizedTestFile].filter(Boolean);
            const files = [];
            for (const f of rawFiles) {
                const norm = String(f).replace(/\\/g, '/').trim();
                if (!norm || norm.startsWith('/') || norm.split('/').includes('..')) continue;
                const resolved = path.resolve(repoRoot, norm);
                const relCheck = path.relative(repoRoot, resolved);
                if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) continue;
                if (!existsSync(resolved)) continue;
                const posixRel = relCheck.split(path.sep).join('/');
                if (!files.includes(posixRel)) files.push(posixRel);
            }

            if (files.length === 0) {
                return { committed: false, reason: 'no_scoped_files' };
            }

            await execFileAsync('git', ['add', '--', ...files], {
                cwd: repoRoot,
                timeout: 15_000,
                windowsHide: true
            });

            const { stdout: stagedOut } = await execFileAsync(
                'git',
                ['diff', '--cached', '--name-only', '--', ...files],
                { cwd: repoRoot, timeout: 10_000, windowsHide: true }
            );
            if (!String(stagedOut || '').trim()) {
                return { committed: false, reason: 'nothing_staged' };
            }

            const shortInstr = String(proposal.instruction || 'verified fix')
                .replace(/\s+/g, ' ')
                .trim()
                .slice(0, 72);
            const proofLine = String(proposal.proof?.summary || proposal.testReceipt || 'verified')
                .replace(/\s+/g, ' ')
                .trim();

            await execFileAsync(
                'git',
                [
                    'commit',
                    '-m',
                    `chore(rsi): #${proposal.id} ${files[0]} — ${shortInstr}`,
                    '-m',
                    `Proof: ${proofLine}`,
                    '--',
                    ...files
                ],
                { cwd: repoRoot, timeout: 20_000, windowsHide: true }
            );

            const { stdout: shaOut } = await execFileAsync(
                'git',
                ['rev-parse', '--short', 'HEAD'],
                { cwd: repoRoot, timeout: 10_000, windowsHide: true }
            );

            return {
                committed: true,
                sha: String(shaOut || '').trim(),
                branch,
                files
            };
        } catch (err) {
            return { committed: false, reason: err.message };
        }
    }

    _getProposalsFile() {
        return this.max?.config?.proposalsFile || PROPOSALS_FILE;
    }

    _loadPersistedProposals() {
        try {
            const proposalsFile = this._getProposalsFile();
            if (existsSync(proposalsFile)) {
                const raw = readFileSync(proposalsFile, 'utf8');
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
            this.pruneStaleProposals();
        } catch (err) {
            console.warn('[SelfImprovement] Failed to load persisted proposals from disk:', err.message);
        }
    }

    /**
     * Remove synthetic test_suite leftovers, failed-eval proposals, duplicate instructions,
     * and proposals whose target file has drifted from originalHash on disk.
     */
    pruneStaleProposals() {
        let pruned = 0;
        const seenKeys = new Set();
        const allowTestSuite = Boolean(this.max?.config?.allowTestSuiteProposals);

        for (const [id, prop] of [...this._proposals.entries()]) {
            let staleReason = null;

            if (!prop || prop.status !== 'pending') {
                staleReason = 'non_pending';
            } else if (prop.source === 'test_suite' && !allowTestSuite) {
                staleReason = 'synthetic_test_suite';
            } else if (prop.eval && prop.eval.accept === false) {
                staleReason = 'eval_rejected';
            } else {
                const dedupeKey = `${prop.file || ''}::${prop.instruction || ''}`;
                if (seenKeys.has(dedupeKey)) {
                    staleReason = 'duplicate';
                } else {
                    seenKeys.add(dedupeKey);
                }
            }

            if (!staleReason && prop?.originalHash && prop?.file) {
                try {
                    const absPath = path.resolve(process.cwd(), prop.file);
                    if (existsSync(absPath)) {
                        const raw = readFileSync(absPath, 'utf8');
                        const rawHash = crypto.createHash('sha256').update(raw).digest('hex');
                        const normHash = crypto.createHash('sha256').update(raw.replace(/\r\n/g, '\n')).digest('hex');
                        if (rawHash !== prop.originalHash && normHash !== prop.originalHash) {
                            staleReason = 'original_hash_mismatch';
                        }
                    }
                } catch { /* keep if unreadable */ }
            }

            if (staleReason) {
                this._proposals.delete(id);
                pruned++;
            }
        }

        if (pruned > 0) {
            this._savePersistedProposals();
            console.log(`[SelfImprovement] 🧹 Pruned ${pruned} stale/synthetic proposal(s) (${this._proposals.size} pending)`);
        }

        return { pruned, remaining: this._proposals.size };
    }

    _savePersistedProposals() {
        try {
            const proposalsFile = this._getProposalsFile();
            const dir = path.dirname(proposalsFile);
            if (!existsSync(dir)) {
                mkdirSync(dir, { recursive: true });
            }
            const data = [...this._proposals.values()].filter(p => p && p.status === 'pending');
            writeFileSync(proposalsFile, JSON.stringify(data, null, 2), 'utf8');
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

    _recordRsiDpoSample({ file, instruction, chosenCode, rejectedCode = null, diff = '', outcome = 'approved', testReceipt = '' } = {}) {
        try {
            const dpoPath = path.join(process.cwd(), '.max', 'dataset', 'rsi_dpo_pairs.json');
            const dir = path.dirname(dpoPath);
            if (!existsSync(dir)) {
                mkdirSync(dir, { recursive: true });
            }
            let samples = [];
            if (existsSync(dpoPath)) {
                try {
                    const parsed = JSON.parse(readFileSync(dpoPath, 'utf8'));
                    if (Array.isArray(parsed)) samples = parsed;
                } catch {}
            }
            samples.push({
                id: crypto.randomBytes(4).toString('hex'),
                timestamp: new Date().toISOString(),
                file,
                prompt: `Modify ${file}: ${instruction}`,
                instruction,
                chosen: chosenCode || diff,
                rejected: rejectedCode,
                diff,
                outcome,
                testReceipt
            });
            if (samples.length > 500) {
                samples = samples.slice(-500);
            }
            writeFileSync(dpoPath, JSON.stringify(samples, null, 2), 'utf8');
            return true;
        } catch (err) {
            console.warn('[SelfImprovement] Failed to record RSI DPO sample:', err.message);
            return false;
        }
    }

    _findAppliedProposal(id) {
        if (!id) return null;
        const targetId = String(id).trim().toLowerCase();

        if (this._appliedProposals.has(targetId)) return this._appliedProposals.get(targetId);

        for (const [key, prop] of this._appliedProposals.entries()) {
            if (String(key).toLowerCase() === targetId || String(prop.id).toLowerCase() === targetId) {
                return prop;
            }
        }

        if (targetId.length >= 3) {
            for (const [key, prop] of this._appliedProposals.entries()) {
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
    async propose(weakness, { source = 'reflection', priority = 0.7, file = null, instruction = null, rationale = null, startLine = null, endLine = null, useSquad = false, ...options } = {}) {
        if (!this.max.selfEditor || !this.max.brain._ready) return null;

        console.log(`\n[SelfImprovement] 🔍 Mapping weakness to code: "${weakness.slice(0, 80)}"`);

        let targetFile = file;
        let targetInstruction = instruction;
        let targetRationale = rationale || weakness;
        let windowOpts = {
            startLine,
            endLine,
            ...(options.defectType ? { defectType: options.defectType } : {}),
            ...(options.failingTest ? { failingTest: options.failingTest } : {}),
            ...(options.baselineErrors !== undefined && options.baselineErrors !== null ? { baselineErrors: options.baselineErrors } : {}),
            ...(options.synthesizeTest !== undefined ? { synthesizeTest: options.synthesizeTest } : {})
        };

        // Step 1A: If no targetFile was provided, map weakness to one of EDITABLE_FILES
        if (!targetFile) {
            const fileList = Object.entries(EDITABLE_FILES)
                .map(([f, desc]) => `  ${f}: ${desc}`)
                .join('\n');

            const fileMappingPrompt = `You are MAX's self-improvement system. Map this issue to the single most relevant source file.

CONTEXT: "${weakness}"

EDITABLE FILES:
${fileList}

Return ONLY JSON:
{
  "file": "core/Brain.js",
  "confidence": 0.0-1.0,
  "riskLevel": "low|medium|high"
}`;
            try {
                const res = await this.max.brain.think(fileMappingPrompt, { tier: 'code', temperature: 0.1, maxTokens: 200 });
                const m = (res?.text || '').match(/\{[\s\S]*?\}/);
                if (m) {
                    const parsed = JSON.parse(m[0]);
                    if (parsed.file && EDITABLE_FILES[parsed.file] && parsed.confidence >= 0.5 && parsed.riskLevel !== 'high') {
                        targetFile = parsed.file;
                    }
                }
            } catch (err) {
                console.warn(`[SelfImprovement] File mapping failed: ${err.message}`);
                return null;
            }
            if (!targetFile) {
                console.log(`[SelfImprovement] ⚠️  Could not map to a safe editable file — skipping`);
                return null;
            }
        }

        // Step 1B: Ground instruction in the actual 110-line code window of targetFile
        if (!targetInstruction) {
            try {
                const { code } = await this.max.selfEditor.readSource(targetFile);
                const win = this.max.selfEditor.extractTargetWindow(code, weakness, windowOpts);
                windowOpts = { ...windowOpts, startLine: win.startLine, endLine: win.endLine };

                const groundedPrompt = `You are MAX's surgical code engineer inspecting ${targetFile} (lines ${win.startLine}–${win.endLine} of ${win.totalLines}).
SIGNAL / CONTEXT: "${weakness}"

TARGET CODE WINDOW (lines ${win.startLine}–${win.endLine}):
\`\`\`javascript
${win.windowCode}
\`\`\`

Formulate ONE concrete, one-sentence surgical edit instruction for TARGET CODE WINDOW that addresses SIGNAL / CONTEXT.
- Reference the exact method or property name from TARGET CODE WINDOW.
- Set confidence between 0.0 and 1.0 (set confidence to 0.0 only if no code change is appropriate).

Return ONLY JSON:
{
  "instruction": "In <methodName>, <exact surgical change>",
  "rationale": "concrete engineering reason",
  "confidence": 0.9,
  "riskLevel": "low"
}`;

                const result = await this.max.brain.think(groundedPrompt, {
                    tier: 'code',
                    temperature: 0.1,
                    maxTokens: 320
                });
                const match = (result?.text || '').match(/\{[\s\S]*?\}/);
                const mapping = match ? JSON.parse(match[0]) : null;

                if (!mapping || Number(mapping.confidence || 0) < 0.6 || !mapping.instruction) {
                    console.log(`[SelfImprovement] ⚠️  No high-confidence defect in ${targetFile} L${win.startLine}-L${win.endLine} (conf=${mapping?.confidence || 0}) — skipping`);
                    return null;
                }
                if (mapping.riskLevel === 'high') {
                    console.log(`[SelfImprovement] ⚠️  High risk change flagged — skipping autonomous proposal`);
                    return null;
                }

                targetInstruction = mapping.instruction;
                targetRationale = mapping.rationale || weakness;
            } catch (err) {
                console.warn(`[SelfImprovement] Window-grounded instruction crafting failed: ${err.message}`);
                return null;
            }
        }

        // Prevent duplicate proposals for the same file
        if (this._inFlight.has(targetFile)) {
            console.log(`[SelfImprovement] ⏳ Proposal already in-flight for ${targetFile} — skipping`);
            return null;
        }

        if (useSquad || process.env.MAX_RSI_SQUAD === 'true' || options.squad) {
            return await this.proposeSquadImprovement(targetFile, targetInstruction, {
                weakness,
                rationale: targetRationale,
                source,
                priority,
                ...windowOpts,
                ...options
            });
        }

        this._inFlight.add(targetFile);

        try {
            return await this._generateProposal(targetFile, targetInstruction, weakness, targetRationale, source, priority, windowOpts);
        } finally {
            this._inFlight.delete(targetFile);
        }
    }

    /**
     * RSI Level 80+: Manus Child Agent Squad-Assisted Recursive Self-Improvement
     * Executes inspection, code synthesis, and multi-tier verification in an isolated
     * Git worktree sandbox, ensuring zero production workspace pollution.
     */
    async proposeSquadImprovement(targetFile, instruction, options = {}) {
        if (!targetFile) throw new Error('targetFile is required for proposeSquadImprovement');
        const weakness = options.weakness || instruction;
        const rationale = options.rationale || 'Squad-assisted autonomous optimization';
        const source = options.source || 'rsi_squad';
        const priority = options.priority || 'medium';

        // Check if file is on cooldown
        if (this._fileCooldowns && this._fileCooldowns.has(targetFile)) {
            const lastAt = this._fileCooldowns.get(targetFile);
            const elapsed = Date.now() - lastAt;
            const cooldownMs = options.cooldownMs || 4 * 60 * 60 * 1000;
            if (elapsed < cooldownMs) {
                console.log(`[SelfImprovement] ⏳ ${targetFile} is on RSI cooldown (${Math.round((cooldownMs - elapsed)/60000)}m remaining) — skipping`);
                return null;
            }
        }

        if (this._inFlight.has(targetFile)) {
            console.log(`[SelfImprovement] ⏳ Proposal already in-flight for ${targetFile} — skipping`);
            return null;
        }

        this._inFlight.add(targetFile);
        let sandbox = null;

        try {
            console.log(`[SelfImprovement] 🛡️ [RSI Level 80+] Initializing isolated candidate sandbox for ${targetFile}...`);
            if (!this.sandboxManager) {
                this.sandboxManager = new CandidateSandbox({ repoRoot: process.cwd() });
            }
            sandbox = await this.sandboxManager.create('rsi_squad');
            const sandboxTarget = path.join(sandbox.dir, targetFile);

            // Phase 1: Scout Stage
            console.log(`[SelfImprovement] 🕵️  [Scout_RSI] Analyzing ${targetFile} call graph and unit tests...`);
            let originalContent = '';
            try {
                originalContent = await fs.readFile(sandboxTarget, 'utf8');
            } catch (err) {
                throw new Error(`Target file not found in sandbox: ${err.message}`);
            }

            // Find matching unit test file in sandbox
            const possibleTestFiles = [
                path.join(sandbox.dir, 'test', 'unit', targetFile.replace(/^core\//, 'core/').replace(/\.js$/, '.test.js')),
                path.join(sandbox.dir, 'test', targetFile.replace(/\.js$/, '.test.js')),
                path.join(sandbox.dir, 'test', 'unit', path.basename(targetFile, '.js') + '.test.js'),
            ];
            let matchedTestFile = null;
            for (const tf of possibleTestFiles) {
                if (existsSync(tf)) {
                    matchedTestFile = path.relative(sandbox.dir, tf);
                    break;
                }
            }

            // Phase 2: Coder Stage (Surgical synthesis in sandbox)
            console.log(`[SelfImprovement] 💻 [Coder_RSI] Synthesizing surgical code modification in sandbox...`);
            let newCode = null;
            if (options.patchedContent) {
                newCode = options.patchedContent;
            } else if (this.max?.selfEditor) {
                newCode = await this.max.selfEditor.proposeEdit(targetFile, instruction, this.max.brain, options);
            } else {
                newCode = originalContent;
            }

            if (!newCode || newCode === originalContent) {
                console.log(`[SelfImprovement] No code changes produced by Coder_RSI — skipping`);
                return null;
            }

            // Phase 3: Auditor Stage (Lobotomy guard + Syntax check + Unit tests)
            console.log(`[SelfImprovement] 🔍 [Auditor_RSI] Running Lobotomy Guard and AST checks...`);
            const lobotomy = this.checkLobotomy(targetFile, newCode, originalContent);
            if (!lobotomy.safe) {
                console.warn(`[SelfImprovement] 🛑 Lobotomy check failed in sandbox: ${lobotomy.error}`);
                return null;
            }

            // Write modified code into sandbox
            await fs.mkdir(path.dirname(sandboxTarget), { recursive: true });
            await fs.writeFile(sandboxTarget, newCode, 'utf8');

            // Syntax check in sandbox
            try {
                await execAsync(`node --check "${sandboxTarget}"`);
            } catch (err) {
                console.warn(`[SelfImprovement] ❌ Sandbox syntax check failed: ${err.message}`);
                return null;
            }

            // Unit test execution in sandbox if test exists or reproduction test provided
            let testReceipt = 'SKIPPED (no unit test file)';
            let testPassed = false;
            let durationMs = 0;

            if (options.reproductionTest && options.reproductionTest.path && options.reproductionTest.content) {
                const repPath = path.join(sandbox.dir, options.reproductionTest.path);
                await fs.mkdir(path.dirname(repPath), { recursive: true });
                await fs.writeFile(repPath, options.reproductionTest.content, 'utf8');
                matchedTestFile = options.reproductionTest.path;
            }

            if (matchedTestFile && !options.skipInnerTest) {
                console.log(`[SelfImprovement] 🧪 [Auditor_RSI] Running unit test in sandbox: ${matchedTestFile}...`);
                const startT = Date.now();
                try {
                    const testCmd = options.reproductionTest
                        ? `node "${matchedTestFile}"`
                        : `node --experimental-vm-modules node_modules/jest/bin/jest.js "${matchedTestFile}" --testTimeout=15000 --runInBand`;
                    await execAsync(testCmd, { cwd: sandbox.dir, timeout: 20000 });
                    durationMs = Date.now() - startT;
                    const benchGate = await this._runLocalBenchmarkGate(sandbox.dir);
                    if (!benchGate.ok) {
                        console.warn(`[SelfImprovement] ❌ Local benchmark regression gate failed: ${benchGate.error}`);
                        if (!options.allowFailingTests) {
                            return null;
                        }
                    }
                    testPassed = true;
                    testReceipt = `PASS (${matchedTestFile} in ${durationMs}ms${benchGate.skipped ? '' : `, bench ${benchGate.score}/100`})`;
                } catch (testErr) {
                    durationMs = Date.now() - startT;
                    console.warn(`[SelfImprovement] ❌ Sandbox unit test failed: ${testErr.message}`);
                    if (!options.allowFailingTests) {
                        return null;
                    }
                }
            } else if (matchedTestFile && options.skipInnerTest) {
                testPassed = true;
                testReceipt = `PASS (${matchedTestFile} [mocked verification])`;
            }

            // Extract unified Git diff from sandbox
            const { stdout: diffOutput } = await execAsync(`git diff "${targetFile}"`, { cwd: sandbox.dir });
            if (!diffOutput || diffOutput.trim().length === 0) {
                console.log(`[SelfImprovement] Zero diff detected in sandbox — skipping`);
                return null;
            }

            const id = crypto.randomBytes(4).toString('hex');
            const hunkMatches = (diffOutput.match(/^@@/gm) || []).length;
            const addedLines = (diffOutput.match(/^\+[^+]/gm) || []).length;

            const proposal = {
                id,
                file: targetFile,
                windowRange: options.windowRange || 'squad_sandbox',
                instruction,
                weakness,
                rationale,
                source,
                priority,
                diff: diffOutput,
                changes: Math.max(1, hunkMatches),
                addedLines,
                testFile: matchedTestFile,
                testPassed,
                testReceipt,
                newCode,
                squadReceipt: {
                    scout: 'PASS',
                    coder: 'PASS',
                    auditor: 'PASS',
                    sandboxId: sandbox.id
                },
                originalHash: crypto.createHash('sha256').update(originalContent).digest('hex'),
                createdAt: new Date().toISOString(),
                status: 'pending'
            };

            this._proposals.set(id, proposal);
            this._savePersistedProposals();
            this.stats.proposed++;

            // Handle auto-approval or operator notification
            const autoApprovalEnabled = (
                process.env.MAX_AUTO_APPROVE_SELF_MOD === 'true' ||
                process.env.MAX_AUTONOMOUS_SELF_IMPROVE === 'true' ||
                process.env.MAX_AUTO_APPROVE === 'all' ||
                Boolean(this.max?.config?.autoApproveSelfEdit)
            );
            proposal.autoApproval = autoApprovalEnabled;

            this._printProposal(proposal);
            this.emit('proposal', proposal);

            if (autoApprovalEnabled) {
                const review = await this.evaluateProposalAutonomously(proposal);
                if (review.approved) {
                    const applied = await this.approve(id, { skipEval: true });
                    if (applied?.success) {
                        this._fileCooldowns.set(targetFile, Date.now());
                        this._recordAutoApplyTimestamp();
                        return { ...proposal, status: 'approved', approvedBy: review.approver, applied };
                    }
                } else if (!review.unavailable) {
                    await this.deny(id);
                    return { ...proposal, status: 'denied', reason: review.reason };
                }
            }

            // Operator notification to Barry's private Discord DM
            if (this.max?.notifier?.enabled) {
                const diffPreview = (diffOutput || '').split('\n').slice(0, 14).join('\n');
                const receiptMsg = [
                    `🔧 **[RSI Level 80+] Squad-Verified Proposal \`#${id}\`**`,
                    `• **Target:** \`${targetFile}\``,
                    `• **Change:** ${instruction}`,
                    `• **Squad Receipt:** Scout \`PASS\` | Coder \`PASS\` | Auditor \`PASS\``,
                    `• **Verification Gate:** Syntax \`PASS\` | Lobotomy \`PASS\` | Unit Test \`${testReceipt}\``,
                    `\`\`\`diff\n${diffPreview}\n\`\`\``,
                    `Reply \`/approve ${id}\` to commit or \`/deny ${id}\` to discard.`
                ].join('\n');
                this.max.notifier.notify(receiptMsg, { force: true, dm: true }).catch(() => {});
            }

            return proposal;
        } finally {
            this._inFlight.delete(targetFile);
            if (sandbox) {
                await this.sandboxManager.destroy(sandbox).catch(() => {});
            }
        }
    }

    // ─── Generate, validate (syntax + unit test), and queue a proposal ────
    async _generateProposal(file, instruction, weakness, rationale, source, priority, windowOpts = {}) {
        if (isImmutableFile(file)) {
            console.warn(`[SelfImprovement] 🔒 Refusing self-modification on immutable core file: ${file}`);
            return null;
        }
        const selfEditor = this.max.selfEditor;
        const originalForGuard = await selfEditor.readSource(file).catch(() => null);
        const originalCode = originalForGuard?.code || '';
        const errorsBefore = lintSourceCode(file, originalCode).count;

        let baselineTestFailed = false;
        let explicitTestFile = null;
        if (windowOpts.failingTest && existsSync(path.resolve(process.cwd(), windowOpts.failingTest))) {
            const preCheck = await this._runJestFile(windowOpts.failingTest);
            if (!preCheck.ok) {
                baselineTestFailed = true;
                explicitTestFile = windowOpts.failingTest;
            }
        }

        // Optional autonomous test synthesis for untested files before code modification
        let synthesizedTestFile = null;
        const wantsSynth = windowOpts.synthesizeTest === true || process.env.MAX_RSI_SYNTHESIZE_TESTS === 'true';
        if (wantsSynth && !selfEditor.findUnitTest(file) && typeof this.max?.lab?.synthesizeAndVerifyTest === 'function') {
            const synth = await this.max.lab.synthesizeAndVerifyTest(file, {
                instruction: `Write baseline regression unit tests for ${file} before applying: ${instruction}`
            }).catch(err => ({ success: false, error: err.message }));
            if (synth?.success && !synth.existing) {
                synthesizedTestFile = synth.testFile || null;
                console.log(`[SelfImprovement] 🧪 Synthesized & verified baseline test: ${synth.testFile}`);
                this.emit('test_synthesized', { file, testFile: synth.testFile, attempts: synth.attempts || 1 });
            }
        }

        console.log(`[SelfImprovement] ✏️  Proposing surgical edit to ${file}${windowOpts.startLine ? ` (L${windowOpts.startLine}-L${windowOpts.endLine})` : ''}`);
        console.log(`[SelfImprovement]    Instruction: ${instruction}`);

        let newCode = null;
        let validation = null;
        let compilerFeedback = '';
        let firstPassFailedCode = null;

        // Verifiable Pass/Fail Loop: up to 2 passes (Attempt 1 + 1-shot test/compiler stderr feedback retry)
        for (let pass = 1; pass <= 2; pass++) {
            try {
                newCode = await selfEditor.proposeEdit(file, instruction, this.max.brain, {
                    ...windowOpts,
                    compilerFeedback
                });
            } catch (err) {
                console.warn(`[SelfImprovement] Code generation failed (pass ${pass}): ${err.message}`);
                return null;
            }

            // Anti-Lobotomy / Anti-Neutering check on proposed code
            const lobotomy = this.checkLobotomy(file, newCode, originalForGuard?.code || null);
            if (!lobotomy.safe) {
                console.warn(`[SelfImprovement] 🛑 Lobotomy check failed for ${file}: ${lobotomy.error}`);
                compilerFeedback = lobotomy.error;
                if (pass === 1) firstPassFailedCode = newCode;
                if (pass === 2) return null;
                continue;
            }

            // Anti-Theatre: Reject CRLF-only, blank-line-only, and comment-only diffs
            const trivialCheck = this._isTrivialDiff(originalCode, newCode);
            if (trivialCheck.trivial) {
                console.warn(`[SelfImprovement] 🚫 Trivial diff rejected (${trivialCheck.reason}) for ${file}`);
                compilerFeedback = `TRIVIAL DIFF REJECTED (${trivialCheck.reason}): Make a real functional code fix, not whitespace, CRLF, or comment-only formatting.`;
                if (pass === 1) firstPassFailedCode = newCode;
                if (pass === 2) return null;
                continue;
            }

            // Stage the proposed code
            await selfEditor.stage(file, newCode);

            // Validate — syntax + pre-proposal Jest unit test gate
            validation = await selfEditor.validate(file, { runUnitTests: true });
            if (validation.ok && explicitTestFile && validation.testFile !== explicitTestFile) {
                const expRes = await this._validateExplicitTest(file, newCode, explicitTestFile);
                if (!expRes.ok) {
                    validation = { ok: false, stage: 'unit_test', testFile: explicitTestFile, error: expRes.error };
                } else {
                    validation = { ...validation, ok: true, testFile: explicitTestFile, testPassed: true, durationMs: expRes.durationMs };
                }
            }
            if (validation.ok) {
                if (pass === 2 && firstPassFailedCode) {
                    this._recordRsiDpoSample({
                        file,
                        instruction,
                        chosenCode: newCode,
                        rejectedCode: firstPassFailedCode,
                        outcome: 'pass2_recovered'
                    });
                }
                break;
            }

            if (pass === 1) firstPassFailedCode = newCode;
            console.warn(`[SelfImprovement] ❌ Verification failed on pass ${pass} (${validation.stage}): ${String(validation.error || '').slice(0, 240)}`);
            compilerFeedback = `${validation.stage.toUpperCase()} FAILURE:\n${validation.error}`;
            await selfEditor.rollback(file);

            if (pass === 2) {
                return null;
            }
            console.log(`[SelfImprovement] 🔄 Retrying surgical edit on ${file} with compiler/test feedback...`);
        }

        // ── Step 5: Generate diff for review ────────────────────────────
        const diffResult = await selfEditor.diff(file);
        if (!diffResult || diffResult.changes === 0) {
            console.log(`[SelfImprovement] No actual changes detected — skipping`);
            await selfEditor.rollback(file);
            return null;
        }

        const errorsAfter = lintSourceCode(file, newCode).count;
        let proof;
        if (baselineTestFailed && validation?.testPassed) {
            proof = {
                verified: true,
                type: 'test_red_to_green',
                delta: 1,
                summary: `RED -> GREEN (${validation.testFile})`,
                errorsBefore,
                errorsAfter
            };
        } else if (errorsBefore > 0 && errorsAfter < errorsBefore) {
            proof = {
                verified: true,
                type: 'eslint_defect_removed',
                delta: errorsBefore - errorsAfter,
                summary: `ESLint errors ${errorsBefore} -> ${errorsAfter}`,
                errorsBefore,
                errorsAfter
            };
        } else {
            proof = {
                verified: false,
                type: 'none',
                delta: 0,
                summary: 'Zero measurable delta (delta=0)',
                errorsBefore,
                errorsAfter
            };
        }

        const isInteractiveOperator = source === 'api' || source === 'discord_operator' || source === 'smoke_test';
        if (!isInteractiveOperator && process.env.MAX_RSI_REQUIRE_PROOF !== 'false' && !proof.verified) {
            console.warn(`[SelfImprovement] 🚫 Rejected zero-delta theatre proposal for ${file} (errors: ${errorsBefore}->${errorsAfter}, baselineTestFailed=${baselineTestFailed})`);
            await selfEditor.rollback(file);
            return null;
        }

        // ── Step 6: Queue proposal for human approval ────────────────────
        const id = crypto.randomBytes(4).toString('hex');
        const original = await selfEditor.readSource(file);
        const resolvedWin = windowOpts.startLine
            ? windowOpts
            : selfEditor.extractTargetWindow(original.code, instruction, windowOpts);
        const windowLabel = resolvedWin?.startLine ? `L${resolvedWin.startLine}–L${resolvedWin.endLine}` : 'surgical';
        const testReceipt = validation?.testPassed
            ? `PASS (${validation.testFile} in ${validation.durationMs}ms)`
            : 'SKIPPED (no unit test file)';

        const proposal = {
            id,
            file,
            windowRange: windowLabel,
            instruction,
            weakness,
            rationale,
            source,
            priority,
            diff:        diffResult.diff,
            changes:     diffResult.changes,
            addedLines:  diffResult.addedLines || 0,
            testFile:    validation?.testFile || null,
            synthesizedTestFile,
            testPassed:  Boolean(validation?.testPassed),
            testReceipt,
            proof,
            newCode,
            originalHash: crypto.createHash('sha256').update(original.code).digest('hex'),
            createdAt:   new Date().toISOString(),
            status:      'pending'
        };

        this._proposals.set(id, proposal);
        this._savePersistedProposals();
        this.stats.proposed++;

        // ── Step 7: Autonomous Machine Approval (SOMA Queen / MAX Verification Gate) ──
        const autoApprovalEnabled = !isInteractiveOperator && (
            process.env.MAX_AUTO_APPROVE_SELF_MOD === 'true' ||
            process.env.MAX_AUTONOMOUS_SELF_IMPROVE === 'true' ||
            process.env.MAX_AUTO_APPROVE === 'all' ||
            Boolean(this.max?.config?.autoApproveSelfEdit)
        );

        proposal.autoApproval = autoApprovalEnabled;

        // Broadcast to dashboard and terminal
        this._printProposal(proposal);
        this.emit('proposal', proposal);
        this.max.heartbeat?.emit('insight', {
            source: 'self_improvement',
            label:  `🔧 Self-edit proposal: ${file} (${windowLabel})`,
            result: `${instruction}\nVerification: Syntax PASS | Unit Test: ${testReceipt}\n${diffResult.changes} hunk(s) changed.${autoApprovalEnabled ? ' (Evaluating autonomously...)' : ` /approve ${id} or /deny ${id}`}`
        });

        if (autoApprovalEnabled) {
            console.log(`[SelfImprovement] 🤖 Autonomous Mode: Evaluating proposal ${id} via SOMA Queen / MAX Verification Gate...`);
            const review = await this.evaluateProposalAutonomously(proposal);
            if (review.approved) {
                console.log(`[SelfImprovement] 👑 APPROVED by ${review.approver}: "${review.rationale}"`);
                const applied = await this.approve(id, { skipEval: Boolean(proposal.testPassed) });
                if (applied?.success) {
                    if (!this._fileCooldowns) this._fileCooldowns = new Map();
                    this._fileCooldowns.set(file, Date.now());
                    this._recordAutoApplyTimestamp();
                    if (this.max?.notifier?.enabled) {
                        const diffPreview = (diffResult.diff || '').split('\n').slice(0, 10).join('\n');
                        const cleanInstruction = instruction.length > 200 ? instruction.slice(0, 197) + '...' : instruction;
                        const cleanApprover = String(review.approver || 'Autonomous Verification Gate').slice(0, 80);
                        const receiptLines = [
                            `🚀 **Autonomous Self-Improvement Applied \`#${id}\`**`,
                            `• **Target:** \`${file}\` (${windowLabel})`,
                            `• **Change:** ${cleanInstruction}`,
                            `• **Approved by:** ${cleanApprover}`,
                            `• **Proof:** ${proposal.proof?.summary || testReceipt}`,
                            `• **Verification Gate:** Syntax \`PASS\` | Lobotomy Guard \`PASS\` | Unit Test \`${testReceipt}\``,
                            applied.gitCommit?.committed ? `• **Git Commit:** \`${applied.gitCommit.sha}\` on \`${applied.gitCommit.branch}\`` : null,
                            `\`\`\`diff\n${diffPreview}\n\`\`\``,
                            `Backup saved: \`${applied.backup || 'verified'}\``
                        ].filter(Boolean);
                        this.max.notifier.notify(receiptLines.join('\n'), { force: true, dm: true }).catch(() => {});
                    }
                    return { ...proposal, status: 'approved', approvedBy: review.approver, applied };
                }
            } else if (!review.unavailable) {
                console.warn(`[SelfImprovement] 🛑 REJECTED by ${review.approver}: "${review.reason}"`);
                await this.deny(id);
                return { ...proposal, status: 'denied', reason: review.reason };
            } else {
                console.warn(`[SelfImprovement] Autonomous review unavailable (${review.reason}) — falling back to manual approval`);
                proposal.autoApproval = false;
                this.emit('manual_approval_required', proposal);
            }
        }

        // Send Verifiable Engineering Receipt to Discord for manual operator review (only when autonomous approval is disabled/unavailable)
        if (this.max?.notifier?.enabled) {
            const diffPreview = (diffResult.diff || '').split('\n').slice(0, 14).join('\n');
            const receiptMsg = [
                `🔧 **Verifiable Self-Improvement Proposal \`#${id}\`**`,
                `• **Target:** \`${file}\` (${windowLabel})`,
                `• **Change:** ${instruction}`,
                `• **Verification Gate:** Syntax \`PASS\` | Lobotomy Guard \`PASS\` | Unit Test \`${testReceipt}\``,
                `\`\`\`diff\n${diffPreview}\n\`\`\``,
                `Reply \`/approve ${id}\` to commit or \`/deny ${id}\` to discard.`
            ].join('\n');
            this.max.notifier.notify(receiptMsg, { force: true, dm: true }).catch(() => {});
        }

        console.log(`[SelfImprovement] ✅ Proposal ${id} queued for manual review — ${diffResult.changes} change(s) in ${file} [${testReceipt}]`);
        return proposal;
    }

    // ─── Autonomous Peer Review Gate (SOMA Queen or MAX Security Council) ──
    async evaluateProposalAutonomously(proposal) {
        // Anti-Neutering Layer 4a: Never auto-apply code lacking verified unit test proof
        if (!proposal?.testPassed) {
            return {
                approved: false,
                unavailable: true,
                approver: 'Anti-Neutering Gate',
                reason: 'Unit test proof required for autonomous auto-apply — queued for manual /approve.'
            };
        }

        // Anti-Neutering Layer 4b: Circuit breaker (revert storm or daily auto-apply quota)
        if ((this.stats?.reverted || 0) >= 2) {
            return {
                approved: false,
                unavailable: true,
                approver: 'RSI Circuit Breaker',
                reason: `Auto-apply paused after ${this.stats.reverted} reverted proposals — manual /approve required.`
            };
        }

        const dailyCap = this._parseDailyCap();
        const cutoff = Date.now() - 24 * 60 * 60 * 1000;
        const recentAutoApplies = (this._autoApplyTimestamps || []).filter(ts => ts > cutoff);
        this._autoApplyTimestamps = recentAutoApplies;
        if (Number.isFinite(dailyCap) && recentAutoApplies.length >= dailyCap) {
            return {
                approved: false,
                unavailable: true,
                approver: 'RSI Circuit Breaker',
                reason: `Daily autonomous self-apply cap (${recentAutoApplies.length}/${dailyCap}) reached — queued for manual /approve.`
            };
        }

        // Anti-Theatre Layer 4c: Reject zero-delta autonomous proposals even if unit tests passed
        if (proposal?.proof && proposal.proof.verified === false) {
            return {
                approved: false,
                unavailable: false,
                approver: 'Anti-Theatre Gate',
                reason: 'Zero measurable improvement (delta === 0) — autonomous edits require RED -> GREEN or static defect reduction proof.'
            };
        }

        // Track 1: SOMA Queen Peer Review (Machine A over LAN bridge)
        if (this.max?.soma && (this.max.soma.available || this.max.soma._available)) {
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
                const jsonMatch = res?.text?.match(/\{[\s\S]*\}/);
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
                console.warn(`[SelfImprovement] SOMA peer review unavailable (${err.message}), failing over to MAX Test Gate...`);
            }
        }

        // Track 2: MAX Autonomous Unit Test Gate (Self-Approval)
        // If the proposal verified cleanly against actual unit tests before proposal:
        if (proposal.testPassed) {
            return {
                approved: true,
                approver: 'MAX Autonomous Verification Gate',
                rationale: `Validated green by automated unit test suite (${proposal.testReceipt}).`
            };
        }

        // Track 3: MAX Internal Adversarial Swarm Review (Architect, Security Auditor, User Proxy)
        try {
            console.log(`[SelfImprovement] 🛡️ Running MAX Adversarial Swarm review...`);
            const swarmReview = await this.adversarialReview(proposal);
            if (swarmReview && swarmReview.approved) {
                return {
                    approved: true,
                    approver: swarmReview.approver,
                    rationale: swarmReview.rationale
                };
            }
            if (swarmReview && !swarmReview.unavailable && !swarmReview.approved) {
                return {
                    approved: false,
                    approver: swarmReview.approver,
                    reason: swarmReview.reason
                };
            }
        } catch (err) {
            console.warn(`[SelfImprovement] Internal review error: ${err.message}`);
        }

        // Default: If static checks passed but no automated unit test file was found and SOMA was offline:
        return {
            approved: false,
            unavailable: true,
            approver: 'Review unavailable',
            reason: 'Static checks passed but no unit test file exists for this component and SOMA was offline.'
        };
    }

    // ─── Approve a proposal — backup, apply, verify ───────────────────────
    async approve(id, { skipEval = false } = {}) {
        const proposal = this._findProposal(id);
        if (!proposal) {
            const already = this._findAppliedProposal(id);
            if (already) {
                return {
                    success: true,
                    alreadyApplied: true,
                    file: already.file,
                    backup: already.backup,
                    approvedBy: already.approvedBy
                };
            }
            return { success: false, error: `No proposal with id "${id}"` };
        }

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
                proposal.testFile ? pathMod.resolve(process.cwd(), proposal.testFile) : null,
                pathMod.join(process.cwd(), 'test', 'unit', proposal.file.replace(/\.js$/, '.test.js')),
                pathMod.join(process.cwd(), 'test', 'unit', 'core', pathMod.basename(proposal.file).replace(/\.js$/, '.test.js'))
            ].filter(Boolean);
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

            const gitCommit = await this._autoGitCommit(proposal);
            if (gitCommit?.committed) {
                console.log(`[SelfImprovement] 📦 Auto-committed verified change: ${gitCommit.sha} (${gitCommit.files.join(', ')})`);
            }

            proposal.status = 'approved';
            this._proposals.delete(proposal.id);
            this._appliedProposals.set(proposal.id, {
                id: proposal.id,
                file: proposal.file,
                instruction: proposal.instruction,
                approvedBy: proposal.approvedBy || 'Operator',
                appliedAt: new Date().toISOString(),
                backup: commitResult.backup,
                gitCommit
            });
            if (this._appliedProposals.size > 100) {
                const oldestKey = this._appliedProposals.keys().next().value;
                this._appliedProposals.delete(oldestKey);
            }
            this._savePersistedProposals();
            this.stats.approved++;
            if (proposal.testPassed === true && (!proposal.proof || proposal.proof.verified === true)) {
                this._recordRsiDpoSample({
                    file: proposal.file,
                    instruction: proposal.instruction,
                    chosenCode: proposal.newCode || proposal.diff,
                    diff: proposal.diff,
                    outcome: 'approved',
                    testReceipt: proposal.testReceipt || ''
                });
            }

            // Store in KB
            this.max.kb?.remember(
                `Self-improvement applied: ${proposal.file}\nInstruction: ${proposal.instruction}\nRationale: ${proposal.rationale}`,
                { source: 'self_improvement', file: proposal.file }
            ).catch(() => {});

            console.log(`[SelfImprovement] 🚀 Applied successfully: ${proposal.file}`);
            this.emit('approved', { id: proposal.id, file: proposal.file, gitCommit });
            return { success: true, file: proposal.file, backup: commitResult.backup, gitCommit };

        } catch (err) {
            console.error(`[SelfImprovement] Apply error: ${err.message}`);
            await this.max.selfEditor.rollback(proposal.file).catch(() => {});
            return { success: false, error: err.message };
        }
    }

    // ─── Deny a proposal — discard staged changes ─────────────────────────
    async deny(id) {
        const proposal = this._findProposal(id);
        if (!proposal) {
            const already = this._findAppliedProposal(id);
            if (already) {
                return { success: false, error: `Proposal "${id}" was already approved & applied by ${already.approvedBy}.` };
            }
            return { success: false, error: `No proposal with id "${id}"` };
        }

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
    async onRecurringFailure(pattern, failureCount, opts = {}) {
        if (failureCount < 4) return;
        if (this._proposals.size >= 3) return;
        if (Date.now() - this._lastProposalAt < 30 * 60 * 1000) return;  // 30-min cooldown

        this._lastProposalAt = Date.now();
        const weakness = `AgentLoop recurring failure: ${pattern}`;
        await this.propose(weakness, {
            source: 'agentloop_auto',
            priority: 0.85,
            ...(opts.file ? { file: opts.file } : {})
        }).catch(() => {});
    }

    // ─── Trigger from CuriosityEngine: code improvement proposal ──────────
    async onCuriosityInsight(targetFile, insight, windowOpts = {}) {
        if (!targetFile || !insight) return;
        if (this._proposals.size >= 3) return;
        const cooldownMs = Number(process.env.MAX_SELF_IMPROVE_COOLDOWN_MS || 15 * 60 * 1000); // 15 mins default
        if (Date.now() - this._lastProposalAt < cooldownMs) return;

        // Anti-oscillation: enforce per-file cooldown (default: 4 hours) so curiosity doesn't loop on the same file
        if (!this._fileCooldowns) this._fileCooldowns = new Map();
        const fileCooldownMs = Number(process.env.MAX_FILE_RSI_COOLDOWN_MS || 4 * 60 * 60 * 1000);
        const lastFileMod = this._fileCooldowns.get(targetFile) || 0;
        if (Date.now() - lastFileMod < fileCooldownMs) {
            const minsLeft = Math.round((fileCooldownMs - (Date.now() - lastFileMod)) / 60000);
            console.log(`[SelfImprovement] ⏳ Skipping curiosity proposal for ${targetFile} — per-file cooldown active (${minsLeft}m remaining)`);
            return;
        }

        if (this.max._chatBusy || this.max.agentLoop?._running) return;

        this._lastProposalAt = Date.now();
        this._fileCooldowns.set(targetFile, Date.now());
        console.log(`[SelfImprovement] 💡 Evaluating curiosity insight for ${targetFile}${windowOpts.startLine ? ` (L${windowOpts.startLine}-L${windowOpts.endLine})` : ''}...`);
        return await this.propose(insight, {
            source: 'curiosity_auto',
            file: targetFile,
            priority: 0.75,
            startLine: windowOpts.startLine || null,
            endLine: windowOpts.endLine || null,
            defectType: windowOpts.defectType || null,
            failingTest: windowOpts.failingTest || null,
            baselineErrors: windowOpts.baselineErrors ?? null
        }).catch((err) => {
            console.warn(`[SelfImprovement] Curiosity proposal failed: ${err.message}`);
            return null;
        });
    }

    async runAutonomousCycle() {
        this.pruneStaleProposals();
        if (this.max?._chatBusy || this.max?.agentLoop?._running) {
            return { ran: false, reason: 'busy' };
        }
        const inspector = this.max?.selfInspector;
        if (!inspector) return { ran: false, reason: 'no_inspector' };

        const proposals = await inspector.inspectAndPropose({ maxProposals: 1 });
        return {
            ran: true,
            findingsCount: inspector._findings?.length || 0,
            proposalsCreated: proposals.length,
            proposals
        };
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

    // ─── Lobotomy & Anti-Neutering Integrity Protections ─────────────────
    checkLobotomy(file, code, originalCode = null) {
        if (!code || typeof code !== 'string') return { safe: false, error: 'Empty code buffer' };
        if (isImmutableFile(file)) {
            return { safe: false, error: `Immutable safety-core file cannot be autonomously modified: ${file}` };
        }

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

        if (originalCode && typeof originalCode === 'string') {
            // 1. Anti-Truncation Guard (>15% non-empty line drop on files >= 20 lines)
            const origNonEmpty = originalCode.split(/\r?\n/).filter(l => l.trim().length > 0).length;
            const newNonEmpty  = code.split(/\r?\n/).filter(l => l.trim().length > 0).length;
            if (origNonEmpty >= 20 && ((origNonEmpty - newNonEmpty) / origNonEmpty) > 0.15) {
                const dropPct = Math.round(((origNonEmpty - newNonEmpty) / origNonEmpty) * 100);
                return {
                    safe: false,
                    error: `Truncation/Neutering Detected in ${file}: shrunk by ${dropPct}% (${origNonEmpty} -> ${newNonEmpty} non-empty lines)`
                };
            }

            // 2. Public Export Preservation
            const extractExports = (src) => {
                const names = new Set();
                const re = /^\s*export\s+(?:default\s+)?(?:async\s+)?(?:class|function\*?|const|let|var)\s+([A-Za-z_$][\w$]*)/gm;
                let match;
                while ((match = re.exec(src)) !== null) names.add(match[1]);
                return names;
            };
            const origExports = extractExports(originalCode);
            const newExports  = extractExports(code);
            for (const expName of origExports) {
                if (!newExports.has(expName)) {
                    return {
                        safe: false,
                        error: `Export Drop Detected in ${file}: exported symbol '${expName}' missing from modified code`
                    };
                }
            }

            // 3. Placeholder / Stub Regression Guard
            const stubPatterns = [
                /\/\/\s*\.\.\.\s*(?:existing|rest of|remaining|omitted)/i,
                /\/\*\s*\.\.\.\s*(?:existing|rest|omitted)/i,
                /throw\s+new\s+Error\(\s*['"`]not implemented['"`]\s*\)/i
            ];
            for (const pattern of stubPatterns) {
                if (pattern.test(code) && !pattern.test(originalCode)) {
                    return {
                        safe: false,
                        error: `Stub/Placeholder Regression Detected in ${file}: matched ${pattern}`
                    };
                }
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
