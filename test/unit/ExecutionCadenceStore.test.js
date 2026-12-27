import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    ExecutionCadenceStore,
    CADENCE_PHASES,
    isResumeRequest
} from '../../core/ExecutionCadenceStore.js';

describe('ExecutionCadenceStore — Phase 2 durable 12-state cadence & resume', () => {
    let tmpDir;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-cadence-'));
    });

    afterEach(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('exposes all 12 canonical cadence phases', () => {
        expect(CADENCE_PHASES).toEqual([
            'received', 'acknowledged', 'planning', 'working',
            'progress_update', 'replanning', 'blocked', 'awaiting_user',
            'verifying', 'completed', 'failed', 'resumable'
        ]);
    });

    test('persists all 10 required fields + channelId atomically to disk and survives restart', () => {
        const store = new ExecutionCadenceStore({ dir: tmpDir });
        const created = store.create({
            taskId: 'task_abc123',
            channelId: 'chan_999',
            originalTask: 'Fix clamp in core/sampleMath.js',
            currentPlan: ['Read core/sampleMath.js', 'Patch clamp', 'Run node --test'],
            nextAction: 'Read core/sampleMath.js',
            nextCheckInCondition: 'after patch and test verification'
        });

        expect(fs.existsSync(path.join(tmpDir, 'task_abc123.json'))).toBe(true);
        for (const field of [
            'taskId', 'phase', 'lastCompletedAction', 'nextAction',
            'progressTimestamp', 'currentPlan', 'blockers', 'artifacts',
            'verificationStatus', 'nextCheckInCondition', 'channelId'
        ]) {
            expect(created).toHaveProperty(field);
        }

        store.transition('task_abc123', 'acknowledged');
        store.transition('task_abc123', 'working', {
            lastCompletedAction: 'Read core/sampleMath.js',
            nextAction: 'Patch core/sampleMath.js',
            artifacts: ['core/sampleMath.js']
        });
        store.transition('task_abc123', 'resumable', {
            blockers: ['Turn timed out before running tests'],
            nextAction: 'Run node --test test/unit/sampleMath.test.js'
        });

        // Simulate process restart with a fresh store instance
        const reloaded = new ExecutionCadenceStore({ dir: tmpDir });
        const latest = reloaded.findLatestResumable({ channelId: 'chan_999' });
        expect(latest).not.toBeNull();
        expect(latest.taskId).toBe('task_abc123');
        expect(latest.phase).toBe('resumable');
        expect(latest.artifacts).toContain('core/sampleMath.js');
        expect(latest.nextAction).toBe('Run node --test test/unit/sampleMath.test.js');

        const resumePrompt = reloaded.buildResumePrompt(latest);
        expect(resumePrompt).toContain('RESUME TASK (task_abc123)');
        expect(resumePrompt).toContain('Run node --test test/unit/sampleMath.test.js');
    });

    test('rejects invalid cadence phases', () => {
        const store = new ExecutionCadenceStore({ dir: tmpDir });
        store.create({ taskId: 't1', originalTask: 'x' });
        expect(() => store.transition('t1', 'not_a_real_phase')).toThrow(/Invalid cadence phase/);
    });

    test('isResumeRequest matches resume/keep going and ignores normal tasks', () => {
        expect(isResumeRequest('resume')).toBe(true);
        expect(isResumeRequest('keep going!')).toBe(true);
        expect(isResumeRequest('please continue that')).toBe(true);
        expect(isResumeRequest('fix core/MAX.js')).toBe(false);
    });

    test('formatMilestoneUpdate filters out empty/filler updates and formats meaningful milestones', () => {
        const store = new ExecutionCadenceStore({ dir: tmpDir });
        expect(store.formatMilestoneUpdate({ kind: 'filler', detail: 'Still working on it' })).toBeNull();
        expect(store.formatMilestoneUpdate({ kind: 'discovery', detail: '' })).toBeNull();

        const msg = store.formatMilestoneUpdate({
            kind: 'failure_replan',
            detail: 'Jest failed at core/calc.js:12 (AssertionError)',
            nextAction: 'Patch calc.js and re-run Jest'
        });
        expect(msg).toContain('🔄');
        expect(msg).toContain('core/calc.js:12');
        expect(msg).toContain('Next: Patch calc.js');
    });

    test('formatAcknowledgment and formatFinalReport include all required sections', () => {
        const store = new ExecutionCadenceStore({ dir: tmpDir });
        const rec = store.create({
            taskId: 'task_fin',
            channelId: 'c1',
            originalTask: 'Add summarizeTruncationStats to core/ToolTurnFormatter.js',
            nextAction: 'reading core/ToolTurnFormatter.js',
            nextCheckInCondition: 'on edit or test failure'
        });
        const ack = store.formatAcknowledgment(rec);
        expect(ack).toContain('task_fin');
        expect(ack).toContain('reading core/ToolTurnFormatter.js');

        const done = store.transition('task_fin', 'completed', {
            lastCompletedAction: 'Patched core/ToolTurnFormatter.js and passed Jest',
            artifacts: ['core/ToolTurnFormatter.js', 'test/unit/ToolTurnFormatter.test.js'],
            commandsRun: ['node --check core/ToolTurnFormatter.js', 'jest test/unit/ToolTurnFormatter.test.js'],
            verificationStatus: 'passed'
        });
        const report = store.formatFinalReport(done, {
            workPerformed: 'Added and tested summarizeTruncationStats',
            remainingLimitations: 'None.',
            recommendedNextSteps: 'Ready for SOMA handoff.'
        });
        expect(report).toContain('**Work Performed:**');
        expect(report).toContain('**Artifacts Changed:**');
        expect(report).toContain('**Commands/Tests Run:**');
        expect(report).toContain('**Remaining Limitations:**');
        expect(report).toContain('**Recommended Next Steps:**');
    });
});
