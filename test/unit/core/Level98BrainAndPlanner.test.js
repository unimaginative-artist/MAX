import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Brain } from '../../../core/Brain.js';
import { ReasoningChamber } from '../../../core/ReasoningChamber.js';
import { SomaBridge } from '../../../core/SomaBridge.js';
import { lintSourceCode } from '../../../core/SelfCodeInspector.js';

describe('Level 98.0 — Brain RTX 5070 Burst, Action-Aware Planner & SOMA Goal Grounding', () => {
    test('Brain._runCode and heavy _runSmart burst onto Machine A RTX 5070 with keep_alive:0 and circuit-break cleanly on failure', async () => {
        const encoded = zlib.deflateRawSync(
            Buffer.from(JSON.stringify({ text: 'export const answer = 42;', model: 'qwen2.5-coder:14b-instruct-q4_K_M', tokens: 12 }), 'utf8')
        ).toString('base64');

        let capturedFiles = null;
        let callCount = 0;
        const mockSandbox = {
            run: async ({ files }) => {
                callCount++;
                capturedFiles = files;
                return { success: true, stdout: `__GZ_BRAIN__:${encoded}:__END__` };
            }
        };

        const brain = new Brain(null, { rtxBurst: true, sandboxActions: mockSandbox, localFirst: true });
        brain._ready = true;
        brain._smart.ready = true;
        brain._smart.backend = 'ollama';

        const codeRes = await brain.think('Write a helper module', { tier: 'code' });
        expect(codeRes.text).toBe('export const answer = 42;');
        expect(codeRes.metadata.backend).toBe('machine_a_rtx_ollama');
        expect(capturedFiles['infer.mjs']).toContain('keep_alive: 0');
        expect(JSON.parse(capturedFiles['payload.json']).models[0]).toBe('qwen2.5-coder:14b-instruct-q4_K_M');

        // Heavy smart prompt (>= 900 chars) also bursts onto RTX 5070
        const bigPrompt = 'Analyze architecture:\n' + 'x'.repeat(1000);
        const smartRes = await brain.think(bigPrompt, { tier: 'smart' });
        expect(smartRes.metadata.backend).toBe('machine_a_rtx_ollama');
        expect(JSON.parse(capturedFiles['payload.json']).models[0]).toBe('qwen3.5:9b');
        expect(callCount).toBe(2);

        // Circuit breaker opens for 30s when Machine A is offline and falls back to _ollama
        let localCalled = false;
        const offlineBrain = new Brain(null, {
            rtxBurst: true,
            localFirst: true,
            sandboxActions: { run: async () => ({ success: false, error: 'offline' }) }
        });
        offlineBrain._ready = true;
        offlineBrain._smart.ready = true;
        offlineBrain._smart.backend = 'ollama';
        offlineBrain._smart.ollamaModel = 'gemma3:4b';
        offlineBrain._ollama = async () => {
            localCalled = true;
            return { text: 'local fallback ok', metadata: { backend: 'ollama' } };
        };

        const fbRes = await offlineBrain.think(bigPrompt, { tier: 'smart' });
        expect(localCalled).toBe(true);
        expect(fbRes.text).toBe('local fallback ok');
        expect(offlineBrain._machineARtxCooldownUntil).toBeGreaterThan(Date.now());
    });

    test('ReasoningChamber.decompose injects tool[valid_actions] contracts and repairs hallucinated action_name pairs', async () => {
        let capturedPrompt = '';
        const mockTools = [
            { name: 'file', actions: ['read', 'write', 'search', 'list'] },
            { name: 'sandbox', actions: ['status', 'run', 'verify_repo', 'inspect_soma', 'verify_soma', 'preview_web'] },
            { name: 'coderunner', actions: ['run'] },
            { name: 'soma_rsi', actions: ['scan_stubs', 'sweep', 'audit', 'upgrade', 'list'] }
        ];

        const fakeBrain = {
            max: { tools: { list: () => mockTools } },
            think: async (prompt) => {
                capturedPrompt = prompt;
                return {
                    text: JSON.stringify([
                        { step: 1, action: 'Isolate SOMA check', tool: 'sandbox', action_name: 'create_isolation', dependsOn: [] },
                        { step: 2, action: 'Search repo for symbol', tool: 'coderunner', action_name: 'search', dependsOn: [1] },
                        { step: 3, action: 'Inspect SOMA file', tool: 'sandbox', action_name: 'read_soma', dependsOn: [2] }
                    ])
                };
            }
        };

        const chamber = new ReasoningChamber(fakeBrain);
        const steps = await chamber.decompose({
            title: '[SOMA] Diagnose correctness gap in core',
            source: 'soma_curiosity'
        });

        expect(capturedPrompt).toContain('sandbox[status|run|verify_repo|inspect_soma|verify_soma|preview_web]');
        expect(capturedPrompt).toContain('coderunner[run]');
        expect(capturedPrompt).toContain('CRITICAL CROSS-MACHINE RULE');

        // Step 1: sandbox.create_isolation -> sandbox.run
        expect(steps[0].tool).toBe('sandbox');
        expect(steps[0].action_name).toBe('run');

        // Step 2: coderunner.search -> file.search
        expect(steps[1].tool).toBe('file');
        expect(steps[1].action_name).toBe('search');

        // Step 3: sandbox.read_soma -> sandbox.inspect_soma
        expect(steps[2].tool).toBe('sandbox');
        expect(steps[2].action_name).toBe('inspect_soma');
    });

    test('SomaBridge.syncCuriosityGoals drops hallucinated paths, actively reports them back to SOMA (/api/goals/cancel + /api/curiosity/mind/stimulate), and enriches verified Machine A paths', async () => {
        const bridge = new SomaBridge({ url: 'http://127.0.0.1:59999' });
        bridge._available = true;

        const cancelledPayloads = [];
        const stimulatePayloads = [];
        const http = await import('node:http');
        const srv = http.createServer((req, res) => {
            let body = '';
            req.on('data', chunk => { body += chunk.toString('utf8'); });
            req.on('end', () => {
                res.writeHead(200, { 'Content-Type': 'application/json' });
                if (req.url.startsWith('/api/goals/cancel')) {
                    cancelledPayloads.push(JSON.parse(body || '{}'));
                    res.end(JSON.stringify({ success: true }));
                    return;
                }
                if (req.url.startsWith('/api/curiosity/mind/stimulate')) {
                    stimulatePayloads.push(JSON.parse(body || '{}'));
                    res.end(JSON.stringify({ success: true }));
                    return;
                }
                if (req.url.startsWith('/api/goals/update')) {
                    res.end(JSON.stringify({ success: true }));
                    return;
                }
                res.end(JSON.stringify({
                    goals: [
                        { id: 'fake-1', status: 'pending', title: 'Autonomous mission: Diagnose: Memory leak in core/daemon/memmanager.py', priority: 0.7 },
                        { id: 'done-1', status: 'completed', title: 'Autonomous mission: Already done in server/loaders', priority: 0.7 },
                        { id: 'real-1', status: 'pending', title: 'Autonomous mission: Diagnose correctness gap in server/loaders', priority: 0.7 }
                    ]
                }));
            });
        });
        await new Promise(resolve => srv.listen(0, '127.0.0.1', resolve));
        const port = srv.address().port;
        bridge.baseUrl = `http://127.0.0.1:${port}`;

        const addedGoals = [];
        const mockGoalEngine = {
            addGoal: (g) => addedGoals.push(g)
        };
        const mockSandbox = {
            inspect_soma: async ({ filePath, dir }) => {
                if (filePath === 'core/daemon/memmanager.py') return { success: false, error: 'File not found' };
                if (dir === 'server/loaders') return { success: true, matches: [{ file: 'server/loaders/cognitive.js' }] };
                return { success: false };
            }
        };

        try {
            const count = await bridge.syncCuriosityGoals(mockGoalEngine, { sandboxActions: mockSandbox });
            expect(count).toBe(1);
            expect(addedGoals).toHaveLength(1);
            expect(addedGoals[0].id).toBeUndefined();
            expect(addedGoals[0].title).toContain('Diagnose correctness gap in server/loaders');
            expect(addedGoals[0].description).toContain('Verified Machine A SOMA target: server/loaders');

            // Verify MAX actively notified SOMA to cancel fake-1 and record a grounding correction!
            expect(cancelledPayloads).toHaveLength(1);
            expect(cancelledPayloads[0].goalId).toBe('fake-1');
            expect(cancelledPayloads[0].reason).toContain('hallucinated_nonexistent_path_rejected_by_max:core/daemon/memmanager.py');
            expect(stimulatePayloads).toHaveLength(1);
            expect(stimulatePayloads[0].hallucinatedPath).toBe('core/daemon/memmanager.py');
        } finally {
            srv.closeAllConnections?.();
            await new Promise(resolve => srv.close(resolve));
        }

        // Verify 0 ESLint errors across all 3 modified core files
        for (const rel of ['core/Brain.js', 'core/ReasoningChamber.js', 'core/SomaBridge.js']) {
            const lint = lintSourceCode(rel, fs.readFileSync(path.resolve(process.cwd(), rel), 'utf8'));
            expect(lint.count).toBe(0);
        }
    });
});
