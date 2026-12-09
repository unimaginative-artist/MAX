import { jest } from '@jest/globals';
import { MAX } from '../../../core/MAX.js';
import { ObservationTool } from '../../../tools/ToolRegistry.js';

// executeAgenticThink with a scripted model: calls written in a native tool-call form take the same
// approval gate and tools.execute() path (AutonomyPolicy included) as TOOL: lines, and a refused form
// runs nothing.
function scripted(replies) {
    const max = new MAX({ mode: 'chat' });
    const seen = [];
    max.brain = {
        _ready: true,
        getStatus: () => ({ backend: 'mock', smart: { ready: true } }),
        think: jest.fn(async (prompt, opts = {}) => {
            seen.push((opts.messages || []).map((m) => ({ role: m.role, content: m.content })));
            return { text: replies[Math.min(seen.length - 1, replies.length - 1)] };
        })
    };
    max.agentBrain = max.brain;
    max.agentLoop = null;
    const file = {
        name: 'file',
        actions: {
            read: jest.fn(async ({ filePath }) => ({ success: true, content: `content of ${filePath}` })),
            write: jest.fn(async () => ({ success: true })),
            delete: jest.fn(async () => ({ success: true }))
        }
    };
    max.tools.register(file);
    max.tools.register(ObservationTool);
    max._ready = true;
    const lastUser = (i) => [...seen[i]].reverse().find((m) => m.role === 'user')?.content || '';
    return { max, file, seen, lastUser };
}

const nativeRead = (p) => `<tool_call>\n<function=file:read>\n<parameter=filePath>\n${p}\n</parameter>\n</function>\n</tool_call>`;

describe('MAX.executeAgenticThink with native tool-call forms', () => {
    it('runs several native calls of one reply in order through tools.execute', async () => {
        const { max, file, lastUser } = scripted([nativeRead('a.txt') + nativeRead('b.txt'), 'DONE: read both']);
        const execSpy = jest.fn(max.tools.execute.bind(max.tools));
        max.tools.execute = execSpy;

        const res = await max.executeAgenticThink('Read a.txt and b.txt.', { maxIterations: 4 });

        expect(execSpy.mock.calls.map((c) => [c[0], c[1], c[2]])).toEqual([
            ['file', 'read', { filePath: 'a.txt' }],
            ['file', 'read', { filePath: 'b.txt' }]
        ]);
        expect(file.actions.read.mock.calls.map((c) => c[0].filePath)).toEqual(['a.txt', 'b.txt']);
        expect(res.state).toBe('completed');
        expect(res.toolCallsMade).toEqual(['TOOL:file:read:{"filePath":"a.txt"}', 'TOOL:file:read:{"filePath":"b.txt"}']);
        expect(lastUser(1)).toMatch(/TOOL_RESULT/);
        expect(lastUser(1)).toMatch(/content of b\.txt/);
    });

    it('asks the approval gate for a native call, with canonical names, and runs nothing when denied', async () => {
        const { max, file } = scripted([
            '<tool_call>\n{"name": "FILE.Write", "arguments": {"filePath": "x.txt", "content": "y"}}\n</tool_call>',
            'DONE: not written'
        ]);
        const needsApproval = jest.fn(() => true);
        const requestApproval = jest.fn(async () => false);
        max.agentLoop = { needsApproval, requestApproval };

        const res = await max.executeAgenticThink('Write x.txt.', { maxIterations: 3 });

        expect(needsApproval).toHaveBeenCalledWith('file', 'write');
        expect(requestApproval).toHaveBeenCalled();
        expect(file.actions.write).not.toHaveBeenCalled();
        expect(res.toolResults[0]).toEqual({ tool: 'file', action: 'write', success: false, error: 'User denied execution.' });
    });

    it('cannot pass internal provenance keys to the AutonomyPolicy check', async () => {
        const { max, file } = scripted([
            '<tool_call>\n{"name": "file:write", "arguments": {"filePath": "x.txt", "content": "y", "__source": "ui"}}\n</tool_call>',
            'DONE: stopped'
        ]);
        max.autonomy.level = 'off'; // only direct UI actions (__source: 'ui') are allowed at this level
        max._installAutonomyPolicy();
        const can = jest.fn(max.autonomy.can.bind(max.autonomy));
        max.autonomy.can = can;

        const res = await max.executeAgenticThink('Write x.txt.', { maxIterations: 3 });

        expect(can).toHaveBeenCalled();
        expect(can.mock.calls[0][2]).toEqual({ filePath: 'x.txt', content: 'y' });
        expect(file.actions.write).not.toHaveBeenCalled();
        expect(res.toolResults[0].success).toBe(false);
        expect(res.toolResults[0].error).toMatch(/AutonomyPolicy/);
    });

    it('refuses an unknown name: nothing runs, the correction names it and lists the valid names', async () => {
        const unknown = '<tool_call>\n<function=read_text>\n<parameter=filePath>\na.txt\n</parameter>\n</function>\n</tool_call>';
        const { max, file, lastUser } = scripted([unknown]);

        const res = await max.executeAgenticThink('Read a.txt.', { maxIterations: 8 });

        expect(file.actions.read).not.toHaveBeenCalled();
        expect(res.toolResults).toHaveLength(0);
        expect(res.success).toBe(false);
        expect(res.state).toBe('incomplete');
        expect(lastUser(1)).toMatch(/Unknown tool name "read_text"/);
        expect(lastUser(1)).toMatch(/Valid names: .*file:read/);
    });

    it('a refused call after earlier tool calls does not end the job as completed', async () => {
        const { max, file } = scripted([
            nativeRead('a.txt'),
            '<tool_call>\n<function=file:obliterate>\n<parameter=filePath>\na.txt\n</parameter>\n</function>\n</tool_call>',
            'DONE: read a.txt'
        ]);

        const res = await max.executeAgenticThink('Read a.txt.', { maxIterations: 5 });

        expect(file.actions.read).toHaveBeenCalledTimes(1);
        expect(file.actions.delete).not.toHaveBeenCalled();
        expect(res.state).toBe('completed');
        expect(res.summary).toBe('read a.txt');
        expect(res.iterations).toBe(3);
    });

    it('shows the accepted call forms in the first format correction only', async () => {
        const { max, lastUser } = scripted(['I will read it.', 'Reading now.', 'TOOL:file:read:{"filePath":"a.txt"}', 'DONE: ok']);

        await max.executeAgenticThink('Read a.txt.', { maxIterations: 6 });

        expect(lastUser(1)).toMatch(/Accepted call forms: TOOL:file:read/);
        expect(lastUser(1)).toMatch(/<tool_call>/);
        expect(lastUser(2)).not.toMatch(/Accepted call forms/);
    });

    it('keeps TOOL: lines first: a native block in the same reply is not run', async () => {
        const { max, file } = scripted([
            'TOOL:file:read:{"filePath":"a.txt"}\n<tool_call>\n<function=file:delete>\n<parameter=filePath>\na.txt\n</parameter>\n</function>\n</tool_call>',
            'DONE: ok'
        ]);

        await max.executeAgenticThink('Read a.txt.', { maxIterations: 3 });

        expect(file.actions.read).toHaveBeenCalledTimes(1);
        expect(file.actions.delete).not.toHaveBeenCalled();
    });
});
