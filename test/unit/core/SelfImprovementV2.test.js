import { jest } from '@jest/globals';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { SelfCodeInspector } from '../../../core/SelfCodeInspector.js';
import { SelfImprovementEngine } from '../../../core/SelfImprovementEngine.js';
import { BacktestEngine } from '../../../core/quant/BacktestEngine.js';
import { compileAndSaveTrajectories } from '../../../tools/compile_trajectory_dataset.mjs';

describe('SelfImprovementV2 & 5-Pillar Upgrades (Level 87.0)', () => {
    let tmpDir;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-rsi-v2-'));
    });

    afterEach(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('SelfCodeInspector binds both direct goalEngine and MAX-style container, and routes inspectAndPropose', async () => {
        const addedGoals = [];
        const goalEngine = { addGoal: (g) => { addedGoals.push(g); return 'g_1'; } };
        const onCuriosityInsight = jest.fn(async () => ({ id: 'prop1', status: 'pending' }));
        const selfImp = {
            _fileCooldowns: new Map(),
            onCuriosityInsight
        };

        const direct = new SelfCodeInspector(goalEngine, selfImp);
        expect(direct.goals).toBe(goalEngine);

        const wrapped = new SelfCodeInspector({ goals: goalEngine, selfImprovement: selfImp });
        expect(wrapped.goals).toBe(goalEngine);
        expect(wrapped.selfImprovement).toBe(selfImp);

        direct._findings = [
            { file: 'core/Sample.js', line: 42, label: 'FIXME', text: '// FIXME: handle edge case', priority: 0.85 }
        ];
        // Stub inspect() to keep test fast and deterministic
        direct.inspect = jest.fn(async () => direct._findings);

        const proposed = await direct.inspectAndPropose({ maxProposals: 1 });
        expect(proposed).toHaveLength(1);
        expect(onCuriosityInsight).toHaveBeenCalledWith(
            'core/Sample.js',
            expect.stringContaining('Resolve FIXME at core/Sample.js:42'),
            { startLine: 27, endLine: 67 }
        );
    });

    test('SelfImprovementEngine._recordRsiDpoSample persists DPO pairs and compileAndSaveTrajectories merges them', () => {
        const origCwd = process.cwd();
        process.chdir(tmpDir);
        try {
            const engine = new SelfImprovementEngine({});
            const ok = engine._recordRsiDpoSample({
                file: 'core/Demo.js',
                instruction: 'Fix null check',
                chosenCode: 'if (!x) return null;',
                rejectedCode: 'return x.foo;',
                outcome: 'approved',
                testReceipt: 'PASS (Demo.test.js)'
            });
            expect(ok).toBe(true);

            const dpoFile = path.join(tmpDir, '.max', 'dataset', 'rsi_dpo_pairs.json');
            expect(fs.existsSync(dpoFile)).toBe(true);

            const datasetDir = path.join(tmpDir, '.max', 'dataset');
            const summary = compileAndSaveTrajectories(path.join(tmpDir, 'nonexistent.db'), datasetDir);
            expect(summary.dpoCount).toBe(1);
            expect(summary.alpacaCount).toBe(1);
        } finally {
            process.chdir(origCwd);
        }
    });

    test('SelfImprovementEngine.runAutonomousCycle delegates to selfInspector.inspectAndPropose', async () => {
        const inspectAndPropose = jest.fn(async () => [{ finding: { file: 'core/X.js' }, proposal: { id: 'p1' } }]);
        const engine = new SelfImprovementEngine({
            _chatBusy: false,
            agentLoop: { _running: false },
            selfInspector: {
                _findings: [{ file: 'core/X.js', line: 10, label: 'TODO', priority: 0.65 }],
                inspectAndPropose
            }
        });

        const res = await engine.runAutonomousCycle();
        expect(res.ran).toBe(true);
        expect(res.findingsCount).toBe(1);
        expect(res.proposalsCreated).toBe(1);
        expect(inspectAndPropose).toHaveBeenCalledWith({ maxProposals: 1 });
    });

    test('BacktestEngine supports bidirectional rsi_divergence and compareAllStrategies ranking', () => {
        const candles = Array.from({ length: 120 }, (_, i) => {
            const base = 100 + Math.sin(i / 6) * 8 + (i % 5 === 0 ? -1.5 : 0.4);
            return {
                timestamp: 1700000000000 + i * 3600000,
                open: base - 0.6,
                high: base + 1.8,
                low: base - 1.8,
                close: base,
                volume: 1200 + (i % 9) * 80
            };
        });

        const engine = new BacktestEngine({ initialCapital: 10000 });
        const divResult = engine.run('rsi_divergence', candles, { allowShorts: true });
        expect(divResult.strategy).toBe('rsi_divergence');
        expect(typeof divResult.netReturnPct).toBe('number');

        const comparison = engine.compareAllStrategies(candles);
        expect(comparison.bestStrategy).toBeDefined();
        expect(comparison.ranked).toHaveLength(3);
        expect(comparison.ranked[0].netReturnPct).toBeGreaterThanOrEqual(comparison.ranked[1].netReturnPct);
    });
});
