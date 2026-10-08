import os from 'os';
import path from 'path';
import fs from 'fs';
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
});
