import os from 'os';
import path from 'path';
import fs from 'fs';
import { jest } from '@jest/globals';
import { AgentFactory } from '../../../core/AgentFactory.js';
import { AgentManager } from '../../../core/AgentManager.js';

describe('AgentFactory & ChildAgent Suite', () => {
    let tempDir;
    let factory;
    let mockMax;

    beforeEach(() => {
        tempDir = path.join(os.tmpdir(), `max_factory_test_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
        fs.mkdirSync(tempDir, { recursive: true });

        const emittedCalls = [];
        mockMax = {
            profile: { getName: () => 'TestBarry' },
            economics: { getBudgetStatus: () => ({ cap: 0.5, used: 0.0 }) },
            emit: (event, payload) => emittedCalls.push({ event, payload }),
            _emittedCalls: emittedCalls
        };

        factory = new AgentFactory(mockMax, { baseDir: tempDir });
    });

    afterEach(() => {
        try {
            fs.rmSync(tempDir, { recursive: true, force: true });
        } catch {}
    });

    afterAll(async () => {
        try {
            const { Embedder } = await import('../../../memory/Embedder.js');
            Embedder.terminate();
        } catch {}
    });

    test('synthesizes clean blueprints with valid defaults and sanitization', () => {
        const bp = factory.synthesizeBlueprint({
            name: 'Code Reviewer #1',
            role: 'Security & Static Analysis',
            goal: 'Audit repository for hardcoded secrets',
            tools: ['file', 'git'],
            modelTier: 'fast'
        });

        expect(bp.name).toBe('Code_Reviewer__1');
        expect(bp.role).toBe('Security & Static Analysis');
        expect(bp.tools).toEqual(['file', 'git']);
        expect(bp.modelTier).toBe('fast');
        expect(bp.maxActiveGoals).toBe(5);
    });

    test('rejects blueprint synthesis when name is invalid or missing', () => {
        expect(() => factory.synthesizeBlueprint({ name: '' })).toThrow(/requires a valid name/i);
        expect(() => factory.synthesizeBlueprint({ name: null })).toThrow(/requires a valid name/i);
    });

    test('creates, verifies, and initializes a scoped child agent', async () => {
        const bp = factory.synthesizeBlueprint({
            name: 'ScoutAgent',
            role: 'Web & File Researcher',
            goal: 'Inspect project dependencies',
            tools: ['file', 'web'],
            modelTier: 'fast'
        });

        const agent = await factory.createAgent(bp);
        expect(agent._ready).toBe(true);
        expect(agent.name).toBe('ScoutAgent');
        expect(agent.role).toBe('Web & File Researcher');

        const verification = await factory.verifyAgent(agent);
        expect(verification.success).toBe(true);
        expect(verification.tools).toContain('file');
        expect(verification.tools).toContain('web');

        // Check that initial goal was queued
        const activeGoals = agent.goals.listActive();
        expect(activeGoals.length).toBeGreaterThanOrEqual(1);
        expect(activeGoals[0].title).toBe('Inspect project dependencies');

        // Check reporting mechanism
        agent.say('Inspection complete', 'test_runner');
        expect(mockMax._emittedCalls).toContainEqual(expect.objectContaining({
            event: 'child_agent_message',
            payload: expect.objectContaining({
                from: 'ScoutAgent',
                text: 'Inspection complete'
            })
        }));

        await agent.shutdown();
        expect(agent._ready).toBe(false);
    });

    test('AgentManager deploys, tracks, and manages child agents via AgentFactory', async () => {
        const manager = new AgentManager(mockMax);
        manager.factory = factory; // Redirect to temp directory

        const deployed = await manager.createAndDeploy({
            name: 'AuditMicroAgent',
            role: 'Code Quality Inspector',
            tools: ['file']
        });

        expect(deployed).toBeDefined();
        expect(manager.get('AuditMicroAgent')).toBe(deployed);

        const status = manager.getStatus();
        expect(status.activeCount).toBe(1);
        expect(status.agents[0].name).toBe('AuditMicroAgent');

        const blueprints = manager.listBlueprints();
        expect(blueprints.some(b => b.name === 'AuditMicroAgent')).toBe(true);

        const shutdownOk = await manager.shutdown('AuditMicroAgent');
        expect(shutdownOk).toBe(true);
        expect(manager.getStatus().activeCount).toBe(0);
    });

    test('ChildAgent executes autonomous task with iterative think-and-act steps', async () => {
        const bp = factory.synthesizeBlueprint({
            name: 'TaskWorker',
            role: 'Specialized Worker',
            tools: ['file']
        });

        const agent = await factory.createAgent(bp);
        
        // Mock brain think response
        agent.brain = {
            think: jest.fn().mockResolvedValue({
                text: 'FINAL_ANSWER: Task completed successfully with zero defects.'
            }),
            getStatus: () => ({ model: 'mock-model' })
        };

        const res = await agent.executeTask('Inspect and optimize the cache configuration');
        expect(res.success).toBe(true);
        expect(res.agent).toBe('TaskWorker');
        expect(res.role).toBe('Specialized Worker');
        expect(res.summary).toContain('Task completed successfully with zero defects.');
        expect(res.metrics.steps).toBe(1);

        await agent.shutdown();
    });

    test('ChildAgent executes task within CandidateSandbox without disk leakage', async () => {
        const bp = factory.synthesizeBlueprint({
            name: 'SandboxCoder',
            role: 'Sandbox Code Specialist',
            tools: ['file', 'shell']
        });

        const agent = await factory.createAgent(bp);

        agent.brain = {
            think: jest.fn().mockResolvedValue({
                text: 'FINAL_ANSWER: Sandbox operations executed cleanly.'
            }),
            getStatus: () => ({ model: 'mock-model' })
        };

        const mockSandboxDir = path.join(tempDir, 'sandbox-worktree');
        fs.mkdirSync(mockSandboxDir, { recursive: true });

        const mockSandboxMgr = {
            create: jest.fn().mockResolvedValue({
                id: 'sb-test-123',
                dir: mockSandboxDir
            }),
            destroy: jest.fn().mockResolvedValue(true)
        };

        const res = await agent.executeInSandbox('Compile test binary in isolated worktree', {
            sandboxManager: mockSandboxMgr
        });

        expect(res.success).toBe(true);
        expect(res.sandboxed).toBe(true);
        expect(res.sandboxDir).toBe(mockSandboxDir);
        expect(mockSandboxMgr.create).toHaveBeenCalledWith(expect.stringContaining('agent-SandboxCoder'));
        expect(mockSandboxMgr.destroy).toHaveBeenCalledWith('sb-test-123');

        await agent.shutdown();
    });

    test('AgentFactory decomposes high-level prompt into a cooperative team based on domain intent', async () => {
        // Coding prompt
        const codeTeam = await factory.decomposeTaskToTeam('Refactor database connection pool and patch memory leak');
        expect(codeTeam.length).toBe(3);
        expect(codeTeam.some(m => m.role.includes('Explorer'))).toBe(true);
        expect(codeTeam.some(m => m.role.includes('Implementation'))).toBe(true);
        expect(codeTeam.some(m => m.role.includes('Auditor') || m.role.includes('Verifier'))).toBe(true);

        // Audit prompt
        const testTeam = await factory.decomposeTaskToTeam('Audit and verify unit test regression coverage');
        expect(testTeam.length).toBe(2);
        expect(testTeam.some(m => m.role.includes('Inspector'))).toBe(true);
        expect(testTeam.some(m => m.role.includes('Assertion Runner'))).toBe(true);

        // Research prompt
        const researchTeam = await factory.decomposeTaskToTeam('Research high frequency DEX arbitrage protocols');
        expect(researchTeam.length).toBe(2);
        expect(researchTeam.some(m => m.role.includes('Harvester'))).toBe(true);
        expect(researchTeam.some(m => m.role.includes('Synthesis'))).toBe(true);
    });

    test('AgentManager executes task with multi-agent squad and accumulates findings', async () => {
        const manager = new AgentManager(mockMax);
        manager.factory = factory;

        const customTeamSpecs = [
            {
                name: 'ScoutBot',
                role: 'Reconnaissance Scout',
                goal: 'Scan for missing modules',
                tools: ['file']
            },
            {
                name: 'PatchBot',
                role: 'Patch Engineer',
                goal: 'Apply module updates',
                tools: ['file']
            }
        ];

        // Override factory createAgent to hook mock brain
        const origCreate = factory.createAgent.bind(factory);
        factory.createAgent = async (blueprint, options) => {
            const agent = await origCreate(blueprint, options);
            agent.brain = {
                think: jest.fn().mockImplementation(async (conv) => {
                    return {
                        text: `FINAL_ANSWER: Completed subtask for ${agent.name} (${agent.role}).`
                    };
                }),
                getStatus: () => ({ model: 'mock-model' })
            };
            return agent;
        };

        const report = await manager.executeTaskWithTeam('Upgrade system dependencies', {
            teamSpecs: customTeamSpecs,
            autoCleanup: true
        });

        expect(report.success).toBe(true);
        expect(report.teamSize).toBe(2);
        expect(report.results.length).toBe(2);
        expect(report.results[0].name).toBe('ScoutBot');
        expect(report.results[1].name).toBe('PatchBot');
        expect(report.accumulatedContext).toContain('Completed subtask for ScoutBot');
        expect(report.accumulatedContext).toContain('Completed subtask for PatchBot');
        expect(report.finalSummary).toContain('Completed subtask for PatchBot');
    });
});
