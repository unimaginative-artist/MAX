import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { jest } from '@jest/globals';
import { SemanticExecutionRouter } from '../../../core/SemanticExecutionRouter.js';
import { AdaptiveReasoningController, classifyFailureReason } from '../../../core/AdaptiveReasoningController.js';

describe('AdaptiveReasoningController — Tiering, Escalation, Early Exit & SQLite Calibration', () => {
    let tmpDir;
    let dbPath;
    let controller;
    const router = new SemanticExecutionRouter();

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-adaptive-'));
        dbPath = path.join(tmpDir, 'adaptive-reasoning.db');
        controller = new AdaptiveReasoningController({ dbPath });
    });

    afterEach(() => {
        controller?.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('selects Tier 0 reflex for deterministic intents and higher tiers for complex code edits', () => {
        const diffPlan = router.route('what changed in core/MAX.js', { isOperator: true });
        const diffSel = controller.selectPlan(diffPlan);
        expect(diffSel.tier).toBe(0);
        expect(diffSel.think).toBe(false);

        const chatPlan = router.route('hey how is it going', { isOperator: true });
        const chatSel = controller.selectPlan(chatPlan);
        expect(chatSel.tier).toBe(1);
        expect(chatSel.think).toBe(false);

        const modPlan = router.route('Fix the bug in core/MAX.js and core/AgentLoop.js', { isOperator: true });
        const modSel = controller.selectPlan(modPlan);
        expect(modSel.tier).toBeGreaterThanOrEqual(2);
        expect(modSel.think).toBe(true);
    });

    test('early exits immediately on Tier 1 when verification succeeds on first attempt', async () => {
        const plan = router.route('hey what are we working on', { isOperator: true });
        const runner = jest.fn(async () => ({ reply: 'Ready to test the new research agent.' }));

        const out = await controller.executeAdaptive(plan, runner);
        expect(out.completed).toBe(true);
        expect(out.initialTier).toBe(1);
        expect(out.finalTier).toBe(1);
        expect(out.escalations).toBe(0);
        expect(runner).toHaveBeenCalledTimes(1);
    });

    test('escalates tier and switches tactic on mid-run failure, then succeeds', async () => {
        const plan = router.route('Inspect core/AgentLoop.js', { isOperator: true });
        const seen = [];
        const runner = jest.fn(async (ctx) => {
            seen.push({ tier: ctx.tier, tactic: ctx.tactic, think: ctx.think });
            if (ctx.attempt === 1) {
                return { error: 'ENOENT: missing context for file lookup', receipts: [], verified: false };
            }
            return {
                artifact: 'Found AgentLoop.runCycle at line 120',
                receipts: [{ action: 'file:read', outcome: 'ok' }],
                verified: true,
                evidenceInspected: true
            };
        });

        const out = await controller.executeAdaptive(plan, runner);
        expect(out.completed).toBe(true);
        expect(out.escalations).toBe(1);
        expect(out.finalTier).toBe(out.initialTier + 1);
        expect(seen[1].tactic).toBe('inspect_context_first');
        expect(seen[1].think).toBe(true);
    });

    test('stops honestly when escalation budget is exhausted instead of looping forever', async () => {
        const plan = router.route('Fix the bug in core/Foo.js', { isOperator: true });
        const runner = jest.fn(async () => ({
            error: 'Jest assertion expect(a).toBe(b) failed',
            receipts: [{ action: 'test', outcome: 'failed' }],
            verified: false
        }));

        const out = await controller.executeAdaptive(plan, runner, { maxEscalations: 1 });
        expect(out.completed).toBe(false);
        expect(out.status).toBe('failed');
        expect(out.stopReason).toBe('escalation_budget_exhausted');
        expect(runner).toHaveBeenCalledTimes(2);
    });

    test('empirically promotes starting tier from SQLite history after repeated failures', () => {
        const plan = router.route('Inspect core/AgentLoop.js', { isOperator: true });
        const before = controller.selectPlan(plan);
        expect(before.tier).toBe(1);
        expect(before.calibratedFromHistory).toBe(false);

        // Record 3 consecutive Tier 1 failures for code_investigation
        for (let i = 0; i < 3; i++) {
            controller.recordOutcome({
                intent: 'code_investigation',
                complexity: 0.35,
                initialTier: 1,
                finalTier: 2,
                escalations: 1,
                failureClass: 'missing_context',
                passed: false,
                latencyMs: 1200
            });
        }

        // Reopen DB to verify durable persistence across restarts
        controller.close();
        controller = new AdaptiveReasoningController({ dbPath });

        const after = controller.selectPlan(plan);
        expect(after.tier).toBe(2);
        expect(after.calibratedFromHistory).toBe(true);
        expect(after.think).toBe(true);
        expect(classifyFailureReason('Citation verification failed')).toBe('verification_failed');
    });
});
