import { StatusResolver } from '../../../core/StatusResolver.js';

describe('StatusResolver Unit Tests', () => {
    let resolver;
    let mockJobStore;
    let mockSomaBridge;

    beforeEach(() => {
        mockJobStore = {
            getJob: (id) => {
                if (id === 'test_job_audit') {
                    return { job_id: id, status: 'executing', environment: 'test', visibility: 'internal' };
                }
                if (id === 'prod_job_active') {
                    return { job_id: id, status: 'executing', environment: 'production', heartbeat_at: Date.now() - 5000, currentStep: 'file.patch' };
                }
                return null;
            },
            listActiveUserJobs: () => [
                { job_id: 'prod_job_active', task: 'Implement status resolver', status: 'executing', currentStep: 'file.patch' }
            ],
            listActive: () => []
        };

        mockSomaBridge = {
            available: false,
            queryExecutionStatus: async () => ({
                status: 'online',
                executionConfirmed: false,
                evidence: []
            })
        };

        resolver = new StatusResolver({
            jobStore: mockJobStore,
            somaBridge: mockSomaBridge
        });
    });

    describe('Decoupled Health vs Execution (SOMA)', () => {
        it('reports online but executionConfirmed=false when SOMA has no active executing job', async () => {
            const res = await resolver.resolveStatus({ targetAgent: 'SOMA' });
            expect(res.targetAgent).toBe('SOMA');
            expect(res.status).toBe('online');
            expect(res.executionConfirmed).toBe(false);
            expect(res.responseText).toContain('SOMA is online, but I cannot confirm that she is executing this task');
        });

        it('reports executionConfirmed=true when SOMA bridge verifies real execution', async () => {
            mockSomaBridge.queryExecutionStatus = async () => ({
                status: 'executing',
                executionConfirmed: true,
                jobId: 'soma_goal_789',
                currentStep: 'core.analyze',
                heartbeatAgeMs: 4000,
                evidence: [{ tool: 'code.search', success: true }]
            });

            const res = await resolver.resolveStatus({ targetAgent: 'SOMA', taskQuery: 'core.analyze' });
            expect(res.targetAgent).toBe('SOMA');
            expect(res.executionConfirmed).toBe(true);
            expect(res.targetJob).toBe('soma_goal_789');
            expect(res.responseText).toContain('Yes. SOMA is executing job soma_goal_789');
        });
    });

    describe('MAX Target Resolution & Test Job Isolation', () => {
        it('resolves MAX target without confusing with SOMA', async () => {
            const res = await resolver.resolveStatus({ targetAgent: 'MAX' });
            expect(res.targetAgent).toBe('MAX');
            expect(res.executionConfirmed).toBe(true);
            expect(res.responseText).toContain('MAX is actively working on: Implement status resolver');
        });

        it('strictly rejects test/audit jobs from active production status', async () => {
            const res = await resolver.resolveStatus({ targetAgent: 'MAX', targetJob: 'test_job_audit' });
            expect(res.status).toBe('test_audit');
            expect(res.executionConfirmed).toBe(false);
            expect(res.responseText).toContain('internal test task and not active production work');
        });
    });

    describe('Real Inter-Agent Messaging Receipts', () => {
        it('returns explicit un-sent notice when physical bridge is unavailable', async () => {
            mockSomaBridge.available = false;
            const res = await resolver.sendInterAgentMessage({
                from: 'MAX',
                to: 'SOMA',
                content: 'Sync schema'
            });

            expect(res.success).toBe(false);
            expect(res.receipt.deliveryStatus).toBe('failed');
            expect(res.message).toContain('No actual inter-agent message was sent');
        });

        it('creates verified delivery receipt when physical bridge is online', async () => {
            mockSomaBridge.available = true;
            const res = await resolver.sendInterAgentMessage({
                from: 'MAX',
                to: 'SOMA',
                content: 'Sync schema'
            });

            expect(res.success).toBe(true);
            expect(res.receipt.deliveryStatus).toBe('delivered');
            expect(res.receipt.deliveredAt).toBeGreaterThan(0);
        });
    });
});
