import { jest } from '@jest/globals';
import { HealthMonitor } from '../../../core/HealthMonitor.js';
import { AutonomousAgencyEngine } from '../../../core/AutonomousAgencyEngine.js';
import { VerifiedKnowledge } from '../../../core/VerifiedKnowledge.js';
import { KnowledgeTool } from '../../../tools/KnowledgeTool.js';
import { BacktestEngine } from '../../../core/quant/BacktestEngine.js';
import { Notifier } from '../../../core/Notifier.js';
import { DeepUserModel } from '../../../core/DeepUserModel.js';
import { DiscordFinanceRadar } from '../../../core/DiscordFinanceRadar.js';
import { LiveBenchmarkScraper } from '../../../core/LiveBenchmarkScraper.js';
import { LongHorizonPlanner } from '../../../core/LongHorizonPlanner.js';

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

    test('Notifier deduplicates identical alerts within 5s window (salvaged from OutputOrchestrator)', async () => {
        const notifier = new Notifier({ cooldownMs: 0, dedupWindowMs: 5000 });
        notifier._channelId = '123456';
        notifier._discord = {};
        notifier._send = jest.fn(async () => true);

        const first = await notifier.notify('Duplicate alert payload');
        const second = await notifier.notify('Duplicate alert payload');

        expect(first).toBe(true);
        expect(second).toBe(false);
        expect(notifier.stats.deduplicated).toBe(1);
        expect(notifier._send).toHaveBeenCalledTimes(1);
    });

    test('DeepUserModel tracks operator topics and builds prompt context', () => {
        const dum = new DeepUserModel(null);
        dum.save = jest.fn();
        dum.model = {
            version: 1,
            createdAt: Date.now(),
            lastUpdated: Date.now(),
            totalConversations: 3,
            totalMessages: 0,
            topics: {},
            temporal: { hourCounts: new Array(24).fill(0), dayCounts: new Array(7).fill(0), peakHours: [10], sessionLengths: [] },
            communication: { avgMessageLength: 0, longMessageRatio: 0, questionRatio: 0, urgencySignals: 0, recentTone: 'neutral' },
            cognitive: { patterns: [], decisionStyle: '', stuckPatterns: [], breakthroughTriggers: [] },
            emotional: { energizers: [], drains: [], doubtTriggers: [], confidenceMarkers: [] },
            blindSpots: [],
            strengths: [],
            recurringThemes: [],
            predictions: [],
            growthArc: [],
            recentInsights: []
        };

        dum.ingestMessage('Let us fix the AI agent code architecture and server API!');
        const ctx = dum.getContext();
        expect(dum.model.totalMessages).toBe(1);
        expect(dum.model.topics['AI/agents']).toBeGreaterThanOrEqual(1);
        expect(ctx).toContain('What MAX knows about Barry');
    });

    test('DiscordFinanceRadar normalizes ClusterTradingSentinel ACK payload and dispatches embed', async () => {
        const sentMessages = [];
        const mockClient = {
            channels: {
                cache: {
                    find: () => ({ name: 'finance-signals', send: async (msg) => sentMessages.push(msg) }),
                    first: () => null
                }
            }
        };

        const radar = new DiscordFinanceRadar(null);
        const res = await radar.dispatchSignal({
            symbol: 'BTC-USD',
            side: 'buy',
            fillPrice: 64250.5,
            confidence: 0.88,
            orderId: 'mb_order_abc123',
            fee: 0.12
        }, mockClient);

        expect(res.dispatched).toBe(true);
        expect(res.channel).toBe('finance-signals');
        expect(sentMessages).toHaveLength(1);
        expect(res.normalized.confidence).toBe(88);
    });

    test('LiveBenchmarkScraper indexes items into memory/verifiedKnowledge and queues high-value gap goals', async () => {
        const remembered = [];
        const queuedGoals = [];
        const addedFacts = [];

        const scraper = new LiveBenchmarkScraper({
            memory: { remember: async (text, meta) => remembered.push({ text, meta }) },
            verifiedKnowledge: { add: (k, f, s) => addedFacts.push({ k, f, s }) },
            goals: {
                listActive: () => [],
                addGoal: (g) => queuedGoals.push(g)
            }
        });
        scraper.cache = {
            github: [{ title: 'agent-framework', url: 'https://github.com/test/agent', description: 'Autonomous repo', stars: 2500 }],
            arxiv: [{ title: 'Scaling Tool Use in LLMs', url: 'https://arxiv.org/abs/0000.0000', summary: 'Research summary' }],
            hackernews: []
        };
        scraper.lastRun = new Date().toISOString();

        const stored = await scraper.storeInKnowledgeGraph();
        const analysis = scraper.generateGapAnalysis();
        const added = scraper.queueHighConfidenceGoals(analysis.gaps);

        expect(stored).toBe(2);
        expect(remembered).toHaveLength(2);
        expect(addedFacts.some(f => f.k === 'benchmark.github.top')).toBe(true);
        expect(added).toBeGreaterThanOrEqual(1);
        expect(queuedGoals[0].source).toBe('benchmark_scraper');
    });

    test('LongHorizonPlanner synthesizes vision-aligned goals into GoalEngine', async () => {
        const goalsAdded = [];
        const planner = new LongHorizonPlanner();
        await planner.initialize();

        const result = await planner.synthesize({
            brain: {
                _ready: true,
                think: async () => ({
                    text: JSON.stringify([{
                        title: 'Audit SOMA memory bridge',
                        description: 'Verify bidirectional sync',
                        type: 'task',
                        priority: 0.75
                    }])
                })
            },
            goals: {
                listActive: () => [],
                addGoal: (g) => goalsAdded.push(g)
            }
        });

        expect(goalsAdded).toHaveLength(1);
        expect(goalsAdded[0].source).toBe('long_horizon');
        expect(result).toContain('Added 1 long-horizon goal(s)');
    });
});
