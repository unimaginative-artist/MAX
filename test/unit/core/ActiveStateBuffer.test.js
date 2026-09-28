import { ActiveStateBuffer } from '../../../core/ActiveStateBuffer.js';

describe('ActiveStateBuffer Unit Tests', () => {
    let buffer;

    beforeEach(() => {
        buffer = new ActiveStateBuffer({ ttlMs: 1000 }); // 1 second TTL for tests
    });

    describe('Task Lifecycle & Event Ingestion', () => {
        it('records task creation and execution', () => {
            buffer.recordTaskCreated({
                jobId: 'job_test_1',
                task: 'Inspect system mesh',
                environment: 'production',
                visibility: 'user'
            });

            expect(buffer.activeTasks.has('job_test_1')).toBe(true);
            const task = buffer.activeTasks.get('job_test_1');
            expect(task.status).toBe('queued');
            expect(task.isTest).toBe(false);

            buffer.recordTaskStarted({ jobId: 'job_test_1', step: 'file.read' });
            expect(task.status).toBe('executing');
            expect(task.currentStep).toBe('file.read');
        });

        it('records tool receipts and tracks failures without hidden reasoning', () => {
            buffer.recordTaskCreated({ jobId: 'job_test_2', task: 'Run build' });
            buffer.recordToolCompleted({
                jobId: 'job_test_2',
                tool: 'shell',
                action: 'run',
                success: false,
                error: 'Exit code 1'
            });

            expect(buffer.lastFailures.length).toBe(1);
            expect(buffer.lastFailures[0].error).toContain('Exit code 1');
            expect(buffer.lastFailures[0]).not.toHaveProperty('reasoning');
            expect(buffer.lastFailures[0]).not.toHaveProperty('thinking');
        });

        it('records task completion and sets short retention window', () => {
            buffer.recordTaskCreated({ jobId: 'job_test_3', task: 'Deploy' });
            buffer.recordTaskCompleted({ jobId: 'job_test_3', summary: 'Deployed safely' });

            const task = buffer.activeTasks.get('job_test_3');
            expect(task.status).toBe('completed');
            expect(task.summary).toBe('Deployed safely');
        });
    });

    describe('Test Job Isolation', () => {
        it('strictly isolates test/audit tasks from user-facing context', () => {
            buffer.recordTaskCreated({
                jobId: 'audit_test_1',
                task: 'Run infinite reasoning audit task',
                environment: 'test',
                visibility: 'internal'
            });

            buffer.recordTaskCreated({
                jobId: 'prod_job_1',
                task: 'Refactor cluster bridge',
                environment: 'production',
                visibility: 'user'
            });
            buffer.recordTaskStarted({ jobId: 'prod_job_1', step: 'file.search' });

            const casualContext = buffer.getRelevantContext({ isCasual: true });
            expect(casualContext).toContain('Refactor cluster bridge');
            expect(casualContext).not.toContain('infinite reasoning');

            const statusContext = buffer.getRelevantContext({ isStatus: true });
            expect(statusContext).toContain('prod_job_1');
            expect(statusContext).not.toContain('audit_test_1');
        });
    });

    describe('Stale Task Expiration (TTL)', () => {
        it('prunes expired tasks after TTL', async () => {
            buffer.recordTaskCreated({ jobId: 'expiring_job', task: 'Temporary task' });
            expect(buffer.activeTasks.has('expiring_job')).toBe(true);

            // Wait 1.1s for TTL to expire
            await new Promise(r => setTimeout(r, 1100));
            buffer.pruneStale();

            expect(buffer.activeTasks.has('expiring_job')).toBe(false);
        });
    });

    describe('Relevance Filtering', () => {
        it('builds coding context with latest tool receipts and failures', () => {
            buffer.recordTaskCreated({ jobId: 'code_job', task: 'Fix parser bug' });
            buffer.recordTaskStarted({ jobId: 'code_job', step: 'file.patch' });
            buffer.recordToolCompleted({
                jobId: 'code_job',
                tool: 'file',
                action: 'patch',
                success: true,
                summary: 'Applied surgical patch'
            });

            const codingCtx = buffer.getRelevantContext({ isCoding: true });
            expect(codingCtx).toContain('Current Coding Task: [code_job] Fix parser bug');
            expect(codingCtx).toContain('Current Step: file.patch');
            expect(codingCtx).toContain('Latest Tool Receipt: file.patch → SUCCESS');
        });

        it('builds target SOMA context with decoupled health instruction', () => {
            buffer.updateHealth('soma', 'online', { reachable: true, activeGoalsCount: 0 });
            const somaCtx = buffer.getRelevantContext({ targetAgent: 'SOMA' });

            expect(somaCtx).toContain('Target: SOMA');
            expect(somaCtx).toContain('online (HTTP 200)');
            expect(somaCtx).toContain('Execution Grounding: idle (0 active goals)');
            expect(somaCtx).toContain('reachability does NOT prove execution');
        });
    });
});
