import { jest } from '@jest/globals';
import { Notifier } from '../../../core/Notifier.js';
import { AgentLoop } from '../../../core/AgentLoop.js';
import { DiagnosticsSystem } from '../../../core/Diagnostics.js';

describe('RSI Failure Hygiene & Discord Anti-Flood', () => {
    it('Notifier.onInsight drops background agent failures/diagnostics/pauses while forwarding verified wins and user goals', async () => {
        const sent = [];
        const notifier = new Notifier({ cooldownMs: 0, dedupWindowMs: 0 });
        notifier._channelId = '12345';
        notifier._discord = { actions: { send: jest.fn(async ({ message }) => { sent.push(message); return { success: true }; }) } };

        // Background noise & failures must be dropped
        await notifier.onInsight({ source: 'agent', success: false, goalSource: 'memory_scanner', label: '⚠️ Goal blocked: Memory Pressure', result: 'Could not complete: Duplicate step ID' });
        await notifier.onInsight({ source: 'agent', label: '🔬 Diagnosed: Foo', result: 'Queued remedy: Install Node.js' });
        await notifier.onInsight({ source: 'agent', label: '⏸️ Task paused', result: 'Saved progress' });
        await notifier.onInsight({ source: 'agent', label: '📚 Research: "bar"', result: 'some findings' });
        expect(sent).toHaveLength(0);

        // Verified win IS sent
        await notifier.onInsight({ source: 'agent', success: true, goalSource: 'soma_curiosity', label: '✅ Goal done: Fixed EdgeWorker', result: 'Completed: tests passed' });
        expect(sent).toHaveLength(1);

        // Explicit user-requested goal failure IS sent
        await notifier.onInsight({ source: 'agent', success: false, goalSource: 'user', label: '⚠️ Goal blocked: Check SOMA', result: 'Could not complete: SOMA offline' });
        expect(sent).toHaveLength(2);
    });

    it('AgentLoop._diagnoseFailure rejects hallucinated install/policy remedies and blocks nested auto remedies', async () => {
        const mockMax = {
            brain: {
                _ready: true,
                think: jest.fn(async () => ({
                    text: JSON.stringify({
                        rootCause: 'MISSING_PREREQ',
                        explanation: 'Need node',
                        remedyGoal: { title: 'Install Node.js and npm', description: 'install', type: 'task', priority: 0.9 }
                    })
                }))
            }
        };
        const loop = new AgentLoop(mockMax, {});
        // Hallucinated "Install Node.js and npm" is rejected
        expect(await loop._diagnoseFailure({ title: 'Run test', source: 'soma_curiosity' }, 'err', [])).toBeNull();
        // Auto/remedy goals never spawn nested remedies
        expect(await loop._diagnoseFailure({ title: 'Some auto task', source: 'auto' }, 'err', [])).toBeNull();
    });

    it('Diagnostics._scanMemoryPressure uses a stable deduplicatable title', async () => {
        const added = [];
        const diag = new DiagnosticsSystem({ goals: { addGoal: g => added.push(g) } });
        // Invoke private scanner with mocked low-memory behavior via direct inspection of title contract
        expect(typeof diag._scanMemoryPressure).toBe('function');
        const src = diag._scanMemoryPressure.toString();
        expect(src).toContain('Memory Pressure: Low free RAM — check for leaks');
        expect(src).not.toContain('Only ${freeStr}MB free');
    });
});
