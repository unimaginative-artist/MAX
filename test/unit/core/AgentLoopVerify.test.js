import { jest } from '@jest/globals';
import { AgentLoop } from '../../../core/AgentLoop.js';

// Drives _cycle() through one goal with a verifyCommand. Everything around the
// verify step (planning, git checkpoint, research, reporting) is stubbed, so the
// only thing under test is whether the verify result counts as a pass.
function makeVerifyLoop(verifyImpl) {
    const execute = jest.fn(async (tool, action, params) => verifyImpl(params));
    const mockMax = {
        goals:   null,
        profile: null,
        drive:   null,
        brain:   { think: jest.fn(async () => ({ response: 'ok', tokens: 1 })), _ready: true },
        tools:   { list: jest.fn(() => []), get: jest.fn(() => null), has: jest.fn(() => false), execute },
        skills:  null,
        swarm:   null,
        memory:  null
    };
    const loop = new AgentLoop(mockMax, { maxReplans: 1, stepTimeoutMs: 5000, requireApproval: false, autoApproveLevel: 'all' });
    loop._selector = { classify: () => ({ loop: 'default', confidence: 1, rationale: 'test' }) };
    loop._startProgressPing = () => {};
    loop._executeStep = jest.fn(async (step) => ({ step: step.step, success: true, summary: 'step ok' }));
    loop._validatePlan = async (goal, steps) => steps;
    loop._gitCheckpoint = async () => null;
    loop._gitRestore = async () => {};
    loop._autoCommit = async () => {};
    loop._deepResearch = async () => null;
    loop._buildFallbackGoal = async () => null;
    loop._proactiveSocialReachout = async () => {};
    loop._metaCorrect = async () => {};
    loop._diagnoseFailure = async () => null;
    loop._finalizeGoal = jest.fn(async (goal, success, summary) => ({ success, summary }));
    return { loop, execute };
}

function makeGoal() {
    return {
        id: 'g_verify', title: 'Verify test goal', type: 'task', priority: 0.5,
        steps: [{ step: 1, action: 'noop', tool: 'brain', success: 'done', dependsOn: [] }],
        verifyCommand: 'node --check app.js'
    };
}

describe('AgentLoop verifyCommand', () => {
    it('passes on a ShellTool success with code 0', async () => {
        const { loop, execute } = makeVerifyLoop(() => ({ success: true, code: 0, stdout: '', stderr: '' }));
        const result = await loop._cycle(makeGoal());
        expect(execute).toHaveBeenCalledWith('shell', 'run', expect.objectContaining({ command: 'node --check app.js' }));
        expect(result.success).toBe(true);
    });

    it('fails when the result reports a non-zero code without success:false', async () => {
        const { loop } = makeVerifyLoop(() => ({ code: 1, stderr: 'SyntaxError: Unexpected token' }));
        const result = await loop._cycle(makeGoal());
        expect(result.success).toBe(false);
        expect(result.summary).toContain('verifyCommand failed');
    });

    it('fails when the verify command throws instead of treating it as a pass', async () => {
        const { loop } = makeVerifyLoop(() => { throw new Error('spawn failed'); });
        const result = await loop._cycle(makeGoal());
        expect(result.success).toBe(false);
        expect(result.summary).toContain('verifyCommand did not complete');
    });
});
