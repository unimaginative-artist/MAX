import { jest } from '@jest/globals';
import { MAX } from '../../../core/MAX.js';
import { ToolRegistry } from '../../../tools/ToolRegistry.js';
import { ExecutionJobStore } from '../../../core/ExecutionJobStore.js';

function fixture(turns, exitCode = 0) {
    let content = '';
    const max = Object.assign(Object.create(MAX.prototype), { _ready: true, mode: 'test', tools: new ToolRegistry(), jobStore: new ExecutionJobStore({ dbPath: ':memory:' }) });
    max.tools.register({ name: 'file', actions: {
        write: async ({ content: next, filePath }) => { content = next; return { success: true, path: filePath }; },
        read: async ({ filePath }) => ({ success: true, path: filePath, content, truncated: false })
    } });
    max.tools.register({ name: 'shell', actions: { run: async ({ command }) => ({ success: exitCode === 0, code: exitCode, command }) } });
    max.brain = { _ready: true, think: jest.fn(async () => ({ text: turns.shift() || 'DONE: finished' })) };
    return max;
}

describe('coding execution lifecycle', () => {
    let max;
    afterEach(() => max?.jobStore?.close());
    test('verified coding pipeline persists actual checks and receipts', async () => {
        max = fixture([
            'TOOL:file:write:{"filePath":"scratch/example.js","content":"export const value = 2;"}',
            'TOOL:file:read:{"filePath":"scratch/example.js"}\nTOOL:shell:run:{"command":"node --check scratch/example.js"}',
            'DONE: Changed value; syntax checked. Runtime behavior was not tested.'
        ]);
        const result = await max.execute('Create example', { mode: 'modify', maxIterations: 4 });
        expect(result.success).toBe(true);
        expect(result.verification.checks).toEqual(['node --check scratch/example.js']);
        expect(max.jobStore.getJob(result.jobId).toolResults).toHaveLength(3);
    });
    test('DONE after a write alone requests verification and never reports success', async () => {
        max = fixture(['TOOL:file:write:{"filePath":"scratch/example.js","content":"export const value = 2;"}']);
        const result = await max.execute('Create example', { mode: 'modify', maxIterations: 3 });
        expect(result.success).toBe(false);
        expect(max.brain.think.mock.calls[2][0]).toContain('missing_readback');
    });
    test('failed validation cannot be washed away by a DONE declaration', async () => {
        max = fixture([
            'TOOL:file:write:{"filePath":"scratch/example.js","content":"broken"}\nTOOL:file:read:{"filePath":"scratch/example.js"}\nTOOL:shell:run:{"command":"node --check scratch/example.js"}'
        ], 1);
        expect((await max.execute('Create example', { mode: 'modify', maxIterations: 3 })).success).toBe(false);
    });
    test('a real successful retry can recover a transient failure without hiding its receipt', async () => {
        max = fixture([
            'TOOL:file:read:{"filePath":"scratch/example.js"}',
            'TOOL:file:read:{"filePath":"scratch/example.js"}',
            'DONE: Read succeeded on retry.'
        ]);
        let calls = 0;
        max.tools.get('file').actions.read = async ({ filePath }) => ++calls === 1
            ? { success: false, error: 'Transient read error' }
            : { success: true, path: filePath, content: 'recovered' };
        const result = await max.execute('Read file', { mode: 'inspect', maxIterations: 4 });
        expect(result.success).toBe(true);
        expect(result.toolResults[0].success).toBe(false);
        expect(result.toolResults[0].resolved).toBe(true);
        expect(result.errors).toEqual([]);
    });
    test('markdown example code is not silently executed as a file write', async () => {
        max = fixture(['Create scratch/example.js:\n```js\nexport const value = 2;\n```']);
        const result = await max.execute('Create example', { mode: 'modify', maxIterations: 1 });
        expect(result.toolsUsed).toEqual([]);
        expect(result.success).toBe(false);
    });
    test('generated job ID and channel scope reach the tool loop', async () => {
        max = fixture([]);
        max.executeAgenticThink = jest.fn(async () => ({ success: false, state: 'blocked', summary: 'fixture' }));
        const result = await max.execute('Push changes', { source: 'discord', channelId: 'channel', environment: 'test' });
        expect(max.executeAgenticThink).toHaveBeenCalledWith('Push changes', expect.objectContaining({ jobId: result.jobId, source: 'discord', channelId: 'channel' }));
    });
    test('direct jobs never create duplicate pending background goals', async () => {
        max = fixture([]);
        max.goals = { addGoal: jest.fn(), complete: jest.fn(), fail: jest.fn() };
        await max.execute('Inspect source', { source: 'discord', environment: 'production', maxIterations: 1 });
        expect(max.goals.addGoal).not.toHaveBeenCalled();
    });
    test('case variants cannot bypass scoped git approval', async () => {
        max = fixture(['TOOL:GIT:PUSH:{}']);
        const push = jest.fn();
        max.tools.register({ name: 'git', actions: { push } });
        max.agentLoop = {
            needsApproval: jest.fn(() => true),
            requestApproval: jest.fn(async () => ({ approved: false })),
            getPendingApproval: () => null
        };
        const result = await max.execute('Push', { maxIterations: 2 });
        expect(max.agentLoop.needsApproval).toHaveBeenCalledWith('git', 'push', {});
        expect(result.success).toBe(false);
        expect(push).not.toHaveBeenCalled();
    });
    test('invalid tool syntax can be corrected before any side effects', async () => {
        max = fixture([
            'TOOL:file:read:{filePath:"scratch/example.js"}',
            'TOOL:file:read:{"filePath":"scratch/example.js"}',
            'DONE: Read file.'
        ]);
        const result = await max.execute('Read file', { mode: 'inspect', maxIterations: 4 });
        expect(result.success).toBe(true);
        expect(result.toolResults).toHaveLength(1);
    });
    test('tool jobs execute serially so they cannot race over one workspace', async () => {
        max = fixture([]);
        let release;
        max._executeAgenticThink = jest.fn(() => new Promise(resolve => { release = resolve; }));
        const first = max.executeAgenticThink('first');
        const second = max.executeAgenticThink('second');
        await Promise.resolve();
        expect(max._executeAgenticThink).toHaveBeenCalledTimes(1);
        release({ success: true });
        await first;
        await Promise.resolve();
        expect(max._executeAgenticThink).toHaveBeenCalledTimes(2);
        release({ success: true });
        await second;
    });
});
