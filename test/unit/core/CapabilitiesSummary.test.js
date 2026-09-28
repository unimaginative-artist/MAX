import { capabilitiesSummary } from '../../../core/CapabilitiesSummary.js';

test('capabilities use live counts and configured models, not canned telemetry', () => {
    const output = capabilitiesSummary({
        tools: { list: () => [{ name: 'file' }] },
        brain: { getStatus: () => ({ code: { backend: 'mock', model: 'actual-model', ready: true } }) },
        memory: { getStats: () => ({ totalMemories: 7, vectorCount: 11 }) },
        kb: { getStatus: () => ({ sources: 3, chunks: 29 }) },
        soma: { getStatus: () => ({ available: true }) },
        economics: { getBudgetStatus: () => ({ cap: 0.5, used: 0.5, overBudget: true }) }
    });
    expect(output).toContain('11 vectors');
    expect(output).toContain('29 chunks');
    expect(output).toContain('mock/actual-model');
    expect(output).toContain('cloud budget exhausted');
    expect(output).not.toContain('43k');
    expect(output).not.toContain('QuadBrain active');
});

test('uninitialized or failing components report unknown instead of invented data', () => {
    expect(capabilitiesSummary({ memory: { getStats: () => { throw new Error('DB not ready'); } } })).toContain('unknown vectors');
});
