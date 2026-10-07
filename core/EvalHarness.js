// ═══════════════════════════════════════════════════════════════════════════
// EvalHarness.js — Objective fitness function for MAX's self-improvement
//
// Every autonomous change is judged by measured behaviour, not by an LLM's
// opinion of a diff:
//
//   EvalHarness  runs a fixed suite set in a given directory and returns a
//                per-test pass/fail map plus a weighted score.
//   compareRuns  pure function: baseline vs candidate → accept/reject with
//                explicit regressions and improvements.
//   EvalGate     sandbox + harness: materialises a candidate in a worktree,
//                scores baseline (cached by working-tree fingerprint) and
//                candidate, and returns a verdict. History is appended to
//                .max/eval/history.jsonl so the meta-learner can mine it.
//
// Acceptance rule (strict by default):
//   - zero regressions (a test that passed on baseline must still pass)
//   - no critical suite may error/time out
//   - candidate score >= baseline score + minDelta
// ═══════════════════════════════════════════════════════════════════════════

import { execFile } from 'child_process';
import { promisify } from 'util';
import crypto from 'crypto';
import fs from 'fs/promises';
import { existsSync, mkdirSync, appendFileSync, readFileSync, writeFileSync } from 'fs';
import path from 'path';
import os from 'os';
import { CandidateSandbox } from './CandidateSandbox.js';

const execFileAsync = promisify(execFile);

/** Default suite set: the full unit suite is the regression floor. */
export const DEFAULT_SUITES = Object.freeze([
    Object.freeze({
        id: 'unit',
        kind: 'jest',
        paths: ['test/unit'],
        weight: 1,
        critical: true,
        timeoutMs: 10 * 60_000
    })
]);

/**
 * Pure comparison of two harness runs.
 * @returns {{accept:boolean, reason:string, delta:number, regressions:string[], improvements:string[], newFailures:string[]}}
 */
export function compareRuns(baseline, candidate, { minDelta = 0, allowRegressions = 0 } = {}) {
    if (!baseline || !candidate) {
        return { accept: false, reason: 'missing_run', delta: 0, regressions: [], improvements: [], newFailures: [] };
    }
    const regressions = [];
    const improvements = [];
    const newFailures = [];
    const base = baseline.tests || {};
    const cand = candidate.tests || {};

    for (const [name, status] of Object.entries(base)) {
        const now = cand[name];
        if (status === 'passed' && now !== 'passed') regressions.push(name);
        if (status !== 'passed' && now === 'passed') improvements.push(name);
    }
    for (const [name, status] of Object.entries(cand)) {
        if (!(name in base)) {
            if (status === 'passed') improvements.push(name);
            else newFailures.push(name);
        }
    }

    const delta = Number(((candidate.score ?? 0) - (baseline.score ?? 0)).toFixed(6));
    const criticalErrors = (candidate.suites || []).filter(s => s.critical && s.error);

    let accept = true;
    let reason = 'improved_or_equal';
    if (criticalErrors.length) {
        accept = false;
        reason = `critical_suite_error:${criticalErrors.map(s => s.id).join(',')}`;
    } else if (regressions.length > allowRegressions) {
        accept = false;
        reason = `regressions:${regressions.length}`;
    } else if (newFailures.length) {
        accept = false;
        reason = `new_failing_tests:${newFailures.length}`;
    } else if (delta < minDelta) {
        accept = false;
        reason = `insufficient_delta:${delta}<${minDelta}`;
    }
    return { accept, reason, delta, regressions, improvements, newFailures };
}

/** Parse Jest's --json output into { testKey: status }. */
export function parseJestJson(json, cwd) {
    const tests = {};
    let passed = 0;
    let failed = 0;
    for (const file of json?.testResults || []) {
        const rel = path.relative(cwd, file.name || file.testFilePath || '').split(path.sep).join('/');
        const assertions = file.assertionResults || [];
        if (!assertions.length && file.status === 'failed') {
            // Suite failed to load (syntax/import error) — count as one failing test.
            tests[`${rel}::<suite>`] = 'failed';
            failed++;
            continue;
        }
        for (const a of assertions) {
            const key = `${rel}::${a.fullName || a.title}`;
            const status = a.status === 'passed' ? 'passed' : (a.status === 'pending' || a.status === 'skipped' || a.status === 'todo') ? 'skipped' : 'failed';
            if (status === 'skipped') continue;
            tests[key] = status;
            status === 'passed' ? passed++ : failed++;
        }
    }
    return { tests, passed, failed };
}

export class EvalHarness {
    /**
     * @param {object} opts
     * @param {Array} [opts.suites]   suite definitions (see DEFAULT_SUITES)
     * @param {Function} [opts.run]   injectable execFile(cmd, args, opts) for tests
     * @param {string} [opts.node]    node binary
     */
    constructor({ suites = DEFAULT_SUITES, run = null, node = process.execPath } = {}) {
        this.suites = suites;
        this.node = node;
        this._run = run || ((cmd, args, opts) => execFileAsync(cmd, args, { windowsHide: true, maxBuffer: 256 * 1024 * 1024, ...opts }));
    }

    /** Stable hash of the suite configuration — part of the baseline cache key. */
    configHash() {
        return crypto.createHash('sha256').update(JSON.stringify(this.suites)).digest('hex').slice(0, 12);
    }

    async _runJestSuite(suite, cwd) {
        const outFile = path.join(os.tmpdir(), `max-eval-${process.pid}-${crypto.randomBytes(4).toString('hex')}.json`);
        const jestBin = path.join(cwd, 'node_modules', 'jest', 'bin', 'jest.js');
        const args = [
            '--experimental-vm-modules', jestBin, ...(suite.paths || []),
            '--json', `--outputFile=${outFile}`, '--passWithNoTests', '--forceExit',
            `--maxWorkers=${suite.maxWorkers || 2}`, '--ci'
        ];
        try {
            await this._run(this.node, args, { cwd, timeout: suite.timeoutMs || 600_000, env: { ...process.env, MAX_EVAL_RUN: '1', CI: 'true' } });
        } catch (err) {
            // Jest exits non-zero when tests fail; the JSON file is still authoritative.
            if (!existsSync(outFile)) {
                return { error: err.killed ? 'timeout' : String(err.stderr || err.message).slice(-2000), tests: {}, passed: 0, failed: 0 };
            }
        }
        try {
            const json = JSON.parse(await fs.readFile(outFile, 'utf8'));
            return parseJestJson(json, cwd);
        } catch (err) {
            return { error: `unparseable_jest_output: ${err.message}`, tests: {}, passed: 0, failed: 0 };
        } finally {
            await fs.rm(outFile, { force: true }).catch(() => {});
        }
    }

    async _runScriptSuite(suite, cwd) {
        // A script suite passes iff it exits 0. Optional `expectStdout` regex.
        try {
            const { stdout } = await this._run(suite.cmd || this.node, suite.args || [], {
                cwd, timeout: suite.timeoutMs || 300_000, env: { ...process.env, MAX_EVAL_RUN: '1' }
            });
            const ok = suite.expectStdout ? new RegExp(suite.expectStdout).test(String(stdout)) : true;
            return { tests: { [`${suite.id}::script`]: ok ? 'passed' : 'failed' }, passed: ok ? 1 : 0, failed: ok ? 0 : 1 };
        } catch (err) {
            return { error: err.killed ? 'timeout' : null, tests: { [`${suite.id}::script`]: 'failed' }, passed: 0, failed: 1 };
        }
    }

    /** Run all suites in `cwd` and return a scored run. */
    async run(cwd = process.cwd()) {
        const started = Date.now();
        const suites = [];
        const tests = {};
        let weighted = 0;
        let totalWeight = 0;

        for (const suite of this.suites) {
            const t0 = Date.now();
            let res;
            if (suite.kind === 'jest') res = await this._runJestSuite(suite, cwd);
            else if (suite.kind === 'script') res = await this._runScriptSuite(suite, cwd);
            else if (suite.kind === 'fn' && typeof suite.fn === 'function') {
                try { res = await suite.fn(cwd); } catch (err) { res = { error: err.message, tests: {}, passed: 0, failed: 1 }; }
            } else {
                res = { error: `unknown_suite_kind:${suite.kind}`, tests: {}, passed: 0, failed: 0 };
            }

            for (const [k, v] of Object.entries(res.tests || {})) tests[`${suite.id}/${k}`] = v;
            const total = (res.passed || 0) + (res.failed || 0);
            const passRate = total ? res.passed / total : (res.error ? 0 : 1);
            const weight = suite.weight ?? 1;
            weighted += passRate * weight;
            totalWeight += weight;
            suites.push({ id: suite.id, critical: !!suite.critical, passed: res.passed || 0, failed: res.failed || 0, passRate, error: res.error || null, durationMs: Date.now() - t0 });
        }

        const passed = Object.values(tests).filter(s => s === 'passed').length;
        return {
            score: totalWeight ? Number((weighted / totalWeight).toFixed(6)) : 0,
            passed,
            failed: Object.keys(tests).length - passed,
            total: Object.keys(tests).length,
            suites,
            tests,
            durationMs: Date.now() - started
        };
    }
}

/** Gate is on by default, but never inside an eval run or a Jest worker unless forced. */
export function defaultGateEnabled(env = process.env) {
    if (env.MAX_EVAL_GATE === 'off') return false;
    if (env.MAX_EVAL_GATE === 'on') return true;
    if (env.MAX_EVAL_RUN === '1') return false;
    if (env.JEST_WORKER_ID) return false;
    return true;
}

export class EvalGate {
    /**
     * @param {object} opts
     * @param {EvalHarness} [opts.harness]
     * @param {CandidateSandbox} [opts.sandbox]
     * @param {string} [opts.stateDir]  where baselines + history live (default .max/eval)
     * @param {number} [opts.minDelta]  required score improvement (default 0 = no regressions)
     */
    constructor({ harness = new EvalHarness(), sandbox = new CandidateSandbox(), stateDir = path.join(process.cwd(), '.max', 'eval'), minDelta = 0, enabled = defaultGateEnabled() } = {}) {
        this.harness = harness;
        this.sandbox = sandbox;
        this.stateDir = stateDir;
        this.minDelta = minDelta;
        this.enabled = enabled;
        this._busy = Promise.resolve();
        this.stats = { evaluations: 0, accepted: 0, rejected: 0, errors: 0, baselineCacheHits: 0 };
    }

    _baselinePath(fingerprint) {
        return path.join(this.stateDir, `baseline-${fingerprint}-${this.harness.configHash()}.json`);
    }

    _loadBaseline(fingerprint) {
        try {
            const p = this._baselinePath(fingerprint);
            if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8'));
        } catch { /* stale/corrupt cache — recompute */ }
        return null;
    }

    _saveBaseline(fingerprint, run) {
        try {
            mkdirSync(this.stateDir, { recursive: true });
            writeFileSync(this._baselinePath(fingerprint), JSON.stringify(run));
        } catch (err) {
            console.warn(`[EvalGate] Could not cache baseline: ${err.message}`);
        }
    }

    _record(entry) {
        try {
            mkdirSync(this.stateDir, { recursive: true });
            appendFileSync(path.join(this.stateDir, 'history.jsonl'), JSON.stringify(entry) + '\n');
        } catch { /* history is best-effort */ }
    }

    /** Score the current working tree (cached by fingerprint). */
    async baseline({ refresh = false } = {}) {
        const { fingerprint, head } = await this.sandbox.stateFingerprint();
        if (!refresh) {
            const cached = this._loadBaseline(fingerprint);
            if (cached) { this.stats.baselineCacheHits++; return { ...cached, fingerprint, head, cached: true }; }
        }
        const sb = await this.sandbox.create('baseline');
        try {
            const run = await this.harness.run(sb.dir);
            this._saveBaseline(fingerprint, run);
            return { ...run, fingerprint, head, cached: false };
        } finally {
            await this.sandbox.destroy(sb);
        }
    }

    /**
     * Evaluate a candidate change set. Serialised: only one evaluation runs at a time.
     * @param {object} candidate
     * @param {Object<string,string>} candidate.files  relPath → full new content
     * @param {string} [candidate.label]
     * @param {string} [candidate.source]
     * @param {number} [candidate.minDelta]
     */
    evaluate(candidate) {
        const job = this._busy.then(() => this._evaluate(candidate));
        this._busy = job.catch(() => {});
        return job;
    }

    async _evaluate({ files = {}, label = 'candidate', source = 'unknown', minDelta = this.minDelta } = {}) {
        const started = Date.now();
        this.stats.evaluations++;
        if (!Object.keys(files).length) {
            return { accept: false, reason: 'empty_candidate', delta: 0, regressions: [], improvements: [], newFailures: [] };
        }
        let sb = null;
        try {
            const base = await this.baseline();
            sb = await this.sandbox.create(label);
            await this.sandbox.applyFiles(sb, files);
            const cand = await this.harness.run(sb.dir);
            const verdict = compareRuns(base, cand, { minDelta });
            verdict.accept ? this.stats.accepted++ : this.stats.rejected++;

            const result = {
                ...verdict,
                baseline: { score: base.score, passed: base.passed, total: base.total, fingerprint: base.fingerprint, cached: base.cached },
                candidate: { score: cand.score, passed: cand.passed, total: cand.total, suites: cand.suites },
                durationMs: Date.now() - started
            };
            this._record({
                ts: new Date().toISOString(), label, source, files: Object.keys(files),
                accept: verdict.accept, reason: verdict.reason, delta: verdict.delta,
                regressions: verdict.regressions.slice(0, 20), improvements: verdict.improvements.slice(0, 20),
                baselineScore: base.score, candidateScore: cand.score, durationMs: result.durationMs
            });
            return result;
        } catch (err) {
            this.stats.errors++;
            this._record({ ts: new Date().toISOString(), label, source, files: Object.keys(files), accept: false, reason: 'eval_error', error: err.message });
            return { accept: false, reason: `eval_error: ${err.message}`, delta: 0, regressions: [], improvements: [], newFailures: [], error: err.message };
        } finally {
            if (sb) await this.sandbox.destroy(sb).catch(() => {});
        }
    }

    /** Recent history entries (newest last). */
    history(limit = 50) {
        try {
            const p = path.join(this.stateDir, 'history.jsonl');
            if (!existsSync(p)) return [];
            return readFileSync(p, 'utf8').trim().split('\n').filter(Boolean).slice(-limit).map(l => JSON.parse(l));
        } catch { return []; }
    }

    getStatus() {
        return { enabled: this.enabled, minDelta: this.minDelta, suites: this.harness.suites.map(s => s.id), activeSandboxes: this.sandbox.list(), ...this.stats };
    }
}
