import { ModelRouter } from '../../../core/ModelRouter.js';

describe('ModelRouter Unit Tests', () => {
    let router;
    let mockBrain;

    beforeEach(() => {
        mockBrain = {
            think: async (prompt, opts) => ({
                text: `Response to: ${prompt}`,
                metadata: { promptTokens: 100, completionTokens: 50 }
            })
        };
        router = new ModelRouter({ brain: mockBrain });
    });

    describe('Task-Aware Route Classification', () => {
        it('routes short casual greetings to local fast tier', () => {
            const dec = router.classifyRoute('hey max');
            expect(dec.route).toBe('fast');
            expect(dec.model).toBe('local-fast');
            expect(dec.budgetClass).toBe('free');
        });

        it('routes status queries to local fast tier', () => {
            const dec = router.classifyRoute('how are you doing?');
            expect(dec.route).toBe('fast');
            expect(dec.reason).toBe('status_query_grounded');
        });

        it('routes code modification to code tier', () => {
            const dec = router.classifyRoute('please write a new class for the api endpoint in server.js');
            expect(dec.route).toBe('code');
            expect(dec.model).toBe('deepseek-flash');
            expect(dec.budgetClass).toBe('normal');
        });

        it('routes security and vulnerability requests to smart tier', () => {
            const dec = router.classifyRoute('audit this endpoint for auth bypass and vulnerability injection');
            expect(dec.route).toBe('smart');
            expect(dec.reason).toBe('security_risk_analysis');
        });
    });

    describe('Telemetry & Real Cost Calculation', () => {
        it('calculates provider costs accurately based on token rates', () => {
            // 1,000,000 prompt tokens + 1,000,000 completion tokens of deepseek-flash:
            // $0.14 + $0.28 = $0.42
            const cost = router.calculateCost('deepseek-flash', 1_000_000, 1_000_000);
            expect(cost).toBe(0.42);

            // Local is strictly free ($0.00)
            const localCost = router.calculateCost('local-fast', 1_000_000, 1_000_000);
            expect(localCost).toBe(0.00);
        });

        it('records latency, tokens, and decisions during execution', async () => {
            const res = await router.routeAndExecute('Implement parser function in core/Parser.js');
            expect(res.decision.route).toBe('code');
            expect(res.latencyMs).toBeGreaterThanOrEqual(0);
            expect(res.promptTokens).toBe(100);
            expect(res.completionTokens).toBe(50);
            expect(router.metrics.decisions.length).toBe(1);
            expect(router.metrics.totalCalls).toBe(1);
        });
    });

    describe('Bounded Fallback Handling', () => {
        it('executes bounded fallback when primary route fails', async () => {
            let attempt = 0;
            mockBrain.think = async (prompt, opts) => {
                attempt++;
                if (attempt === 1) throw new Error('Local Ollama VRAM out of memory');
                return { text: 'Fallback response from cloud', metadata: {} };
            };

            const res = await router.routeAndExecute('status of cluster');
            expect(res.fallback).toBe(true);
            expect(res.decision.fallbackTriggered).toBe(true);
            expect(router.metrics.fallbacksTriggered).toBe(1);
            expect(res.text).toBe('Fallback response from cloud');
        });
    });
});
