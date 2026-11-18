import { jest } from '@jest/globals';
import { HealthMonitor } from '../../../core/HealthMonitor.js';
import { AutonomousAgencyEngine } from '../../../core/AutonomousAgencyEngine.js';
import { VerifiedKnowledge } from '../../../core/VerifiedKnowledge.js';
import { KnowledgeTool } from '../../../tools/KnowledgeTool.js';
import { BacktestEngine } from '../../../core/quant/BacktestEngine.js';

describe('ArchitectureWiring (Phase 2 Gap Remediation)', () => {
    test('HealthMonitor imports cleanly via ESM, registers components, and computes dashboard score', async () => {
        const monitor = new HealthMonitor(null);
        monitor.registerComponent('brain', async () => ({ healthy: true, metrics: { fast: true } }));
        monitor.registerComponent('soma', async () => ({ healthy: false, reason: 'offline_test' }));

        await monitor.runChecks();
        const dash = monitor.getDashboard();

        expect(dash.healthScore).toBe(50);
        expect(dash.components).toHaveLength(2);
        expect(dash.components.find(c => c.name === 'brain').status).toBe('healthy');
        expect(dash.components.find(c => c.name === 'soma').status).toBe('degraded');
    });

    test('KnowledgeTool exposes verify, verified, and retract actions backed by VerifiedKnowledge', async () => {
        const vk = new VerifiedKnowledge();
        // Avoid writing to disk during isolated unit test
        vk.save = jest.fn();

        const tool = KnowledgeTool({ verifiedKnowledge: vk });
        const added = await tool.actions.verify({ key: 'test.fact.key', fact: 'MAX is wired', source: 'unit-test' });
        expect(added.success).toBe(true);

        const listRes = await tool.actions.verified();
        expect(listRes.success).toBe(true);
        expect(listRes.facts.some(f => f.key === 'test.fact.key' && f.fact === 'MAX is wired')).toBe(true);

        const retracted = await tool.actions.retract({ key: 'test.fact.key' });
        expect(retracted.success).toBe(true);
        expect(retracted.existed).toBe(true);
    });

    test('AutonomousAgencyEngine._evaluateConsensus uses SecurityCouncil + supervisor instead of hardcoded constants', async () => {
        const mockSecurity = {
            review: jest.fn(async (code) => ({
                safe: !code.includes('rm -rf /'),
                issues: code.includes('rm -rf /') ? [{ issue: 'destructive shell command' }] : []
            }))
        };
        const mockSupervisor = {
            validateSyntax: jest.fn((code) => ({ valid: !code.includes('syntax{{error') }))
        };

        const engine = new AutonomousAgencyEngine({ security: mockSecurity, supervisor: mockSupervisor });

        const passEval = await engine._evaluateConsensus({ type: 'code_edit', target: 'core/Test.js', code: 'export const x = 1;' });
        expect(passEval.approved).toBe(true);
        expect(passEval.secSafe).toBe(true);
        expect(passEval.syntaxValid).toBe(true);

        const blockedEval = await engine._evaluateConsensus({ type: 'code_edit', target: 'core/Test.js', code: 'rm -rf /' });
        expect(blockedEval.approved).toBe(false);
        expect(blockedEval.secSafe).toBe(false);
        expect(mockSecurity.review).toHaveBeenCalledTimes(2);
    });

    test('BacktestEngine evaluates rsi_divergence strategy on 60+ synthetic candles', () => {
        const candles = Array.from({ length: 80 }, (_, idx) => {
            const wave = Math.sin(idx / 5) * 4;
            const close = 100 + wave;
            return {
                timestamp: 1700000000000 + idx * 3600000,
                open: close - 0.5,
                high: close + 1.2,
                low: close - 1.2,
                close,
                volume: 1000 + (idx % 7) * 50
            };
        });

        const engine = new BacktestEngine({ initialCapital: 10000 });
        const summary = engine.run('rsi_divergence', candles);
        expect(summary).toBeDefined();
        expect(typeof summary.finalEquity).toBe('number');
        expect(Array.isArray(summary.trades)).toBe(true);
    });
});
