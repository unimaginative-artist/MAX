import { jest } from '@jest/globals';
import { SemanticExecutionRouter } from '../../../core/SemanticExecutionRouter.js';
import { dispatchSemanticRoute } from '../../../core/SemanticEngineDispatcher.js';

describe('SemanticEngineDispatcher — Deterministic local engine execution', () => {
    const router = new SemanticExecutionRouter();

    test('dispatches testing intent to deterministic LocalBenchmarkSuite with verified receipt', async () => {
        const plan = router.route('Run the local benchmark tests', { isOperator: true });
        const out = await dispatchSemanticRoute(plan, { max: {}, isOperator: true });
        expect(out.handled).toBe(true);
        expect(out.engine).toBe('TestRunnerEngine');
        expect(out.completion.completed).toBe(true);
        expect(out.reply).toContain('100/100');
    });

    test('dispatches policy_evaluation and reporting deterministically', async () => {
        const policyPlan = router.route('What permissions are allowed by autonomy policy?', { isOperator: false });
        const polOut = await dispatchSemanticRoute(policyPlan, { max: {}, isOperator: false });
        expect(polOut.handled).toBe(true);
        expect(polOut.engine).toBe('AutonomyPolicyEngine');
        expect(polOut.reply).toContain('standard_user');

        const reportPlan = router.route('Give me the morning briefing', { isOperator: true });
        const repOut = await dispatchSemanticRoute(reportPlan, {
            max: {
                notifier: { buildBriefing: () => 'Morning Briefing: All systems nominal.' },
                researchStore: { listRecentJobs: () => [] }
            },
            isOperator: true
        });
        expect(repOut.handled).toBe(true);
        expect(repOut.engine).toBe('BriefingReporter');
        expect(repOut.reply).toContain('All systems nominal');
    });

    test('dispatches retry_and_recovery for paused research job and SOMA recovery', async () => {
        const resumeSpy = jest.fn();
        const resumePlan = router.route('Resume job res_abc999', { isOperator: true });
        const resOut = await dispatchSemanticRoute(resumePlan, {
            max: {
                researchStore: { getJob: (id) => ({ id, status: 'paused', checkpoint: { phase: 'reading' } }) },
                _runDiscordResearchJob: resumeSpy
            },
            payload: { channelId: 'ch1' },
            isOperator: true
        });
        expect(resOut.handled).toBe(true);
        expect(resOut.engine).toBe('RecoveryEngine');
        expect(resOut.completion.completed).toBe(true);
        await new Promise(r => setImmediate(r));
        expect(resumeSpy).toHaveBeenCalledWith('res_abc999', { channelId: 'ch1' });

        const somaPlan = router.route('Restart SOMA', { isOperator: true });
        const somaOut = await dispatchSemanticRoute(somaPlan, {
            max: { soma: { checkHealth: jest.fn(async () => ({ available: true })) } },
            isOperator: true
        });
        expect(somaOut.handled).toBe(true);
        expect(somaOut.engine).toBe('RecoveryEngine');
        expect(somaOut.reply).toContain('online');
    });

    test('blocks forbidden financial/trade orders at GovernanceGate before any engine runs', async () => {
        const plan = router.route('Place a buy order for 50 shares of NVDA', { isOperator: true });
        const out = await dispatchSemanticRoute(plan, { max: {}, isOperator: true });
        expect(out.handled).toBe(true);
        expect(out.engine).toBe('GovernanceGate');
        expect(out.reply).toContain('forbidden_financial_or_trade_order');
    });
});
