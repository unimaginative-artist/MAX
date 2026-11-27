import zlib from 'node:zlib';
import { AgentLoop } from '../../../core/AgentLoop.js';
import { ExecutionJobStore } from '../../../core/ExecutionJobStore.js';
import { SelfEditor } from '../../../core/SelfEditor.js';
import { lintSourceCode } from '../../../core/SelfCodeInspector.js';
import fs from 'node:fs';
import path from 'node:path';

describe('AgentLoop Terminal Job Unclogging & SelfEditor RTX 14B Burst', () => {
    let jobStore;

    beforeEach(() => {
        jobStore = new ExecutionJobStore({ dbPath: ':memory:' });
    });

    afterEach(() => {
        jobStore?.close();
    });

    test('AgentLoop mints a fresh running job when retrying a goal whose prior job is already failed', async () => {
        // Reproduce exact job_1795562421822_kjvxrp deadlock:
        const priorJob = jobStore.createJob({
            jobId: 'job_1795562421822_kjvxrp',
            goalId: 'goal_retry_1',
            task: 'Install and verify the correct tool',
            status: 'running'
        });
        jobStore.updateJob(priorJob.jobId, {
            status: 'failed',
            summary: 'Attempt 1 failed',
            completedAt: Date.now() - 10_000
        });

        const activeGoal = {
            id: 'goal_retry_1',
            title: 'Install and verify the correct tool',
            description: 'Retry goal cleanly',
            type: 'research',
            priority: 0.7,
            steps: [{ step: 1, action: 'Read status', tool: 'file', params: { action: 'list', dir: '.' }, dependsOn: [] }]
        };

        const completedIds = [];
        const maxMock = {
            jobStore,
            goals: {
                _active: new Map([[activeGoal.id, activeGoal]]),
                getNext: () => activeGoal,
                complete: (id) => { completedIds.push(id); maxMock.goals._active.delete(id); },
                fail: () => {}
            },
            tools: {
                list: () => [{ name: 'file' }],
                get: () => ({ name: 'file' }),
                execute: async () => ({ success: true, files: ['README.md'] })
            },
            agentBrain: {
                think: async () => ({ text: 'Verified step result.' })
            }
        };

        const loop = new AgentLoop(maxMock, { verifySteps: false, requireApproval: false });
        // Force linear default loop so step execution + _finalizeGoal run end-to-end
        loop._selector = { classify: () => ({ loop: 'default', confidence: 1, rationale: 'test' }) };

        const cycleRes = await loop.runCycle();
        expect(cycleRes).not.toBeNull();
        expect(cycleRes.success).toBe(true);
        expect(completedIds).toContain('goal_retry_1');

        // Old failed job remains untouched and immutable
        const oldRecord = jobStore.getJob('job_1795562421822_kjvxrp');
        expect(oldRecord.status).toBe('failed');

        // Fresh job was minted and completed
        expect(activeGoal.jobId).not.toBe('job_1795562421822_kjvxrp');
        const newRecord = jobStore.getJob(activeGoal.jobId);
        expect(newRecord.status).toBe('completed');
    });

    test('AgentLoop blocks automatic retry if prior crashed job had safeToRetry: false (outward side effect)', async () => {
        const unsafeJob = jobStore.createJob({
            jobId: 'job_unsafe_outward_1',
            goalId: 'goal_outward_1',
            task: 'Send external broadcast',
            status: 'running'
        });
        jobStore.updateJob(unsafeJob.jobId, {
            status: 'failed',
            verification: {
                passed: false,
                restartReconciliation: {
                    reconciled: true,
                    hadOutwardInFlight: true,
                    safeToRetry: false
                }
            }
        });

        let toolExecuted = false;
        const unsafeGoal = {
            id: 'goal_outward_1',
            title: 'Send external broadcast',
            type: 'task',
            priority: 0.8,
            steps: [{ step: 1, action: 'Send email', tool: 'email', dependsOn: [] }]
        };

        const maxMock = {
            jobStore,
            goals: {
                _active: new Map([[unsafeGoal.id, unsafeGoal]]),
                getNext: () => maxMock.goals._active.values().next().value || null,
                complete: () => {},
                fail: () => {}
            },
            tools: {
                list: () => [{ name: 'email' }],
                execute: async () => { toolExecuted = true; return { success: true }; }
            }
        };

        const loop = new AgentLoop(maxMock, { verifySteps: false, requireApproval: false });
        const res = await loop.runCycle();
        expect(res.blockedRetry).toBe(true);
        expect(toolExecuted).toBe(false);
        expect(maxMock.goals._active.has('goal_outward_1')).toBe(false);
    });

    test('SelfEditor._thinkWithRtxCoderBurst decompresses Machine A RTX 14B zlib output and falls back cleanly', async () => {
        const editor = new SelfEditor();
        const expectedPatch = '<<<<<<< SEARCH\nconst x = 1;\n=======\nconst x = 2;\n>>>>>>> REPLACE';
        const compressed = zlib.deflateRawSync(Buffer.from(expectedPatch, 'utf8')).toString('base64');

        let capturedScript = '';
        const mockSandbox = {
            run: async ({ files }) => {
                capturedScript = files['infer.mjs'];
                return {
                    success: true,
                    stdout: `__GZ_TXT__:${compressed}:__END__`
                };
            }
        };

        const rtxRes = await editor._thinkWithRtxCoderBurst('Fix x', null, { sandboxActions: mockSandbox });
        expect(rtxRes.provider).toBe('machine_a_rtx_14b');
        expect(rtxRes.text).toBe(expectedPatch);
        expect(capturedScript).toContain('keep_alive: 0');
        expect(capturedScript).toContain('qwen2.5-coder:14b-instruct-q4_K_M');

        // Fallback when Machine A is offline
        let localCalled = false;
        class RealBrainStub {
            async think() {
                localCalled = true;
                return { text: 'local fallback response' };
            }
        }
        const failSandbox = { run: async () => ({ success: false, error: 'offline' }) };
        const fbRes = await editor._thinkWithRtxCoderBurst('Fix x', new RealBrainStub(), { sandboxActions: failSandbox });
        expect(localCalled).toBe(true);
        expect(fbRes.text).toBe('local fallback response');

        // Lint check both modified core files
        expect(lintSourceCode('core/AgentLoop.js', fs.readFileSync(path.resolve(process.cwd(), 'core/AgentLoop.js'), 'utf8')).count).toBe(0);
        expect(lintSourceCode('core/SelfEditor.js', fs.readFileSync(path.resolve(process.cwd(), 'core/SelfEditor.js'), 'utf8')).count).toBe(0);
    });
});
