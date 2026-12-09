import { jest } from '@jest/globals';

// node-fetch is replaced by a stub: no network. The tool call stays in flight
// for about two seconds, long enough for any approval poller to run.
const calls = [];
const fetchStub = jest.fn(async (url, opts = {}) => {
    calls.push({ url: String(url), body: opts.body ? JSON.parse(opts.body) : null });
    if (String(url).endsWith('/api/approval/pending')) {
        return { ok: true, status: 200, json: async () => ({ pending: [{ id: 'req_1', action: 'tool:vision_scan' }] }) };
    }
    if (String(url).endsWith('/api/tools/execute')) {
        await new Promise(resolve => setTimeout(resolve, 2000));
        return { ok: true, status: 200, json: async () => ({ result: 'done' }) };
    }
    return { ok: true, status: 200, json: async () => ({}) };
});
jest.unstable_mockModule('node-fetch', () => ({ default: fetchStub }));

const { SomaBridge } = await import('../../../core/SomaBridge.js');

describe('SomaBridge.callTool approvals', () => {
    it('never polls or answers SOMA approval prompts while a tool call is in flight', async () => {
        const bridge = new SomaBridge({ url: 'http://soma.test', taskLedger: { dbPath: ':memory:' } });
        bridge._available = true;
        const result = await bridge.callTool('vision_scan', { source: 'screen' }, 5000);
        expect(result).toEqual({ success: true, result: 'done' });
        expect(calls.filter(c => c.url.includes('/api/approval/'))).toEqual([]);
        expect(calls.map(c => c.url)).toEqual(['http://soma.test/api/tools/execute']);
    }, 10000);
});
