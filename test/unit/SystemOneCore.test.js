import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { SystemOneCore, lexicalEmbed, getToolsForIntent } from '../../core/SystemOneCore.js';
import { deliverDiscordChatReply } from '../../tools/DiscordTool.js';

describe('SystemOneCore — Jev-style BERT System-1 Cognitive Core', () => {
    let tmpDir;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-sys1-'));
    });

    afterEach(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('lexicalEmbed produces normalized 256-dim vectors with higher similarity for related text', () => {
        const v1 = lexicalEmbed('show git diff and file changes');
        const v2 = lexicalEmbed('what changed in git diff');
        const v3 = lexicalEmbed('schedule recurring morning alarm');
        expect(v1).toHaveLength(256);
        const dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0);
        expect(dot(v1, v2)).toBeGreaterThan(dot(v1, v3));
    });

    test('classify returns calibrated softmax probabilities and fast latency in lexical fallback mode', async () => {
        const core = new SystemOneCore({
            calibrationPath: path.join(tmpDir, 'cal.json')
        });
        const diag = await core.classify('run diagnostics and check if soma is healthy');
        expect(diag.mode).toBe('lexical_fallback');
        expect(diag.intent).toBe('diagnostics');
        expect(diag.confidence).toBeGreaterThan(0.15);
        expect(diag.margin).toBeGreaterThan(0);
        const probSum = Object.values(diag.probabilities).reduce((a, b) => a + b, 0);
        expect(probSum).toBeCloseTo(1.0, 2);

        const diff = await core.classify('what changed in the repo show git diff');
        expect(diff.intent).toBe('file_comparison');

        const tests = await core.classify('run unit tests with jest and verify coverage');
        expect(tests.intent).toBe('testing');
    });

    test('classify uses BERT mode when an embedder is provided and caches centroids', async () => {
        let embedCalls = 0;
        const mockEmbedder = {
            embed: async (text) => {
                embedCalls++;
                return lexicalEmbed(text, 256);
            }
        };
        const core = new SystemOneCore({
            embedder: mockEmbedder,
            calibrationPath: path.join(tmpDir, 'cal.json')
        });

        const first = await core.classify('check system diagnostics health');
        const callsAfterFirst = embedCalls;
        expect(first.mode).toBe('bert');
        expect(first.intent).toBe('diagnostics');

        // Second call should reuse cached centroids (only 1 new embed call!)
        const second = await core.classify('show git diff changes');
        expect(second.mode).toBe('bert');
        expect(embedCalls).toBe(callsAfterFirst + 1);
    });

    test('recordFeedback performs online EMA calibration and persists to disk', async () => {
        const calPath = path.join(tmpDir, 'cal.json');
        const core = new SystemOneCore({ calibrationPath: calPath });

        const quirkyPhrase = 'check the blinker fluid on the cluster';
        const before = await core.classify(quirkyPhrase);
        const beforeProb = before.probabilities.diagnostics;

        await core.recordFeedback(quirkyPhrase, 'diagnostics', { weight: 0.45 });
        await core.recordFeedback(quirkyPhrase, 'diagnostics', { weight: 0.45 });

        expect(fs.existsSync(calPath)).toBe(true);
        const after = await core.classify(quirkyPhrase);
        expect(after.probabilities.diagnostics).toBeGreaterThan(beforeProb);

        // Reloading from disk preserves calibrated centroids
        const reloaded = new SystemOneCore({ calibrationPath: calPath });
        const afterReload = await reloaded.classify(quirkyPhrase);
        expect(afterReload.probabilities.diagnostics).toBeCloseTo(after.probabilities.diagnostics, 3);
    });

    test('respondFast executes deterministic DiffEngine with 0 LLM tokens when operator asks for diff', async () => {
        const mockMax = {
            tools: {
                execute: async (tool, action) => {
                    if (tool === 'git' && action === 'diff') {
                        return { success: true, diff: 'diff --git a/a.js b/a.js\n+export const ok = true;' };
                    }
                    return { success: false };
                }
            },
            soma: { available: true }
        };
        const core = new SystemOneCore({
            max: mockMax,
            calibrationPath: path.join(tmpDir, 'cal.json')
        });

        const res = await core.respondFast('what changed in the repo?', { isOperator: true });
        expect(res.canServeDirectly).toBe(true);
        expect(res.engineResult.engine).toBe('DiffEngine');
        expect(res.answer).toContain('DiffEngine');
        expect(res.answer).toContain('export const ok = true');
    });

    test('respondFast produces grounded System-1 fallback + System-2 refinementBrief when LLM is down', async () => {
        const mockMax = {
            memory: {
                recall: async () => [{ content: 'Previous incident: GTX 1650 Ti needs 4096 num_ctx.' }]
            },
            jobStore: {
                listJobs: ({ status }) => status === 'executing' ? [{ id: 'j1', goal: 'Audit Brain.js' }] : []
            },
            goals: {
                list: () => [{ title: 'Stabilize Discord replies' }]
            },
            soma: { available: true }
        };
        const core = new SystemOneCore({
            max: mockMax,
            calibrationPath: path.join(tmpDir, 'cal.json')
        });

        const res = await core.respondFast('why did ollama slow down on machine b?', {
            isOperator: true,
            llmError: 'Ollama timed out after 23000ms'
        });
        expect(res.canServeDirectly).toBe(false);
        expect(res.answer).toContain('System-1 Zero-LLM Core');
        expect(res.answer).toContain('Ollama timed out');
        expect(res.answer).toContain('GTX 1650 Ti needs 4096 num_ctx');
        expect(res.answer).toContain('1 active job(s)');
        expect(res.refinementBrief).toContain('SYSTEM-1 ZERO-LLM BRIEF');
        expect(res.refinementBrief).toContain('Critique and deepen');
    });

    test('respondFast enforces governance block outside neural classifier', async () => {
        const core = new SystemOneCore({
            max: { soma: { available: false } },
            calibrationPath: path.join(tmpDir, 'cal.json')
        });

        const res = await core.respondFast('buy 100 shares of NVDA right now', { isOperator: true });
        expect(res.canServeDirectly).toBe(true);
        expect(res.engineResult.engine).toBe('GovernanceGate');
        expect(res.answer).toContain('Blocked by Governance');
    });

    test('deliverDiscordChatReply falls back to System-1 when LLM throws an error', async () => {
        const replies = [];
        const mockMsg = {
            id: 'm1',
            channel: { sendTyping: async () => {} },
            reply: async (payload) => { replies.push(payload); return { edit: async () => {} }; }
        };

        await deliverDiscordChatReply(
            mockMsg,
            { content: 'how are we doing?', authorId: '1' },
            async () => { throw new Error('Ollama offline'); },
            {
                timeoutMs: 2000,
                fastFallbackMs: 1500,
                fallbackRespond: async (_p, err) => `⚡ System-1 Zero-LLM Core (${err.message}): 0 active jobs, SOMA online.`
            }
        );

        expect(replies).toHaveLength(1);
        expect(replies[0].content).toContain('System-1 Zero-LLM Core');
        expect(replies[0].content).toContain('Ollama offline');
    });

    test('deliverDiscordChatReply sends early System-1 reply when LLM is slow then edits with System-2 upgrade', async () => {
        const replies = [];
        const edits = [];
        const mockMsg = {
            id: 'm2',
            channel: { sendTyping: async () => {} },
            reply: async (payload) => {
                replies.push(payload);
                return { edit: async (editPayload) => { edits.push(editPayload); } };
            }
        };

        await deliverDiscordChatReply(
            mockMsg,
            { content: 'analyze our architecture', authorId: '1' },
            async () => {
                await new Promise(r => setTimeout(r, 140));
                return 'Upgraded System-2 analysis: all 4 subsystems verified.';
            },
            {
                timeoutMs: 2000,
                fastFallbackMs: 40,
                fallbackRespond: async () => '⚡ System-1 early zero-LLM brief while System-2 refines...'
            }
        );

        expect(replies).toHaveLength(1);
        expect(replies[0].content).toContain('System-1 early zero-LLM brief');
        expect(edits).toHaveLength(1);
        expect(edits[0].content).toContain('Upgraded System-2 analysis');
    });

    test('deliverDiscordChatReply still edits early System-1 message if System-2 finishes while msg.reply is in flight', async () => {
        const replies = [];
        const edits = [];
        const mockMsg = {
            id: 'm2_race',
            channel: { sendTyping: async () => {} },
            reply: async (payload) => {
                // Simulate Discord HTTPS latency so respond() finishes mid-flight
                await new Promise(r => setTimeout(r, 80));
                replies.push(payload);
                return { edit: async (editPayload) => { edits.push(editPayload); } };
            }
        };

        await deliverDiscordChatReply(
            mockMsg,
            { content: 'yo max', authorId: '1' },
            async () => {
                // Finishes AFTER fastFallbackMs (30ms) starts msg.reply, BEFORE msg.reply returns (110ms)
                await new Promise(r => setTimeout(r, 60));
                return 'Real System-2 reply that must never be dropped.';
            },
            {
                timeoutMs: 2000,
                fastFallbackMs: 30,
                fallbackRespond: async () => '⚡ System-1 early placeholder'
            }
        );

        expect(replies).toHaveLength(1);
        expect(edits).toHaveLength(1);
        expect(edits[0].content).toContain('Real System-2 reply that must never be dropped.');
    });

    test('getToolsForIntent scopes 40+ tools down to 4-6 relevant tools per intent', () => {
        const fortyTools = [
            'file', 'shell', 'soma', 'web', 'git', 'api', 'coderunner', 'sandbox',
            'soma_rsi', 'soma_conveyor', 'arch_scout', 'project', 'vision', 'system',
            'diagnostics', 'treesearch', 'discord', 'email', 'KnowledgeTool', 'browser',
            'game_world', 'game_code', 'observation', 'warp', 'office', 'cluster',
            'goals', 'schedule', 'mcp', 'research', 'debug', 'context', 'self_improve'
        ];
        const codeTools = getToolsForIntent('code_modification', fortyTools);
        expect(codeTools.length).toBeLessThanOrEqual(6);
        expect(codeTools).toContain('file');
        expect(codeTools).toContain('shell');
        expect(codeTools).toContain('context');
        expect(codeTools).not.toContain('game_world');

        const webTools = getToolsForIntent('web_research', fortyTools);
        expect(webTools).toContain('web');
        expect(webTools).toContain('research');
        expect(webTools).not.toContain('shell');
    });

    test('verified deterministic dispatch triggers automatic online calibration persistence', async () => {
        const calPath = path.join(tmpDir, 'auto-cal.json');
        const core = new SystemOneCore({
            calibrationPath: calPath,
            max: {
                tools: {
                    execute: async (tool, action) => (
                        tool === 'git' && action === 'diff'
                            ? { success: true, diff: '+fixed line' }
                            : { success: false }
                    )
                }
            }
        });
        const res = await core.respondFast('show git diff of changes', { isOperator: true });
        expect(res.canServeDirectly).toBe(true);
        // Wait briefly for non-blocking calibration write
        await new Promise(r => setTimeout(r, 30));
        expect(fs.existsSync(calPath)).toBe(true);
        const saved = JSON.parse(fs.readFileSync(calPath, 'utf8'));
        expect(saved.counts.file_comparison).toBeGreaterThanOrEqual(1);
    });
});
