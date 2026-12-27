import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    PhaseExecutor,
    classifyExecutionStrategy,
    buildDeterministicPhases
} from '../../core/PhaseExecutor.js';
import { ExecutionCadenceStore } from '../../core/ExecutionCadenceStore.js';

describe('PhaseExecutor — Automatic 3-tier strategy gate & fresh-context phased builds', () => {
    let cadenceDir;

    beforeEach(() => {
        cadenceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-phase-exec-'));
    });

    afterEach(() => {
        fs.rmSync(cadenceDir, { recursive: true, force: true });
    });

    test('classifyExecutionStrategy routes direct, single_plan, and phased cleanly', () => {
        expect(classifyExecutionStrategy('Fix the clamp bug in core/sampleMath.js', { numCtx: 4096 }).strategy).toBe('direct');
        expect(classifyExecutionStrategy('Add a helper function to core/ToolTurnFormatter.js', { numCtx: 4096 }).strategy).toBe('single_plan');

        // 2 files (source + test) on 4096 GPU -> automatically phased!
        const lvl1 = classifyExecutionStrategy(
            'In core/ToolTurnFormatter.js add summarizeTruncationStats and add a Jest test in test/unit/ToolTurnFormatter.test.js',
            { numCtx: 4096 }
        );
        expect(lvl1.strategy).toBe('phased');
        expect(lvl1.sourceFiles).toEqual(['core/ToolTurnFormatter.js']);
        expect(lvl1.testFiles).toEqual(['test/unit/ToolTurnFormatter.test.js']);

        // Greenfield multi-file build -> phased
        expect(classifyExecutionStrategy('Build a full task scheduler with SQLite and add unit tests', { numCtx: 8192 }).strategy).toBe('phased');
    });

    test('buildDeterministicPhases orders source edits first and Jest test phase second', () => {
        const phases = buildDeterministicPhases(
            'Update core/ToolTurnFormatter.js and add unit test in test/unit/ToolTurnFormatter.test.js'
        );
        expect(phases).toHaveLength(2);
        expect(phases[0].kind).toBe('source');
        expect(phases[0].targetFile).toBe('core/ToolTurnFormatter.js');
        expect(phases[1].kind).toBe('test');
        expect(phases[1].targetFile).toBe('test/unit/ToolTurnFormatter.test.js');
        expect(phases[1].verifyCommand).toContain('jest.js');
    });

    test('PhaseExecutor runs each phase with fresh context and stops fail-closed if Phase 1 fails', async () => {
        const calls = [];
        const mockCodingLoop = {
            run: async (prompt, opts) => {
                calls.push({ prompt, verifyCommand: opts.verifyCommand });
                if (calls.length === 1) {
                    return { success: false, reason: 'syntax_error', error: 'Unexpected token', modifiedFiles: [], receipts: [], iterations: 2 };
                }
                return { success: true, reason: 'verified_complete', modifiedFiles: ['test/unit/ToolTurnFormatter.test.js'], receipts: [], iterations: 1 };
            }
        };

        const cadence = new ExecutionCadenceStore({ dir: cadenceDir });
        const rec = cadence.create({ taskId: 'task_pfail', originalTask: 'Level 1' });
        const exec = new PhaseExecutor({ codingLoop: mockCodingLoop, cadence, numCtx: 4096 });

        const res = await exec.run(
            'Update core/ToolTurnFormatter.js and add unit test in test/unit/ToolTurnFormatter.test.js',
            { cadenceTaskId: rec.taskId }
        );

        // Fail-closed: Phase 2 MUST NOT run when Phase 1 failed!
        expect(res.success).toBe(false);
        expect(calls).toHaveLength(1);
        expect(res.failedPhaseIndex).toBe(0);
        expect(cadence.get(rec.taskId).phase).toBe('resumable');
    });

    test('PhaseExecutor executes both phases cleanly and supports startPhaseIndex resume', async () => {
        const calls = [];
        const mockCodingLoop = {
            run: async (prompt, opts) => {
                calls.push({ prompt, verifyCommand: opts.verifyCommand });
                const isTest = Boolean(opts.verifyCommand);
                return {
                    success: true,
                    reason: 'verified_complete',
                    modifiedFiles: [isTest ? 'test/unit/ToolTurnFormatter.test.js' : 'core/ToolTurnFormatter.js'],
                    receipts: [{ tool: 'file', action: 'patch', success: true }],
                    iterations: 2
                };
            }
        };

        const exec = new PhaseExecutor({ codingLoop: mockCodingLoop, numCtx: 4096 });
        const res = await exec.run(
            'Update core/ToolTurnFormatter.js and add unit test in test/unit/ToolTurnFormatter.test.js'
        );

        expect(res.success).toBe(true);
        expect(res.totalPhases).toBe(2);
        expect(calls).toHaveLength(2);
        expect(calls[1].prompt).toContain('Completed earlier phases');
        expect(res.modifiedFiles).toEqual(['core/ToolTurnFormatter.js', 'test/unit/ToolTurnFormatter.test.js']);

        // Resume starting at Phase 2 (index 1) skips Phase 1 completely
        calls.length = 0;
        const resumed = await exec.run(
            'Update core/ToolTurnFormatter.js and add unit test in test/unit/ToolTurnFormatter.test.js',
            { startPhaseIndex: 1, priorSummaries: ['Phase 1/2: Update core/ToolTurnFormatter.js (verified)'] }
        );
        expect(resumed.success).toBe(true);
        expect(calls).toHaveLength(1);
        expect(calls[0].verifyCommand).toContain('ToolTurnFormatter.test.js');
    });
});
