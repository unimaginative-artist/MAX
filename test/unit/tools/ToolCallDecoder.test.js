import { jest } from '@jest/globals';
import { ToolRegistry, ObservationTool } from '../../../tools/ToolRegistry.js';
import { decodeNativeToolCalls, stripInternalKeys } from '../../../tools/ToolCallDecoder.js';
import { MAX } from '../../../core/MAX.js';

function makeRegistry() {
    const r = new ToolRegistry();
    const fn = () => jest.fn(async () => ({ success: true }));
    r.register({
        name: 'file',
        actions: { read: fn(), write: fn(), list: fn(), grep: fn(), delete: fn() }
    });
    r.register({
        name: 'shell',
        actionDocs: {
            run: { params: { command: { type: 'string' }, cwd: { type: 'string' }, timeoutMs: { type: 'number' } } }
        },
        actions: { run: fn() }
    });
    r.register(ObservationTool);
    return r;
}

describe('ToolCallDecoder & PR #1/#6 MAX agentic integration', () => {
    it('decodes Qwen <tool_call><function=...>, Hermes JSON, and OpenAI tool_calls', () => {
        const r = makeRegistry();
        const qwen = '<tool_call>\n<function=file:read>\n<parameter=filePath>\na.txt\n</parameter>\n</function>\n</tool_call>';
        expect(r.decodeToolCalls(qwen).calls[0]).toMatchObject({ toolName: 'file', actionName: 'read', params: { filePath: 'a.txt' } });

        const hermes = '<tool_call>\n{"name": "read_file", "arguments": "{\\"filePath\\": \\"b.txt\\"}"}\n</tool_call>';
        expect(r.decodeToolCalls(hermes).calls[0]).toMatchObject({ toolName: 'file', actionName: 'read', params: { filePath: 'b.txt' } });

        const openai = '{"tool_calls": [{"id":"c1","type":"function","function":{"name":"shell.run","arguments":{"command":"node t.js","timeoutMs":"5000"}}}]}';
        const dec = r.decodeToolCalls(openai);
        expect(dec.calls[0]).toMatchObject({ toolName: 'shell', actionName: 'run', params: { command: 'node t.js' } });
    });

    it('strips internal "__" keys recursively and refuses unknown tools/actions fail-closed', () => {
        expect(stripInternalKeys({ filePath: 'x.js', __source: 'ui', nested: { __approvedExternal: true, ok: 1 } }))
            .toEqual({ filePath: 'x.js', nested: { ok: 1 } });

        const r = makeRegistry();
        const bad = '<tool_call>\n<function=file:read>\n<parameter=filePath>\na.txt\n</parameter>\n</function>\n</tool_call>'
            + '<tool_call>\n<function=delete_everything>\n</function>\n</tool_call>';
        const res = r.decodeToolCalls(bad);
        expect(res.calls).toHaveLength(0);
        expect(res.refusals.length).toBeGreaterThan(0);
        expect(decodeNativeToolCalls(null, r._decoderContext()).calls).toEqual([]);
    });

    it('MAX.executeAgenticThink runs native <tool_call> through AutonomyPolicy, preserves failed shell stdout/stderr, and parses markdown BLOCKED: lines', async () => {
        const max = new MAX({ mode: 'chat' });
        const replies = [
            '<tool_call>\n<function=shell:run>\n<parameter=command>\nnode --version\n</parameter>\n</function>\n</tool_call>',
            'DONE: ran it'
        ];
        let turn = 0;
        max.brain = {
            _ready: true,
            getStatus: () => ({ backend: 'mock', smart: { ready: true } }),
            think: jest.fn(async () => ({ text: replies[Math.min(turn++, replies.length - 1)] }))
        };
        max.agentBrain = max.brain;
        max.tools.register({
            name: 'shell',
            actions: { run: async ({ command }) => ({ success: false, command, code: 1, stdout: '1 failing', stderr: 'AssertionError: 2 != 3' }) }
        });
        max.autonomy.level = 'act';
        max._ready = true;

        const failedRun = await max.executeAgenticThink('Run tests', { maxIterations: 3 });
        expect(failedRun.success).toBe(false);
        expect(failedRun.toolResults[0].code).toBe(1);
        expect(failedRun.toolResults[0].stderr).toMatch(/AssertionError/);
        expect(failedRun.toolResults[0].error).toBe('Exit code 1');

        // Markdown-prefixed BLOCKED: line is respected
        max.brain.think = jest.fn(async () => ({ text: 'Checked.\n**BLOCKED:** missing input.csv' }));
        const blockedRun = await max.executeAgenticThink('Read input.csv', { maxIterations: 2 });
        expect(blockedRun.state).toBe('blocked');
        expect(blockedRun.summary).toBe('missing input.csv');
    });
});
