import { describe, it, expect } from '@jest/globals';
import { executeDiscordOperatorCommand, isAuthorizedDiscordOperator } from '../../../tools/DiscordTool.js';
import { DiscordUIFactory } from '../../../core/DiscordUIFactory.js';

describe('DiscordSlashBridge Operator Commands', () => {
    const mockMax = {
        clusterRole: 'coordinator',
        nodeId: 'max-test',
        economics: { getTodaySpend: () => 0.50, dailyBudget: 5.00 },
        agentManager: {
            factory: {
                createAndDeploy: async ({ role, task }) => ({
                    name: 'test-agent',
                    role,
                    task,
                    tools: ['file', 'web'],
                    dataDir: '.max/agents/test-agent',
                    getStatus: () => ({
                        name: 'test-agent',
                        role,
                        task,
                        status: 'running',
                        tools: ['file', 'web'],
                        dataDir: '.max/agents/test-agent'
                    })
                })
            }
        },
        modelTrainer: {
            checkAndTriggerDistillation: async ({ minSamples, force }) => ({
                qualified: true,
                triggered: false,
                sampleCount: 42,
                minSamples: 50,
                status: 'dry_run',
                env: { cudaAvailable: true, ollamaAvailable: true }
            })
        },
        tools: {
            execute: async (tool, action, params) => {
                if (tool === 'warp' && action === 'run') {
                    return {
                        success: true,
                        workflow: params.name,
                        executedSteps: 2,
                        summary: 'Workflow finished successfully'
                    };
                }
                if (tool === 'warp' && action === 'list') {
                    return {
                        success: true,
                        count: 1,
                        workflows: [{ name: 'git-clean' }]
                    };
                }
                return { success: false, error: 'Unknown tool action' };
            }
        }
    };

    it('identifies authorized Discord operators correctly', () => {
        expect(isAuthorizedDiscordOperator('274247282096865282')).toBe(true);
        expect(isAuthorizedDiscordOperator('111111111111111111', { discord: { allowedDmUserIds: ['111111111111111111'] } })).toBe(true);
        expect(isAuthorizedDiscordOperator('999999999999999999', { discord: { allowedDmUserIds: [] } })).toBe(false);
    });

    it('dispatches /status command and renders status embed', async () => {
        const res = await executeDiscordOperatorCommand({
            commandContent: '/status',
            isOperator: true,
            maxInstance: mockMax
        });

        expect(res.handled).toBe(true);
        expect(res.embeds).toBeDefined();
        expect(res.embeds[0].data.title).toContain('MAX Sovereign Cluster Status');
    });

    it('dispatches /build-agent command and spawns autonomous child agent', async () => {
        const res = await executeDiscordOperatorCommand({
            commandContent: '/build-agent security-auditor Inspect JWT validation routines',
            isOperator: true,
            maxInstance: mockMax
        });

        expect(res.handled).toBe(true);
        expect(res.embeds).toBeDefined();
        expect(res.embeds[0].data.title).toContain('Autonomous Child Agent Deployed');
        expect(res.embeds[0].data.description).toContain('security-auditor');
    });

    it('dispatches /distill command and checks neural distillation qualification', async () => {
        const res = await executeDiscordOperatorCommand({
            commandContent: '/distill force',
            isOperator: true,
            maxInstance: mockMax
        });

        expect(res.handled).toBe(true);
        expect(res.embeds).toBeDefined();
        expect(res.embeds[0].data.title).toContain('Neural Distillation');
    });

    it('dispatches /warp workflows run command', async () => {
        const res = await executeDiscordOperatorCommand({
            commandContent: '/warp run git-clean',
            isOperator: true,
            maxInstance: mockMax
        });

        expect(res.handled).toBe(true);
        expect(res.embeds).toBeDefined();
        expect(res.embeds[0].data.title).toContain('NexusDrive Workflow');
    });

    it('blocks non-operator from deploying child agents or executing workflows', async () => {
        const resBuild = await executeDiscordOperatorCommand({
            commandContent: '/build-agent hacker scan target',
            isOperator: false,
            maxInstance: mockMax
        });
        expect(resBuild.handled).toBe(true);
        expect(resBuild.content).toContain('Only a configured MAX operator');

        const resWarp = await executeDiscordOperatorCommand({
            commandContent: '/warp run nukedir',
            isOperator: false,
            maxInstance: mockMax
        });
        expect(resWarp.handled).toBe(true);
        expect(resWarp.content).toContain('Only a configured MAX operator');
    });

    it('dispatches /rsi radar command and generates live signal embed', async () => {
        const originalFetch = global.fetch;
        global.fetch = async () => ({
            json: async () => ({
                code: '0',
                data: Array.from({ length: 30 }, (_, i) => [
                    1700000000000 + i * 3600000,
                    '100', '105', '95', String(100 + (i % 2 === 0 ? 2 : -2)), '500'
                ])
            })
        });

        try {
            const res = await executeDiscordOperatorCommand({
                commandContent: '/rsi SOL 1H',
                isOperator: true,
                maxInstance: mockMax
            });

            expect(res.handled).toBe(true);
            expect(res.embeds).toBeDefined();
            expect(res.embeds[0].data.title).toContain('Market Radar');
        } finally {
            global.fetch = originalFetch;
        }
    });

    it('ignores unrecognized non-command messages', async () => {
        const res = await executeDiscordOperatorCommand({
            commandContent: 'Hey Max how are you doing today?',
            isOperator: true,
            maxInstance: mockMax
        });
        expect(res.handled).toBe(false);
    });
});
