import { SkillMutatorArbiter, unsafeLiveSteps } from '../../../core/SkillMutatorArbiter.js';

describe('unsafeLiveSteps', () => {
    test('allows pure observation chains', () => {
        expect(unsafeLiveSteps([
            { tool: 'file', action: 'read' },
            { tool: 'git', action: 'status' },
            { tool: 'web', action: 'search' }
        ])).toEqual([]);
    });

    test('flags side-effect tools and mutating actions', () => {
        expect(unsafeLiveSteps([
            { tool: 'shell', action: 'list' },
            { tool: 'file', action: 'write' },
            { tool: 'git', action: 'run' },
            { tool: '', action: 'read' }
        ])).toEqual(['shell.list', 'file.write', 'git.run', '?.read']);
    });
});

describe('SkillMutatorArbiter.runNextTest', () => {
    function makeMax(results) {
        const executed = [];
        return {
            executed,
            brain: { _ready: true },
            tools: { list: () => [{ name: 'file' }] },
            skills: { encodeFromRun: async () => {} },
            agentLoop: {
                _executeStep: async (step) => { executed.push(step); return results.shift(); }
            }
        };
    }

    test('counts output diversity from the Map of step results (regression: Object.values on Map)', async () => {
        const max = makeMax([{ success: true, output: 'a' }, { success: true, content: 'b' }]);
        const arb = new SkillMutatorArbiter(max);
        const scored = [];
        arb._scoreAndPromote = async (v, r) => { scored.push(r); };
        arb.queueForTest({ name: 'v1', mutation: 'extend', steps: [
            { step: 1, tool: 'file', action: 'read' },
            { step: 2, tool: 'file', action: 'list' }
        ] });
        await arb.runNextTest();
        expect(scored).toHaveLength(1);
        expect(scored[0].success).toBe(true);
        expect(scored[0].outputDiversity).toBe(2);
    });

    test('refuses to run variants with side-effecting steps against the live loop', async () => {
        const max = makeMax([]);
        const arb = new SkillMutatorArbiter(max);
        const events = [];
        arb.on('evolution_update', e => events.push(e.status));
        arb.queueForTest({ name: 'v2', mutation: 'swap', steps: [
            { step: 1, tool: 'file', action: 'read' },
            { step: 2, tool: 'shell', action: 'run' }
        ] });
        await arb.runNextTest();
        expect(max.executed).toHaveLength(0);
        expect(arb.stats.skippedUnsafe).toBe(1);
        expect(events).toContain('skipped_unsafe');
        expect(arb._running).toBe(false);
    });
});
