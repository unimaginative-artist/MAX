import { SovereignLoop } from '../../../core/SovereignLoop.js';

describe('SovereignLoop', () => {
    test('start/stop manages lifecycle cleanly and _cycle yields when _chatBusy is true', async () => {
        let kbQueried = 0;
        const loop = new SovereignLoop({
            _chatBusy: true,
            kb: { query: async () => { kbQueried++; return []; } },
            brain: { think: async () => ({ text: '{}' }) },
            goals: { addGoal: () => 'g1' }
        });

        await loop.start();
        expect(loop.isRunning).toBe(true);
        expect(loop._timer).not.toBeNull();

        await loop._cycle();
        expect(kbQueried).toBe(0);

        loop.stop();
        expect(loop.isRunning).toBe(false);
        expect(loop._timer).toBeNull();
    });

    test('_cycle extracts KB architectural gaps and queues priority-capped autonomous goal', async () => {
        const added = [];
        const loop = new SovereignLoop({
            _chatBusy: false,
            kb: {
                query: async () => [{ content: 'Missing automated test synthesis in RSI loop.' }]
            },
            brain: {
                think: async () => ({
                    text: '{"title":"AUTONOMOUS: Test Synthesis","description":"Add verification tests","priority":0.95,"source":"sovereign_instinct"}'
                })
            },
            goals: {
                addGoal: (g) => { added.push(g); return 'g_sov_1'; }
            }
        });

        loop.isRunning = true;
        await loop._cycle();
        loop.stop();

        expect(added).toHaveLength(1);
        expect(added[0].title).toBe('AUTONOMOUS: Test Synthesis');
        expect(added[0].priority).toBeLessThanOrEqual(0.8);
    });
});
