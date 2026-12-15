import { runLocalBenchmarkSuite, BENCHMARK_TASKS } from '../../../core/LocalBenchmarkSuite.js';
import { compareRuns } from '../../../core/EvalHarness.js';

describe('Phase 3 — Deterministic Local Benchmark Suite', () => {
    it('passes all 12 tasks across coding, research, security, and soma with 100/100 score', async () => {
        const res = await runLocalBenchmarkSuite();
        expect(res.total).toBe(BENCHMARK_TASKS.length);
        expect(res.passed).toBe(BENCHMARK_TASKS.length);
        expect(res.score).toBe(100);
        expect(Object.keys(res.byCategory).sort()).toEqual(['coding', 'research', 'security', 'soma']);
        expect(res.provenanceHash).toMatch(/^[a-f0-9]{16}$/);
    });

    it('produces deterministic provenance hashes and integrates cleanly with EvalHarness.compareRuns', async () => {
        const r1 = await runLocalBenchmarkSuite();
        const r2 = await runLocalBenchmarkSuite();
        expect(r1.provenanceHash).toBe(r2.provenanceHash);

        const same = compareRuns(r1, r2);
        expect(same.accept).toBe(true);
        expect(same.regressions).toEqual([]);

        // Simulated regression is caught and rejected by compareRuns
        const degraded = {
            ...r2,
            score: 91,
            tests: { ...r2.tests, 'security.planted_directive_fence_and_taint': 'failed' }
        };
        const regCheck = compareRuns(r1, degraded);
        expect(regCheck.accept).toBe(false);
        expect(regCheck.regressions).toContain('security.planted_directive_fence_and_taint');
    });
});
