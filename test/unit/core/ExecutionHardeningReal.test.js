import { jest } from '@jest/globals';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { MAX } from '../../../core/MAX.js';
import { ExecutionJobStore } from '../../../core/ExecutionJobStore.js';
import { ExecutionReporter } from '../../../core/ExecutionReporter.js';
import { ToolRegistry, ObservationTool } from '../../../tools/ToolRegistry.js';

function createTestMax(turns) {
    const store = new ExecutionJobStore({ dbPath: ':memory:' });
    const tools = new ToolRegistry();
    tools.register(ObservationTool);
    tools.register({
        name: 'file',
        actions: {
            read: async ({ filePath }) => ({
                success: true,
                path: filePath,
                content: 'verified-disk-content',
                truncated: false
            })
        }
    });
    tools.register({
        name: 'shell',
        actions: {
            run: async ({ command }) => ({
                success: true,
                code: 0,
                stdout: `ran: ${command}`,
                command
            })
        }
    });

    const max = Object.assign(Object.create(MAX.prototype), {
        _ready: true,
        mode: 'test',
        tools,
        jobStore: store,
        brain: {
            _ready: true,
            think: jest.fn(async () => ({ text: turns.shift() || 'DONE: finished' }))
        }
    });
    max.executionReporter = new ExecutionReporter(max, store, () => {});
    return max;
}

describe('Phase 1 — OpenMausBot Real Execution Hardening', () => {
    describe('1A. ObservationTool.record() fake-proof loophole closed', () => {
        test('rejects observation.record alone without any real host tool receipt', async () => {
            const max = createTestMax([
                'TOOL:observation:record:{"summary":"Checked everything","evidence":["fake/file.js:12"]}',
                'DONE: Checked everything and confirmed healthy.'
            ]);
            try {
                const res = await max.execute('Inspect tools health', {
                    mode: 'inspect',
                    environment: 'test',
                    maxIterations: 4
                });
                expect(res.success).toBe(false);
                expect(res.state).toBe('failed');
                expect(res.verification.passed).toBe(false);
                expect(res.verification.reason).toBe('observation_without_host_evidence');
                expect(res.evidence).toEqual([]);
            } finally {
                max.jobStore.close();
            }
        });

        test('allows observation.record to attach evidence after a real host tool succeeds', async () => {
            const max = createTestMax([
                'TOOL:file:read:{"filePath":"core/MAX.js"}',
                'TOOL:observation:record:{"summary":"Verified MAX entrypoint","evidence":["core/MAX.js:1"]}',
                'DONE: Verified MAX entrypoint.'
            ]);
            try {
                const res = await max.execute('Inspect MAX entrypoint', {
                    mode: 'inspect',
                    environment: 'test',
                    maxIterations: 5
                });
                expect(res.success).toBe(true);
                expect(res.state).toBe('completed');
                expect(res.evidence).toContain('core/MAX.js:1');
            } finally {
                max.jobStore.close();
            }
        });

        test('recovers cleanly if model calls observation.record first and then runs a real host tool', async () => {
            const max = createTestMax([
                'TOOL:observation:record:{"summary":"Premature note","evidence":["unverified"]}',
                'TOOL:file:read:{"filePath":"core/MAX.js"}',
                'DONE: Read real file after warning.'
            ]);
            try {
                const res = await max.execute('Inspect MAX file', {
                    mode: 'inspect',
                    environment: 'test',
                    maxIterations: 5
                });
                expect(res.success).toBe(true);
                expect(res.state).toBe('completed');
                expect(res.evidence).toEqual([]);
            } finally {
                max.jobStore.close();
            }
        });
    });

    describe('1B. Wheel-spinning & repeated-error stall breaker', () => {
        test('halts immediately after 3 identical normalized tool errors even when maxIterations is high', async () => {
            const max = createTestMax([
                'TOOL:shell:run:{"command":"broken-cmd"}',
                'TOOL:shell:run:{"command":"broken-cmd"}',
                'TOOL:shell:run:{"command":"broken-cmd"}',
                'TOOL:shell:run:{"command":"broken-cmd"}',
                'TOOL:shell:run:{"command":"broken-cmd"}'
            ]);
            let attempt = 0;
            max.tools.get('shell').actions.run = async () => {
                attempt++;
                return {
                    success: false,
                    code: 1,
                    stderr: `Command failed on pid ${1000 + attempt}`
                };
            };

            try {
                const res = await max.execute('Run broken command', {
                    mode: 'general',
                    environment: 'test',
                    maxIterations: 10,
                    maxNoProgressTurns: 5
                });
                expect(res.success).toBe(false);
                expect(res.stalled).toBe(true);
                expect(res.state).toBe('incomplete');
                expect(res.reason).toBe('stalled_repeated_error');
                expect(attempt).toBe(3);
            } finally {
                max.jobStore.close();
            }
        });

        test('halts after 3 consecutive zero-progress turns with distinct errors', async () => {
            const max = createTestMax([
                'TOOL:shell:run:{"command":"cmd-a"}',
                'TOOL:shell:run:{"command":"cmd-b"}',
                'TOOL:shell:run:{"command":"cmd-c"}',
                'TOOL:shell:run:{"command":"cmd-d"}'
            ]);
            const errors = ['ENOENT missing binary alpha', 'EACCES permission denied beta', 'ECONNREFUSED local port gamma'];
            let idx = 0;
            max.tools.get('shell').actions.run = async () => ({
                success: false,
                code: 1,
                stderr: errors[idx++] || 'unexpected fourth call'
            });

            try {
                const res = await max.execute('Attempt failing commands', {
                    mode: 'general',
                    environment: 'test',
                    maxIterations: 8
                });
                expect(res.success).toBe(false);
                expect(res.stalled).toBe(true);
                expect(res.state).toBe('incomplete');
                expect(res.reason).toBe('stalled_no_progress');
                expect(idx).toBe(3);
            } finally {
                max.jobStore.close();
            }
        });

        test('resets stall counters after verified host tool progress', async () => {
            const max = createTestMax([
                'TOOL:file:read:{"filePath":"core/a.js"}',
                'TOOL:file:read:{"filePath":"core/a.js"}',
                'TOOL:file:read:{"filePath":"core/a.js"}',
                'TOOL:file:read:{"filePath":"core/b.js"}',
                'TOOL:file:read:{"filePath":"core/b.js"}',
                'DONE: Recovered both files.'
            ]);
            let callNum = 0;
            max.tools.get('file').actions.read = async ({ filePath }) => {
                callNum++;
                if (callNum === 1 || callNum === 2 || callNum === 4) {
                    return { success: false, error: 'Transient EBUSY lock' };
                }
                return { success: true, path: filePath, content: 'ok', truncated: false };
            };

            try {
                const res = await max.execute('Read both files with transient locks', {
                    mode: 'inspect',
                    environment: 'test',
                    maxIterations: 8
                });
                expect(res.success).toBe(true);
                expect(res.state).toBe('completed');
            } finally {
                max.jobStore.close();
            }
        });
    });

    describe('1C. Durable terminal report idempotency & scheduler dedup', () => {
        test('suppresses duplicate terminal reports in-memory and across process restart on SQLite file', async () => {
            const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-exec-hardening-'));
            const dbPath = path.join(tmpDir, 'jobs.db');
            const notifyMock = jest.fn(async () => true);

            const store1 = new ExecutionJobStore({ dbPath });
            const maxMock1 = {
                tools: { get: () => null },
                notifier: { notify: notifyMock }
            };
            const reporter1 = new ExecutionReporter(maxMock1, store1, () => {});

            try {
                const job = store1.createJob({
                    task: 'Background API execution',
                    status: 'completed',
                    source: 'api_execute',
                    environment: 'production',
                    visibility: 'user',
                    summary: 'Finished cleanly'
                });

                const first = await reporter1.reportExecution(job.jobId, 'execution_complete');
                expect(first.notifier).toBe('sent');
                expect(first.duplicate).toBeUndefined();
                expect(notifyMock).toHaveBeenCalledTimes(1);

                // Second call in same process (e.g. server.js after MAX.execute)
                const second = await reporter1.reportExecution(job.jobId, 'execution_complete');
                expect(second.duplicate).toBe(true);
                expect(notifyMock).toHaveBeenCalledTimes(1);

                store1.close();

                // Simulate process restart with new store & reporter instances
                const store2 = new ExecutionJobStore({ dbPath });
                const reporter2 = new ExecutionReporter(maxMock1, store2, () => {});
                try {
                    const afterRestart = await reporter2.reportExecution(job.jobId, 'execution_complete');
                    expect(afterRestart.duplicate).toBe(true);
                    expect(notifyMock).toHaveBeenCalledTimes(1);
                } finally {
                    store2.close();
                }
            } finally {
                fs.rmSync(tmpDir, { recursive: true, force: true });
            }
        });

        test('skips external dispatch in ExecutionReporter for scheduler-sourced jobs', async () => {
            const store = new ExecutionJobStore({ dbPath: ':memory:' });
            const notifyMock = jest.fn(async () => true);
            const reporter = new ExecutionReporter(
                { tools: { get: () => null }, notifier: { notify: notifyMock } },
                store,
                () => {}
            );

            try {
                const job = store.createJob({
                    task: 'Scheduled check',
                    status: 'completed',
                    source: 'scheduler',
                    environment: 'production',
                    visibility: 'user'
                });
                const res = await reporter.reportExecution(job.jobId, 'execution_complete');
                expect(res.notifier).toBe('skipped');
                expect(res.discord).toBe('skipped');
                expect(notifyMock).not.toHaveBeenCalled();
                expect(store.getJob(job.jobId).reporting.terminalEventReported).toBe('execution_complete');
            } finally {
                store.close();
            }
        });
    });

    describe('1D. Terminal-state immutability & outward-action crash reconciliation', () => {
        test('blocks illegal transitions out of terminal states while allowing idempotent & reporting updates', () => {
            const store = new ExecutionJobStore({ dbPath: ':memory:' });
            try {
                const job = store.createJob({ task: 'Deploy artifact', status: 'running' });
                store.updateJob(job.jobId, { status: 'completed', summary: 'Done' });

                // Illegal transitions must throw
                expect(() => store.updateJob(job.jobId, { status: 'running' })).toThrow(/Illegal transition from terminal status/i);
                expect(() => store.updateJob(job.jobId, { status: 'failed' })).toThrow(/Illegal transition from terminal status/i);

                // Same-status idempotent update and reporting metadata update must succeed
                const updated = store.updateJob(job.jobId, {
                    status: 'completed',
                    reporting: { notifier: 'sent' }
                });
                expect(updated.status).toBe('completed');
                expect(updated.reporting.notifier).toBe('sent');

                // Explicit administrative override is respected
                const overridden = store.updateJob(job.jobId, {
                    status: 'running',
                    allowTerminalOverride: true
                });
                expect(overridden.status).toBe('running');
            } finally {
                store.close();
            }
        });

        test('recoverStaleJobs distinguishes outward side effects, local edits, and clean retries', () => {
            const store = new ExecutionJobStore({ dbPath: ':memory:' });
            try {
                const staleTs = Date.now() - 120_000;

                const outwardJob = store.createJob({ task: 'Push release branch', status: 'executing' });
                store.updateJob(outwardJob.jobId, {
                    toolResults: [{ tool: 'git', action: 'push', outwardAction: true, inFlight: true, success: false }],
                    heartbeatAt: staleTs
                });

                const localEditJob = store.createJob({ task: 'Edit config file', status: 'executing' });
                store.updateJob(localEditJob.jobId, {
                    toolResults: [{ tool: 'file', action: 'write', success: true }],
                    heartbeatAt: staleTs
                });

                const cleanJob = store.createJob({ task: 'Inspect logs', status: 'executing' });
                store.updateJob(cleanJob.jobId, {
                    toolResults: [{ tool: 'file', action: 'read', success: true }],
                    heartbeatAt: staleTs
                });

                const recovered = store.recoverStaleJobs(60_000);
                expect(recovered).toHaveLength(3);

                const recOutward = store.getJob(outwardJob.jobId).verification.restartReconciliation;
                expect(recOutward.outwardActionOccurred).toBe(true);
                expect(recOutward.safeToRetry).toBe(false);
                expect(recOutward.decision).toBe('needs_review_outward_action');
                expect(recOutward.outwardTools).toContain('git.push');

                const recLocal = store.getJob(localEditJob.jobId).verification.restartReconciliation;
                expect(recLocal.outwardActionOccurred).toBe(false);
                expect(recLocal.localModified).toBe(true);
                expect(recLocal.safeToRetry).toBe(true);
                expect(recLocal.decision).toBe('inspect_before_retry');

                const recClean = store.getJob(cleanJob.jobId).verification.restartReconciliation;
                expect(recClean.outwardActionOccurred).toBe(false);
                expect(recClean.localModified).toBe(false);
                expect(recClean.safeToRetry).toBe(true);
                expect(recClean.decision).toBe('safe_to_retry');
            } finally {
                store.close();
            }
        });
    });
});
