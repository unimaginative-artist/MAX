import { jest, describe, test, expect, beforeEach } from '@jest/globals';
import { SweBenchRunner } from '../../../core/SweBenchRunner.js';
import path from 'path';
import fs from 'fs/promises';
import { existsSync } from 'fs';

describe('SweBenchRunner — Pillar 2: Autonomous SWE-Bench Battery (Devin Parity)', () => {
    let runner;

    beforeEach(() => {
        runner = new SweBenchRunner();
    });

    test('initializes with default sandboxManager and receiptsDir', () => {
        expect(runner.sandboxManager).toBeDefined();
        expect(existsSync(runner.receiptsDir)).toBe(true);
    });

    test('rejects bug task if reproduction test does not fail on unpatched code', async () => {
        const targetFile = 'core/IdentityCore.js';
        const reproductionTest = {
            path: 'test/repro_dummy.js',
            content: 'console.log("always passing"); process.exit(0);'
        };

        await expect(runner.runTask({
            id: 'task_false_positive',
            task: 'Fake bug',
            targetFile,
            patchedContent: '// patched',
            reproductionTest,
            requireInitialFailure: true
        })).rejects.toThrow(/Reproduction test did not fail on unpatched code/);
    }, 30000);

    test('executes full 5-stage bug reproduction and surgical repair cycle', async () => {
        const targetFile = 'core/IdentityCore.js';
        const original = await fs.readFile(path.resolve(targetFile), 'utf8');

        // Synthetic bug scenario:
        // Reproduction test verifies that IdentityCore has `isSovereignMarker()`.
        // On unpatched code, calling it throws TypeError or AssertionError.
        const reproductionTest = {
            path: 'test/repro_identity_marker.js',
            content: `
                import { IdentityCore } from '../core/IdentityCore.js';
                import assert from 'assert';
                const core = new IdentityCore();
                assert.ok(typeof core.isSovereignMarker === 'function', 'Method missing');
                assert.strictEqual(core.isSovereignMarker(), true);
                console.log('REPRO_PASS');
            `
        };

        // The patched code adds `isSovereignMarker() { return true; }` into IdentityCore
        const patchedContent = original.replace(
            "class IdentityCore {",
            "class IdentityCore {\n    isSovereignMarker() { return true; }\n"
        );

        const receipt = await runner.runTask({
            id: 'swe_bench_001',
            task: 'Implement isSovereignMarker in IdentityCore',
            targetFile,
            patchedContent,
            reproductionTest,
            requireInitialFailure: true
        });

        expect(receipt).toBeDefined();
        expect(receipt.taskId).toBe('swe_bench_001');
        expect(receipt.resolved).toBe(true);
        expect(receipt.stats.hunks).toBeGreaterThanOrEqual(1);
        expect(receipt.diff).toContain('+    isSovereignMarker() { return true; }');
        expect(receipt.durationMs).toBeGreaterThan(0);

        // Verify receipt file persisted to disk
        const receiptPath = path.join(runner.receiptsDir, 'swe_bench_001-receipt.json');
        expect(existsSync(receiptPath)).toBe(true);

        // Verify production code was NOT modified (sandbox isolation)
        const currentProd = await fs.readFile(path.resolve(targetFile), 'utf8');
        expect(currentProd).toBe(original);
    }, 45000);

    test('evaluateBenchmarkBattery aggregates results and computes pass rate', async () => {
        const targetFile = 'core/IdentityCore.js';
        const original = await fs.readFile(path.resolve(targetFile), 'utf8');

        const tasks = [
            {
                id: 'battery_task_1',
                task: 'Battery test task 1',
                targetFile,
                patchedContent: original.replace(
                    "class IdentityCore {",
                    "class IdentityCore {\n    isBatteryMarker() { return true; }\n"
                ),
                reproductionTest: {
                    path: 'test/repro_b1.js',
                    content: `
                        import { IdentityCore } from '../core/IdentityCore.js';
                        import assert from 'assert';
                        const core = new IdentityCore();
                        assert.ok(typeof core.isBatteryMarker === 'function', 'Method missing');
                        assert.strictEqual(core.isBatteryMarker(), true);
                    `
                },
                requireInitialFailure: true
            }
        ];

        const scorecard = await runner.evaluateBenchmarkBattery(tasks);
        expect(scorecard.total).toBe(1);
        expect(scorecard.resolved).toBe(1);
        expect(scorecard.failed).toBe(0);
        expect(scorecard.passRate).toBe('100.0%');
        expect(scorecard.results[0].success).toBe(true);
    }, 60000);
});
