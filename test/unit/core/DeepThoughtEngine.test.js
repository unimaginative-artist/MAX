import { DeepThoughtEngine } from '../../../core/DeepThoughtEngine.js';

describe('DeepThoughtEngine (System 2 Inference-Time Scaling)', () => {
    test('falls back safely if brain is unready', async () => {
        const engine = new DeepThoughtEngine({ brain: null });
        const res = await engine.solve('Optimize database query');
        expect(res.mode).toBe('fallback_direct');
        expect(res.solution).toBe('Optimize database query');
    });

    test('generates K candidate rollouts and evaluates via critic', async () => {
        let thinkCall = 0;
        const fakeBrain = {
            _ready: true,
            think: async (prompt, opts) => {
                thinkCall++;
                if (prompt.includes('Branch 1')) {
                    return { text: 'Direct strategy: add index on user_id' };
                }
                if (prompt.includes('Branch 2')) {
                    return { text: 'Architectural strategy: partitioned table with caching' };
                }
                if (prompt.includes('Invariant Critic evaluating candidate')) {
                    if (prompt.includes('Direct strategy')) {
                        return { text: JSON.stringify({ score: 0.85, critique: 'Fast, minimal risk', risks: [] }) };
                    }
                    return { text: JSON.stringify({ score: 0.65, critique: 'High complexity', risks: ['cache invalidation'] }) };
                }
                return { text: 'Synthesized plan' };
            }
        };

        const engine = new DeepThoughtEngine({ brain: fakeBrain });
        const events = [];
        engine.on('start', e => events.push(e));
        engine.on('complete', e => events.push(e));

        const result = await engine.solve('Optimize database query', { branches: 2 });

        expect(result.mode).toBe('inference_scaled_system2');
        expect(result.branchesExplored).toBe(2);
        expect(result.confidence).toBe(0.85);
        expect(result.solution).toContain('Direct strategy');
        expect(result.tree).toHaveLength(2);
        expect(events).toHaveLength(2);
    });

    test('prunes low-scoring candidate branches below 0.5', async () => {
        const fakeBrain = {
            _ready: true,
            think: async (prompt) => {
                if (prompt.includes('Branch 1')) return { text: 'Broken candidate with syntax error' };
                if (prompt.includes('Branch 2')) return { text: 'Valid candidate' };
                if (prompt.includes('Invariant Critic')) {
                    if (prompt.includes('Broken')) return { text: JSON.stringify({ score: 0.3, critique: 'Syntax failure', risks: ['crash'] }) };
                    return { text: JSON.stringify({ score: 0.9, critique: 'Solid', risks: [] }) };
                }
                return { text: 'Fallback' };
            }
        };

        const engine = new DeepThoughtEngine({ brain: fakeBrain });
        const result = await engine.solve('Fix bug', { branches: 2 });

        const pruned = result.tree.find(b => b.content.includes('Broken'));
        const kept = result.tree.find(b => b.content.includes('Valid'));

        expect(pruned.pruned).toBe(true);
        expect(kept.pruned).toBe(false);
        expect(result.solution).toBe('Valid candidate');
        expect(engine.stats.branchesPruned).toBe(1);
    });
});
