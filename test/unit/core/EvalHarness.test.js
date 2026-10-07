import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { compareRuns, parseJestJson, EvalHarness, EvalGate, defaultGateEnabled } from '../../../core/EvalHarness.js';

const run = (score, tests, suites = []) => ({ score, tests, suites, passed: 0, total: 0 });

describe('compareRuns', () => {
    test('accepts equal runs with no regressions', () => {
        const v = compareRuns(run(1, { a: 'passed' }), run(1, { a: 'passed' }));
        expect(v.accept).toBe(true);
        expect(v.regressions).toEqual([]);
    });

    test('rejects any regression even if score is unchanged', () => {
        const v = compareRuns(
            run(0.5, { a: 'passed', b: 'failed' }),
            run(0.5, { a: 'failed', b: 'passed' })
        );
        expect(v.accept).toBe(false);
        expect(v.reason).toMatch(/^regressions:1/);
        expect(v.regressions).toEqual(['a']);
        expect(v.improvements).toEqual(['b']);
    });

    test('rejects new failing tests introduced by the candidate', () => {
        const v = compareRuns(run(1, { a: 'passed' }), run(1, { a: 'passed', c: 'failed' }));
        expect(v.accept).toBe(false);
        expect(v.newFailures).toEqual(['c']);
    });

    test('enforces minDelta', () => {
        const v = compareRuns(run(0.9, { a: 'passed' }), run(0.9, { a: 'passed' }), { minDelta: 0.01 });
        expect(v.accept).toBe(false);
        expect(v.reason).toMatch(/insufficient_delta/);
    });

    test('rejects when a critical suite errors', () => {
        const v = compareRuns(run(1, {}), run(1, {}, [{ id: 'unit', critical: true, error: 'timeout' }]));
        expect(v.accept).toBe(false);
        expect(v.reason).toBe('critical_suite_error:unit');
    });

    test('rejects missing runs', () => {
        expect(compareRuns(null, run(1, {})).accept).toBe(false);
    });
});

describe('parseJestJson', () => {
    test('maps assertions and treats load failures as a failing test', () => {
        const cwd = path.resolve('/repo');
        const parsed = parseJestJson({
            testResults: [
                { name: path.join(cwd, 'test', 'a.test.js'), assertionResults: [
                    { fullName: 'x works', status: 'passed' },
                    { fullName: 'y works', status: 'failed' },
                    { fullName: 'z todo', status: 'pending' }
                ] },
                { name: path.join(cwd, 'test', 'broken.test.js'), status: 'failed', assertionResults: [] }
            ]
        }, cwd);
        expect(parsed.tests).toEqual({
            'test/a.test.js::x works': 'passed',
            'test/a.test.js::y works': 'failed',
            'test/broken.test.js::<suite>': 'failed'
        });
        expect(parsed.passed).toBe(1);
        expect(parsed.failed).toBe(2);
    });
});

describe('EvalHarness.run', () => {
    test('computes a weighted score across suites', async () => {
        const harness = new EvalHarness({ suites: [
            { id: 'a', kind: 'fn', weight: 3, fn: async () => ({ tests: { t1: 'passed', t2: 'passed' }, passed: 2, failed: 0 }) },
            { id: 'b', kind: 'fn', weight: 1, fn: async () => ({ tests: { t1: 'failed' }, passed: 0, failed: 1 }) }
        ] });
        const r = await harness.run('/tmp');
        expect(r.score).toBeCloseTo(0.75);
        expect(r.tests).toEqual({ 'a/t1': 'passed', 'a/t2': 'passed', 'b/t1': 'failed' });
        expect(r.passed).toBe(2);
        expect(r.total).toBe(3);
    });

    test('script suites pass on exit 0 and fail on throw', async () => {
        let call = 0;
        const harness = new EvalHarness({
            suites: [{ id: 's1', kind: 'script', args: ['x'] }, { id: 's2', kind: 'script', args: ['y'] }],
            run: async () => { if (call++ === 1) throw new Error('exit 1'); return { stdout: 'ok' }; }
        });
        const r = await harness.run('/tmp');
        expect(r.tests).toEqual({ 's1/s1::script': 'passed', 's2/s2::script': 'failed' });
    });
});

describe('EvalGate', () => {
    let stateDir;
    beforeEach(async () => { stateDir = await fs.mkdtemp(path.join(os.tmpdir(), 'evalgate-')); });
    afterEach(async () => { await fs.rm(stateDir, { recursive: true, force: true }); });

    function fakeSandbox() {
        const sb = {
            created: [], destroyed: [], applied: [],
            stateFingerprint: async () => ({ head: 'abc', fingerprint: 'fp1' }),
            create: async (label) => { const s = { id: label, dir: `/sb/${label}` }; sb.created.push(label); return s; },
            applyFiles: async (s, files) => { sb.applied.push(files); },
            destroy: async (s) => { sb.destroyed.push(s.id); },
            list: () => []
        };
        return sb;
    }

    test('accepts a candidate that fixes a test and caches the baseline', async () => {
        const sandbox = fakeSandbox();
        const harness = new EvalHarness({ suites: [{ id: 'u', kind: 'fn', fn: async (dir) => dir.includes('baseline')
            ? { tests: { a: 'passed', b: 'failed' }, passed: 1, failed: 1 }
            : { tests: { a: 'passed', b: 'passed' }, passed: 2, failed: 0 } }] });
        const gate = new EvalGate({ harness, sandbox, stateDir, enabled: true });

        const v1 = await gate.evaluate({ files: { 'core/X.js': 'x' }, label: 'c1' });
        expect(v1.accept).toBe(true);
        expect(v1.delta).toBeCloseTo(0.5);
        expect(v1.baseline.cached).toBe(false);

        const v2 = await gate.evaluate({ files: { 'core/X.js': 'x' }, label: 'c2' });
        expect(v2.baseline.cached).toBe(true);
        expect(sandbox.created.filter(l => l === 'baseline')).toHaveLength(1);
        expect(sandbox.destroyed).toEqual(expect.arrayContaining(['baseline', 'c1', 'c2']));

        const hist = gate.history();
        expect(hist).toHaveLength(2);
        expect(hist[0]).toMatchObject({ label: 'c1', accept: true });
    });

    test('rejects a regressing candidate', async () => {
        const harness = new EvalHarness({ suites: [{ id: 'u', kind: 'fn', fn: async (dir) => dir.includes('baseline')
            ? { tests: { a: 'passed' }, passed: 1, failed: 0 }
            : { tests: { a: 'failed' }, passed: 0, failed: 1 } }] });
        const gate = new EvalGate({ harness, sandbox: fakeSandbox(), stateDir, enabled: true });
        const v = await gate.evaluate({ files: { 'core/X.js': 'x' } });
        expect(v.accept).toBe(false);
        expect(v.regressions).toEqual(['u/a']);
        expect(gate.stats.rejected).toBe(1);
    });

    test('rejects empty candidates and converts sandbox errors into rejections', async () => {
        const sandbox = fakeSandbox();
        sandbox.create = async () => { throw new Error('git missing'); };
        const gate = new EvalGate({ harness: new EvalHarness({ suites: [] }), sandbox, stateDir, enabled: true });
        expect((await gate.evaluate({ files: {} })).reason).toBe('empty_candidate');
        const v = await gate.evaluate({ files: { 'a.js': '1' } });
        expect(v.accept).toBe(false);
        expect(v.reason).toMatch(/eval_error: git missing/);
    });

    test('serialises concurrent evaluations', async () => {
        let active = 0; let peak = 0;
        const harness = new EvalHarness({ suites: [{ id: 'u', kind: 'fn', fn: async () => {
            active++; peak = Math.max(peak, active);
            await new Promise(r => setTimeout(r, 10));
            active--;
            return { tests: { a: 'passed' }, passed: 1, failed: 0 };
        } }] });
        const gate = new EvalGate({ harness, sandbox: fakeSandbox(), stateDir, enabled: true });
        await Promise.all([1, 2, 3].map(i => gate.evaluate({ files: { 'a.js': String(i) }, label: `c${i}` })));
        expect(peak).toBe(1);
    });
});

describe('defaultGateEnabled', () => {
    test('honours explicit flags and recursion guards', () => {
        expect(defaultGateEnabled({})).toBe(true);
        expect(defaultGateEnabled({ MAX_EVAL_GATE: 'off' })).toBe(false);
        expect(defaultGateEnabled({ MAX_EVAL_RUN: '1' })).toBe(false);
        expect(defaultGateEnabled({ JEST_WORKER_ID: '1' })).toBe(false);
        expect(defaultGateEnabled({ JEST_WORKER_ID: '1', MAX_EVAL_GATE: 'on' })).toBe(true);
    });
});
