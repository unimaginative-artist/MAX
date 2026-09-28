import { jest } from '@jest/globals';
import { AgentLoop } from '../../../core/AgentLoop.js';
import { DiscordApprovalBridge } from '../../../core/DiscordApprovalBridge.js';

describe('Discord scoped tool approvals', () => {
    let max, bridge, send;
    beforeEach(() => {
        max = {};
        max.agentLoop = new AgentLoop(max);
        send = jest.fn(async () => ({}));
        bridge = new DiscordApprovalBridge(max, send, user => user === 'owner');
    });
    afterEach(() => {
        for (const pending of max.agentLoop.listPendingApprovals()) max.agentLoop.deny(pending.jobId);
        bridge.dispose();
    });
    function request(jobId = 'job_discord') {
        const promise = max.agentLoop.requestApproval('git', 'push', { command: 'git push origin main' }, null, {
            source: 'discord', jobId, channelId: 'channel', step: 2, timeoutMs: 1000
        });
        const token = send.mock.calls.at(-1)[1].components[0].components[0].custom_id.split(':')[1];
        return { promise, token };
    }
    test('operator button resumes exactly the approved job', async () => {
        const { promise, token } = request();
        expect(send.mock.calls[0][0]).toBe('channel');
        expect(bridge.resolve(token, 'allow', 'owner').success).toBe(true);
        expect((await promise).approved).toBe(true);
        expect(bridge.resolve(token, 'allow', 'owner').success).toBe(false);
    });
    test('unauthorized clicks cannot approve or consume an operator control', async () => {
        const { promise, token } = request();
        expect(bridge.resolve(token, 'allow', 'stranger').success).toBe(false);
        expect(max.agentLoop.getPendingApproval('job_discord')).toBeTruthy();
        bridge.resolve(token, 'deny', 'owner');
        expect((await promise).approved).toBe(false);
    });
    test('a stale button cannot approve the next step of the same job', async () => {
        const old = request();
        max.agentLoop.deny('job_discord');
        await old.promise;
        const next = request();
        expect(bridge.resolve(old.token, 'allow', 'owner').success).toBe(false);
        expect(max.agentLoop.getPendingApproval('job_discord')).toBeTruthy();
        bridge.resolve(next.token, 'deny', 'owner');
        await next.promise;
    });
    test('internal test jobs do not generate Discord approval traffic', () => {
        max.agentLoop.emit('approvalNeeded', { source: 'discord', environment: 'test', channelId: 'channel', jobId: 'job_test' });
        expect(send).not.toHaveBeenCalled();
    });
});
