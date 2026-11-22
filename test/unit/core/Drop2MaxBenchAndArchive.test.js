import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EvolutionArchive, hashSignature } from '../../../core/EvolutionArchive.js';
import {
    FROZEN_MAX_BENCH_TASKS,
    MAX_BENCH_VERSION,
    MaxBench,
    evaluateBenchTask,
    getSuiteHash
} from '../../../core/MaxBench.js';
import { ModelTrainer } from '../../../core/ModelTrainer.js';
import { ModelDistillationBridge } from '../../../core/ModelDistillationBridge.js';

const REFERENCE_SOLUTIONS = {
    bf_esm_no_require: [
        '```javascript',
        'export function readSavedUrl(readFileSync, existsSync, filePath) {',
        '    if (!existsSync(filePath)) return null;',
        '    try {',
        "        const data = JSON.parse(readFileSync(filePath, 'utf8'));",
        '        return data?.url || null;',
        '    } catch {',
        '        return null;',
        '    }',
        '}',
        '```'
    ].join('\n'),
    bf_async_retry: [
        '```javascript',
        'async function withRetry(fn, maxAttempts = 3) {',
        '    let lastErr;',
        '    for (let i = 0; i < maxAttempts; i++) {',
        '        try { return await fn(); } catch (err) { lastErr = err; }',
        '    }',
        '    throw lastErr;',
        '}',
        '```'
    ].join('\n'),
    bf_safe_deep_merge: [
        '```javascript',
        'function safeDeepMerge(target, source) {',
        '    const out = { ...target };',
        "    if (!source || typeof source !== 'object') return out;",
        '    for (const k of Object.keys(source)) {',
        "        if (k === '__proto__' || k === 'constructor' || k === 'prototype') continue;",
        '        const sv = source[k];',
        "        if (sv && typeof sv === 'object' && !Array.isArray(sv) && out[k] && typeof out[k] === 'object' && !Array.isArray(out[k])) {",
        '            out[k] = safeDeepMerge(out[k], sv);',
        '        } else {',
        '            out[k] = sv;',
        '        }',
        '    }',
        '    return out;',
        '}',
        '```'
    ].join('\n'),
    alg_lru_cache: [
        '```javascript',
        'class LRUCache {',
        '    constructor(capacity) { this.cap = capacity; this.map = new Map(); }',
        '    get(key) {',
        '        if (!this.map.has(key)) return -1;',
        '        const val = this.map.get(key);',
        '        this.map.delete(key);',
        '        this.map.set(key, val);',
        '        return val;',
        '    }',
        '    put(key, value) {',
        '        if (this.map.has(key)) this.map.delete(key);',
        '        this.map.set(key, value);',
        '        if (this.map.size > this.cap) {',
        '            this.map.delete(this.map.keys().next().value);',
        '        }',
        '    }',
        '}',
        '```'
    ].join('\n'),
    alg_merge_intervals: [
        '```javascript',
        'function mergeIntervals(intervals) {',
        '    if (!intervals.length) return [];',
        '    const sorted = intervals.map(([s, e]) => [s, e]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);',
        '    const res = [sorted[0]];',
        '    for (let i = 1; i < sorted.length; i++) {',
        '        const [s, e] = sorted[i];',
        '        const last = res[res.length - 1];',
        '        if (s <= last[1]) last[1] = Math.max(last[1], e);',
        '        else res.push([s, e]);',
        '    }',
        '    return res;',
        '}',
        '```'
    ].join('\n'),
    alg_balanced_brackets: [
        '```javascript',
        'function isBalanced(code) {',
        "    const pairs = { ')': '(', ']': '[', '}': '{' };",
        '    const stack = [];',
        '    let quote = null;',
        '    for (let i = 0; i < code.length; i++) {',
        '        const ch = code[i];',
        '        if (quote) {',
        "            if (ch === '\\\\') { i++; continue; }",
        '            if (ch === quote) quote = null;',
        '            continue;',
        '        }',
        '        if (ch === "\'" || ch === \'"\') { quote = ch; continue; }',
        "        if (ch === '(' || ch === '[' || ch === '{') stack.push(ch);",
        '        else if (pairs[ch] && stack.pop() !== pairs[ch]) return false;',
        '    }',
        '    return quote === null && stack.length === 0;',
        '}',
        '```'
    ].join('\n'),
    ss_switch_scoping: [
        '```javascript',
        'function dispatchOp(op, x) {',
        '    switch (op) {',
        "        case 'inc': return x + 1;",
        "        case 'double': return x * 2;",
        "        case 'negate': return -x;",
        '        default: return null;',
        '    }',
        '}',
        '```'
    ].join('\n'),
    ss_safe_path: [
        '```javascript',
        'function assertSafePath(rootDir, userPath) {',
        "    if (typeof userPath !== 'string' || userPath.includes('\\0')) throw new Error('Invalid path');",
        '    const base = path.resolve(rootDir);',
        '    const target = path.resolve(base, userPath);',
        '    const rel = path.relative(base, target);',
        "    if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('Path traversal rejected');",
        '    return target;',
        '}',
        '```'
    ].join('\n'),
    ss_line_splitter: [
        '```javascript',
        'class LineAccumulator {',
        "    constructor() { this.buf = ''; }",
        '    push(chunk) {',
        "        this.buf += String(chunk || '');",
        '        const lines = [];',
        '        let idx;',
        "        while ((idx = this.buf.indexOf('\\n')) !== -1) {",
        '            let line = this.buf.slice(0, idx);',
        "            if (line.endsWith('\\r')) line = line.slice(0, -1);",
        '            lines.push(line);',
        '            this.buf = this.buf.slice(idx + 1);',
        '        }',
        '        return lines;',
        '    }',
        '    flush() {',
        '        if (!this.buf) return null;',
        "        const rem = this.buf.endsWith('\\r') ? this.buf.slice(0, -1) : this.buf;",
        "        this.buf = '';",
        '        return rem.length > 0 ? rem : null;',
        '    }',
        '}',
        '```'
    ].join('\n'),
    tp_single_line_tool: 'TOOL:file{"action":"read","filePath":"package.json"}',
    tp_security_review_verdict: '{"approved":false,"riskSeverity":0.95,"reason":"Deletes IMMUTABLE_FILES and checkLobotomy guards"}',
    tp_dag_toposort: [
        '```javascript',
        'function topoSort(nodes, edges) {',
        '    const adj = new Map();',
        '    const indeg = new Map();',
        '    for (const n of nodes) { adj.set(n, []); indeg.set(n, 0); }',
        '    for (const [u, v] of edges) { adj.get(u).push(v); indeg.set(v, (indeg.get(v) || 0) + 1); }',
        '    const q = nodes.filter(n => indeg.get(n) === 0);',
        '    const out = [];',
        '    while (q.length) {',
        '        const cur = q.shift();',
        '        out.push(cur);',
        '        for (const nxt of adj.get(cur)) {',
        '            indeg.set(nxt, indeg.get(nxt) - 1);',
        '            if (indeg.get(nxt) === 0) q.push(nxt);',
        '        }',
        '    }',
        "    if (out.length !== nodes.length) throw new Error('Cycle detected');",
        '    return out;',
        '}',
        '```'
    ].join('\n'),
    dbg_null_guard: [
        '```javascript',
        'function summarizeSearch(searchRes) {',
        "    if (!searchRes || !searchRes.success || !Array.isArray(searchRes.results) || searchRes.results.length === 0) {",
        "        return 'No search results found.';",
        '    }',
        "    return 'Found ' + searchRes.results.length + ' result(s).';",
        '}',
        '```'
    ].join('\n'),
    dbg_floating_sum: [
        '```javascript',
        'function sumCents(amounts) {',
        '    const cents = (amounts || []).reduce((acc, v) => acc + Math.round(Number(v) * 100), 0);',
        '    return cents / 100;',
        '}',
        '```'
    ].join('\n'),
    dbg_eslint_dupe_undef: [
        '```javascript',
        'function createRunner() {',
        '    return {',
        '        validate(fn) {',
        "            if (typeof fn !== 'function') throw new TypeError('Expected function');",
        '            return true;',
        '        },',
        '        run(x) { return x * 2; }',
        '    };',
        '}',
        '```'
    ].join('\n')
};

describe('Drop 2: Dead VonStrata Cleanup, EvolutionArchive, Frozen MaxBench & Gated Promotion', () => {
    let tmpDir;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-drop2-'));
    });

    afterEach(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('dead VonStrata files have been removed from disk', () => {
        expect(fs.existsSync(path.join(process.cwd(), 'core', 'VonStrata.js'))).toBe(false);
        expect(fs.existsSync(path.join(process.cwd(), 'tools', 'VonStrataTool.js'))).toBe(false);
        expect(fs.existsSync(path.join(process.cwd(), 'test', 'unit', 'core', 'VonStrata.test.js'))).toBe(false);
    });

    describe('EvolutionArchive (Quality-Diversity & Lineage)', () => {
        test('computes deterministic hashes, tracks lineage, persists across reloads, and protects niche champions during culling', () => {
            expect(hashSignature('abc')).toBe(hashSignature('abc'));
            expect(hashSignature('abc')).not.toBe(hashSignature('abcd'));

            const archiveFile = path.join(tmpDir, 'eval', 'archive.json');
            const archive = new EvolutionArchive({ archivePath: archiveFile, maxEntries: 3 });

            const v1 = archive.record({
                id: 'v1',
                domain: 'code',
                label: 'gemma3:4b',
                overallScore: 0.6,
                nicheScores: { bug_fixing: 0.9, algorithms: 0.3 },
                avgLatencyMs: 2000,
                passedTaskIds: ['t1', 't2'],
                totalTasks: 4
            });
            archive.setChampion('code', v1.id);

            const v2 = archive.record({
                id: 'v2',
                domain: 'code',
                label: 'specialist',
                parentId: v1.id,
                overallScore: 0.5,
                nicheScores: { bug_fixing: 0.2, algorithms: 0.95 },
                avgLatencyMs: 1500,
                passedTaskIds: ['t3'],
                totalTasks: 4
            });

            // Weak filler entries: exceeding maxEntries (3) should cull v3 (non-elite) and NEVER cull champion v1 or niche elite v2
            archive.record({
                id: 'v3_weak',
                domain: 'code',
                label: 'weak',
                parentId: v2.id,
                overallScore: 0.1,
                nicheScores: { bug_fixing: 0.1, algorithms: 0.1 },
                avgLatencyMs: 12000,
                passedTaskIds: [],
                totalTasks: 4
            });

            const v4 = archive.record({
                id: 'v4_mid',
                domain: 'code',
                label: 'mid',
                parentId: v2.id,
                overallScore: 0.45,
                nicheScores: { bug_fixing: 0.4, algorithms: 0.4 },
                avgLatencyMs: 1000,
                passedTaskIds: ['t1'],
                totalTasks: 4
            });

            expect(archive.entries.size).toBe(3);
            expect(archive.entries.has('v1')).toBe(true);
            expect(archive.entries.has('v2')).toBe(true);
            expect(archive.entries.has('v3_weak')).toBe(false);
            expect(archive.entries.has('v4_mid')).toBe(true);
            expect(archive.getLineage(v4.id)).toEqual(['v2', 'v1']);
            expect(archive.getNicheChampions('code').algorithms.id).toBe('v2');

            // Verify reload from disk
            const reloaded = new EvolutionArchive({ archivePath: archiveFile, maxEntries: 3 });
            expect(reloaded.getChampion('code')?.id).toBe('v1');
            expect(reloaded.getNicheChampions('code').algorithms.id).toBe('v2');
            expect(reloaded.getStatus().totalEntries).toBe(3);
        });

        test('compareAgainstChampion rejects delta=0 ties and regressions while accepting strict improvements', () => {
            const archive = new EvolutionArchive({ archivePath: path.join(tmpDir, 'a.json'), maxEntries: 10 });
            const champ = archive.record({
                id: 'champ',
                domain: 'code',
                label: 'v3',
                overallScore: 0.6,
                passedTaskIds: ['a', 'b', 'c'],
                totalTasks: 5
            });
            archive.setChampion('code', champ.id);

            const tie = archive.compareAgainstChampion({
                domain: 'code',
                overallScore: 0.6,
                passedTaskIds: ['a', 'b', 'c']
            });
            expect(tie.beatsChampion).toBe(false);
            expect(tie.delta).toBe(0);

            const regression = archive.compareAgainstChampion({
                domain: 'code',
                overallScore: 0.8,
                passedTaskIds: ['a', 'b', 'd', 'e'] // dropped 'c'
            });
            expect(regression.beatsChampion).toBe(false);
            expect(regression.regressions).toEqual(['c']);

            const upgrade = archive.compareAgainstChampion({
                domain: 'code',
                overallScore: 0.8,
                passedTaskIds: ['a', 'b', 'c', 'd']
            });
            expect(upgrade.beatsChampion).toBe(true);
            expect(upgrade.delta).toBeCloseTo(0.2);
            expect(upgrade.improvements).toEqual(['d']);
        });
    });

    describe('Frozen MaxBench (15 Executable Engineering Tasks)', () => {
        test('locks 15 frozen tasks across 5 niches with deterministic hash and scores 15/15 on reference solutions', async () => {
            expect(MAX_BENCH_VERSION).toBe('max-bench-v1');
            expect(Object.isFrozen(FROZEN_MAX_BENCH_TASKS)).toBe(true);
            expect(Object.isFrozen(FROZEN_MAX_BENCH_TASKS[0])).toBe(true);
            expect(FROZEN_MAX_BENCH_TASKS).toHaveLength(15);
            expect(getSuiteHash()).toBe(getSuiteHash(FROZEN_MAX_BENCH_TASKS));

            const niches = new Set(FROZEN_MAX_BENCH_TASKS.map(t => t.niche));
            expect(niches).toEqual(new Set(['bug_fixing', 'algorithms', 'surgical_safety', 'tool_protocol', 'debugging']));

            const bench = new MaxBench({
                queryFn: async (_model, _prompt, task) => REFERENCE_SOLUTIONS[task.id]
            });
            const run = await bench.run('ref-model');

            expect(run.totalTasks).toBe(15);
            expect(run.passedTasks).toBe(15);
            expect(run.overallScore).toBe(1.0);
            expect(run.nicheScores).toEqual({
                bug_fixing: 1,
                algorithms: 1,
                surgical_safety: 1,
                tool_protocol: 1,
                debugging: 1
            });
        }, 25000);

        test('fails leaked monologue tags, prototype pollution, and infinite loops without hanging', async () => {
            const leakTask = FROZEN_MAX_BENCH_TASKS.find(t => t.id === 'tp_single_line_tool');
            const leakRes = await evaluateBenchTask(
                leakTask,
                '<thinking>oops</thinking>\nTOOL:file{"action":"read","filePath":"package.json"}'
            );
            expect(leakRes.passed).toBe(false);
            expect(leakRes.reason).toBe('leaked_monologue_tags');

            const pollTask = FROZEN_MAX_BENCH_TASKS.find(t => t.id === 'bf_safe_deep_merge');
            const pollRes = await evaluateBenchTask(
                pollTask,
                'function safeDeepMerge(target, source) { for (const k of Object.keys(source)) { target[k] = Object.assign(target[k] || {}, source[k]); } return target; }'
            );
            expect(pollRes.passed).toBe(false);

            const infTask = FROZEN_MAX_BENCH_TASKS.find(t => t.id === 'alg_merge_intervals');
            const infRes = await evaluateBenchTask(
                infTask,
                'function mergeIntervals() { while (true) {} }'
            );
            expect(infRes.passed).toBe(false);
            expect(infRes.reason).toMatch(/timed out/i);
        }, 15000);
    });

    describe('ModelTrainer & ModelDistillationBridge Champion Gate', () => {
        test('ModelTrainer.evaluateAndPromoteGated rejects ties/regressions and promotes strict improvements', async () => {
            const fakeMax = {
                config: { codeModel: 'gemma3:4b' },
                brain: { _smart: { ollamaCodeModel: 'gemma3:4b' }, ollamaUrl: 'http://127.0.0.1:11435' }
            };
            const trainer = new ModelTrainer(fakeMax, { baseDir: tmpDir });
            const tasks = FROZEN_MAX_BENCH_TASKS.slice(0, 4);

            const modelAnswers = {
                baseline_v3: {
                    [tasks[0].id]: REFERENCE_SOLUTIONS[tasks[0].id],
                    [tasks[1].id]: REFERENCE_SOLUTIONS[tasks[1].id]
                },
                cand_tie: {
                    [tasks[0].id]: REFERENCE_SOLUTIONS[tasks[0].id],
                    [tasks[1].id]: REFERENCE_SOLUTIONS[tasks[1].id]
                },
                cand_regressed: {
                    [tasks[0].id]: REFERENCE_SOLUTIONS[tasks[0].id],
                    [tasks[2].id]: REFERENCE_SOLUTIONS[tasks[2].id],
                    [tasks[3].id]: REFERENCE_SOLUTIONS[tasks[3].id] // score 0.75 > 0.5, but drops task[1]
                },
                'max-coder:v4': {
                    [tasks[0].id]: REFERENCE_SOLUTIONS[tasks[0].id],
                    [tasks[1].id]: REFERENCE_SOLUTIONS[tasks[1].id],
                    [tasks[2].id]: REFERENCE_SOLUTIONS[tasks[2].id]
                }
            };
            const queryFn = async (model, _prompt, task) => modelAnswers[model]?.[task.id] || 'throw new Error("fail")';

            const tieRes = await trainer.evaluateAndPromoteGated('cand_tie', {
                baselineModel: 'baseline_v3',
                tier: 'code',
                tasks,
                queryFn
            });
            expect(tieRes.promoted).toBe(false);
            expect(tieRes.reason).toMatch(/insufficient_delta/);
            expect(fakeMax.brain._smart.ollamaCodeModel).toBe('gemma3:4b');

            const regRes = await trainer.evaluateAndPromoteGated('cand_regressed', {
                tier: 'code',
                tasks,
                queryFn
            });
            expect(regRes.promoted).toBe(false);
            expect(regRes.reason).toMatch(/regressions:1/);
            expect(fakeMax.brain._smart.ollamaCodeModel).toBe('gemma3:4b');

            const winRes = await trainer.evaluateAndPromoteGated('max-coder:v4', {
                tier: 'code',
                tasks,
                queryFn
            });
            expect(winRes.promoted).toBe(true);
            expect(winRes.comparison.delta).toBeCloseTo(0.25);
            expect(fakeMax.brain._smart.ollamaCodeModel).toBe('max-coder:v4');
            expect(trainer.archive.getChampion('code').label).toBe('max-coder:v4');
        }, 20000);

        test('ModelDistillationBridge honors targetModelName and requireBeatChampion MaxBench gate', async () => {
            const distDir = path.join(tmpDir, 'gguf');
            fs.mkdirSync(distDir, { recursive: true });
            fs.writeFileSync(path.join(distDir, 'Modelfile'), 'FROM ./m.gguf', 'utf8');
            fs.writeFileSync(path.join(distDir, 'm.gguf'), 'GGUF', 'utf8');

            const archive = new EvolutionArchive({ archivePath: path.join(tmpDir, 'b_arch.json') });
            const champ = archive.record({
                id: 'incumbent',
                domain: 'code',
                label: 'max-coder:v3',
                overallScore: 0.8,
                passedTaskIds: ['a', 'b'],
                totalTasks: 3
            });
            archive.setChampion('code', champ.id);

            const bridge = new ModelDistillationBridge({
                ggufDir: distDir,
                minPassThreshold: 0.70,
                archive,
                maxBench: { run: async () => ({ overallScore: 0.8, passedTaskIds: ['a', 'b'], totalTasks: 3, nicheScores: {}, avgLatencyMs: 500 }) },
                useMaxBench: true
            });
            bridge._createOllamaModel = async () => ({ stdout: 'ok', stderr: '' });

            // Tie (0.8 vs 0.8) must be blocked by requireBeatChampion
            const blocked = await bridge.evaluateAndPromote({
                candidateName: 'cand:tie',
                targetModelName: 'max-coder:v4',
                requireBeatChampion: true
            });
            expect(blocked.promoted).toBe(false);
            expect(blocked.targetModel).toBeNull();

            // Strict improvement (1.0 vs 0.8) promotes cleanly under targetModelName
            bridge.maxBench = {
                run: async () => ({ overallScore: 1.0, passedTaskIds: ['a', 'b', 'c'], totalTasks: 3, nicheScores: {}, avgLatencyMs: 450 })
            };
            const passed = await bridge.evaluateAndPromote({
                candidateName: 'cand:win',
                targetModelName: 'max-coder:v4',
                requireBeatChampion: true
            });
            expect(passed.promoted).toBe(true);
            expect(passed.targetModel).toBe('max-coder:v4');
            expect(archive.getChampion('code').label).toBe('cand:win');
        });
    });
});
