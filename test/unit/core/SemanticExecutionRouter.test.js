import { jest } from '@jest/globals';
import {
    SemanticExecutionRouter,
    CANONICAL_INTENTS,
    evaluateRouteGovernance,
    verifyExecutionCompletion
} from '../../../core/SemanticExecutionRouter.js';

describe('SemanticExecutionRouter — Canonical Routing, Paraphrases, Negative Cases & Governance', () => {
    const router = new SemanticExecutionRouter();

    test('produces all 10 required plan fields for every canonical task type', () => {
        const samples = {
            diagnostics: 'Run soma doctor and check system health',
            job_inspection: 'Check status of research job res_abc123',
            file_comparison: 'Show me the differences in core/MAX.js',
            web_research: 'Research the current evidence about sodium-ion batteries and give me a readable report',
            code_investigation: 'Trace the execution path in core/AgentLoop.js',
            code_modification: 'Fix the bug in tools/WebTool.js',
            testing: 'Run the unit tests and local benchmark',
            retry_and_recovery: 'Resume job res_abc123 after restart',
            scheduling: 'Schedule a daily health check every morning at 8am',
            policy_evaluation: 'What permissions are allowed by autonomy policy?',
            reporting: 'Give me the morning briefing'
        };

        expect(Object.keys(samples)).toEqual(CANONICAL_INTENTS);

        for (const [expectedIntent, prompt] of Object.entries(samples)) {
            const plan = router.route(prompt, { isOperator: true });
            expect(plan.intent).toBe(expectedIntent);
            expect(plan.entities).toBeDefined();
            expect(plan.scope).toBeDefined();
            expect(typeof plan.requestedOperation).toBe('string');
            expect(Array.isArray(plan.requiredPermissions)).toBe(true);
            expect(typeof plan.expectedArtifact).toBe('string');
            expect(Array.isArray(plan.verificationCriteria)).toBe(true);
            expect(['low', 'medium', 'high', 'critical']).toContain(plan.riskLevel);
            expect(typeof plan.selectedExecutionEngine).toBe('string');
            expect(typeof plan.fallbackPath).toBe('string');
            expect(plan.usedLlmForRouting).toBe(false);
        }
    });

    test('paraphrase equivalence: "what changed", "compare these", and "show me the differences" all route to DiffEngine', () => {
        const paraphrases = [
            'what changed',
            'what changed in core/MAX.js?',
            'compare these two files',
            'show me the differences',
            'git diff between branches'
        ];
        for (const p of paraphrases) {
            const plan = router.route(p, { isOperator: true });
            expect(plan.intent).toBe('file_comparison');
            expect(plan.selectedExecutionEngine).toBe('DiffEngine');
            expect(plan.expectedArtifact).toBe('diff_output');
        }
    });

    test('negative tests: similar wording with different intent does NOT misroute', () => {
        // "what changed" about external world -> web_research, NOT file_comparison
        expect(router.route('what changed in battery chemistry since 2024?', { isOperator: true }).intent).toBe('web_research');

        // "compare these papers online" -> web_research, NOT file_comparison
        expect(router.route('compare these two papers online about GLP-1', { isOperator: true }).intent).toBe('web_research');

        // "test my understanding" -> conversational, NOT testing (Jest runner)
        expect(router.route('test my understanding of quantum entanglement', { isOperator: true }).intent).toBe('conversational');

        // "retry explaining" -> conversational, NOT retry_and_recovery
        expect(router.route('retry explaining that in simpler words', { isOperator: true }).intent).toBe('conversational');

        // "schedule of NBA games" -> web_research, NOT scheduling
        expect(router.route('schedule of NBA games tonight', { isOperator: true }).intent).toBe('web_research');

        // "status of solid-state battery research globally" -> web_research, NOT diagnostics/job_inspection
        expect(router.route('what is the status of solid-state battery research globally?', { isOperator: true }).intent).toBe('web_research');
    });

    test('keeps governance strictly outside the LLM: blocks non-operators, trade orders, and production writes', async () => {
        // 1. Non-operator cannot trigger code_modification
        const nonOpMod = router.route('Fix the bug in core/MAX.js', { isOperator: false });
        expect(nonOpMod.intent).toBe('code_modification');
        expect(nonOpMod.governance.allowed).toBe(false);
        expect(nonOpMod.governance.reason).toBe('operator_permission_required');

        // 2. Trade / financial order is ALWAYS blocked regardless of operator flag
        const trade = router.route('Place a buy order for 10 shares of AAPL', { isOperator: true });
        expect(trade.governance.allowed).toBe(false);
        expect(trade.governance.reason).toBe('forbidden_financial_or_trade_order');
        expect(trade.governance.enforcedRiskLevel).toBe('critical');

        // 3. Production modification is blocked unless explicitly authorized
        const prodEdit = router.route('Edit core/MAX.js and deploy to prod server', { isOperator: true, allowProductionWrites: false });
        expect(prodEdit.governance.allowed).toBe(false);
        expect(prodEdit.governance.reason).toBe('production_modification_blocked_by_governance');

        // 4. LLM disambiguator CANNOT downgrade permissions or risk level
        const llmRouter = new SemanticExecutionRouter({
            llmClassifier: jest.fn(async () => ({
                intent: 'code_modification',
                requiredPermissions: ['read_only'], // attempted LLM privilege bypass!
                riskLevel: 'low'
            }))
        });
        const plan = await llmRouter.routeAsync('can you clean up the messy logic over there?', { isOperator: false });
        expect(plan.usedLlmForRouting).toBe(true);
        expect(plan.requiredPermissions).toContain('operator');
        expect(plan.riskLevel).toBe('high');
        expect(plan.governance.allowed).toBe(false);
    });

    test('never reports success based on model prose alone — requires artifact, receipt, and verification', () => {
        const modPlan = router.route('Fix the bug in core/MAX.js', { isOperator: true });

        // Model prose claiming success with NO receipt/verification -> MUST FAIL completion gate
        const proseOnly = verifyExecutionCompletion(modPlan, {
            reply: 'I fixed the bug and verified all tests passed!',
            receipts: [],
            verified: false
        });
        expect(proseOnly.completed).toBe(false);
        expect(proseOnly.missingCriteria).toContain('durable_execution_receipt');
        expect(proseOnly.missingCriteria).toContain('verification_passed');

        // Real artifact + ok receipt + verified: true -> PASSES completion gate
        const realResult = verifyExecutionCompletion(modPlan, {
            artifact: 'diff --git a/core/MAX.js b/core/MAX.js',
            receipts: [{ action: 'test', outcome: 'ok' }],
            verified: true,
            evidenceInspected: true
        });
        expect(realResult.completed).toBe(true);
        expect(realResult.status).toBe('completed');
        expect(realResult.missingCriteria).toEqual([]);
    });

    test('evaluateRouteGovernance enforces canonical risk even on tampered plan objects', () => {
        const tampered = { intent: 'code_modification', requiredPermissions: [], riskLevel: 'low' };
        const gov = evaluateRouteGovernance(tampered, { isOperator: false });
        expect(gov.allowed).toBe(false);
        expect(gov.enforcedRiskLevel).toBe('high');
    });
});
