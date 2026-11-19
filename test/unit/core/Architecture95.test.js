import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { KnowledgeBase } from '../../../memory/KnowledgeBase.js';
import { MaxMemory } from '../../../memory/MaxMemory.js';
import { SubsystemRegistry } from '../../../core/SubsystemRegistry.js';
import { CognitiveKernel } from '../../../core/CognitiveKernel.js';
import { classifyDiscordIntent, classifyDiscordIntentWithBrain } from '../../../core/DiscordIntent.js';
import { DiscordRouter } from '../../../core/DiscordRouter.js';
import { DatasetCurator } from '../../../core/DatasetCurator.js';
import { SelfImprovementEngine } from '../../../core/SelfImprovementEngine.js';

function makeTmpDir(prefix = 'max-arch95-') {
    return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('Level 88.0 Architecture (95/100 Upgrades)', () => {
    describe('Upgrade 1: Non-blocking vector cache + SQLite cold candidate scoring', () => {
        test('KnowledgeBase caps hot vector cache and scores cold SQLite candidates + LLM query expansion object', async () => {
            const dir = makeTmpDir('max-kb95-');
            const dbPath = path.join(dir, 'knowledge.db');
            let kb = null;

            try {
                // Seed 4 chunks + vectors in SQLite so chunk_0 (oldest rowid) is evicted when cap = 2
                const seedKb = new KnowledgeBase({ dbPath, maxInMemoryVectors: 10 });
                seedKb.embedder.initialize = async () => false;
                await seedKb.initialize();
                await seedKb.awaitVectorsReady();

                const now = Date.now();
                const insertSource = seedKb._db.prepare(
                    'INSERT INTO kb_sources (id, name, type, ingested_at, chunk_count) VALUES (?, ?, ?, ?, ?)'
                );
                const insertChunk = seedKb._db.prepare(
                    'INSERT INTO kb_chunks (id, source_id, content, chunk_index, ingested_at) VALUES (?, ?, ?, ?, ?)'
                );
                const insertFts = seedKb._db.prepare(
                    'INSERT INTO kb_fts (id, content) VALUES (?, ?)'
                );
                const insertVec = seedKb._db.prepare(
                    'INSERT INTO kb_vectors (id, vector) VALUES (?, ?)'
                );

                insertSource.run('src1', 'architecture.md', 'file', now, 4);

                const texts = [
                    'quantum flux capacitor stabilizer blueprint alpha',
                    'routine log entry bravo nothing special',
                    'routine log entry charlie nothing special',
                    'routine log entry delta nothing special'
                ];
                const vecs = [
                    new Float32Array([1, 0, 0, 0]),
                    new Float32Array([0, 1, 0, 0]),
                    new Float32Array([0, 0, 1, 0]),
                    new Float32Array([0, 0, 0, 1])
                ];

                for (let i = 0; i < texts.length; i++) {
                    const id = `chunk_${i}`;
                    insertChunk.run(id, 'src1', texts[i], i, now + i * 10);
                    insertFts.run(id, texts[i]);
                    insertVec.run(id, Buffer.from(vecs[i].buffer));
                }
                await seedKb.shutdown();

                // Re-open with maxInMemoryVectors = 2 (loads chunk_3, chunk_2; chunk_0 stays cold in SQLite)
                kb = new KnowledgeBase({ dbPath, maxInMemoryVectors: 2 });
                kb.embedder.initialize = async () => {
                    kb.embedder._ready = true;
                    return true;
                };
                kb.embedder.embed = async () => new Float32Array([1, 0, 0, 0]);

                await kb.initialize();
                expect(kb._ready).toBe(true); // Ready before awaiting vector warmup
                await kb.awaitVectorsReady();

                expect(kb._vectors.size).toBe(2);
                expect(kb._vectors.has('chunk_0')).toBe(false);
                expect(kb._vectors.has('chunk_3')).toBe(true);
                expect(kb.getStatus().totalVectorsInDb).toBe(4);

                // Exercise brain.think returning { text, metadata } instead of raw string
                let thinkCalls = 0;
                const mockBrain = {
                    _ready: true,
                    think: async () => {
                        thinkCalls++;
                        return { text: '["flux stabilizer"]', metadata: { finishReason: 'stop' } };
                    }
                };

                const results = await kb.query('quantum flux capacitor', { topK: 3, brain: mockBrain });
                expect(thinkCalls).toBe(1);
                expect(results.length).toBeGreaterThan(0);
                expect(results[0].id).toBe('chunk_0');
                expect(results[0].vecScore).toBeCloseTo(1, 3);
            } finally {
                if (kb) await kb.shutdown();
                fs.rmSync(dir, { recursive: true, force: true });
            }
        });

        test('MaxMemory streams bounded vector cache asynchronously and falls back to SQLite BLOBs on recall', async () => {
            const dir = makeTmpDir('max-mem95-');
            const dbPath = path.join(dir, 'memory.db');
            const vectorPath = path.join(dir, 'vectors.json');
            let mem = null;

            try {
                const seed = new MaxMemory({ dbPath, vectorPath, maxInMemoryVectors: 10 });
                seed.embedder.initialize = async () => false;
                await seed.initialize();
                await seed.awaitVectorsReady();

                const now = Date.now();
                const insertMem = seed._db.prepare(
                    'INSERT INTO memories (id, type, content, metadata, created_at, accessed_at, importance, provenance) VALUES (?, ?, ?, ?, ?, ?, ?, ?)'
                );
                const insertFts = seed._db.prepare('INSERT INTO memories_fts (id, content) VALUES (?, ?)');
                const insertVec = seed._db.prepare('INSERT INTO memory_vectors (id, vector) VALUES (?, ?)');

                const items = [
                    { id: 'm_0', content: 'sovereign odyssey telemetry calibration checkpoint', vec: new Float32Array([1, 0, 0, 0]) },
                    { id: 'm_1', content: 'unrelated filler entry one', vec: new Float32Array([0, 1, 0, 0]) },
                    { id: 'm_2', content: 'unrelated filler entry two', vec: new Float32Array([0, 0, 1, 0]) }
                ];
                for (let i = 0; i < items.length; i++) {
                    insertMem.run(items[i].id, 'general', items[i].content, '{}', now + i, now + i, 0.8, 'CONFIRMED');
                    insertFts.run(items[i].id, items[i].content);
                    insertVec.run(items[i].id, Buffer.from(items[i].vec.buffer));
                }
                await seed.shutdown();
                seed._db.close();

                mem = new MaxMemory({ dbPath, vectorPath, maxInMemoryVectors: 1 });
                mem.embedder.initialize = async () => false;
                await mem.initialize();
                await mem.awaitVectorsReady();

                mem.embedder._ready = true;
                mem.embedder.embed = async () => new Float32Array([1, 0, 0, 0]);

                expect(mem._vectors.size).toBe(1);
                expect(mem._vectors.has('m_0')).toBe(false);
                expect(mem.getStats().totalVectorsInDb).toBe(3);

                const recalled = await mem.recall('odyssey telemetry calibration', { topK: 3 });
                expect(recalled.length).toBeGreaterThan(0);
                expect(recalled[0].id).toBe('m_0');
                expect(recalled[0].vecScore).toBeCloseTo(1, 3);
            } finally {
                if (mem) {
                    await mem.shutdown();
                    try { mem._db?.close(); } catch { /* ignore */ }
                }
                fs.rmSync(dir, { recursive: true, force: true });
            }
        });
    });

    describe('Upgrade 2: Formal SubsystemRegistry lifecycle & health aggregation', () => {
        test('tracks tiers, runs lifecycle init in order, and aggregates health report', async () => {
            const reg = new SubsystemRegistry();
            const order = [];

            reg.register('db', { getStatus: () => ({ ready: true }) }, {
                tier: 'memory',
                initFn: async () => { order.push('memory:db'); }
            });
            reg.register('brain', { getStatus: () => ({ ready: true }) }, {
                tier: 'core',
                initFn: async () => { order.push('core:brain'); }
            });
            reg.register('brokenTool', { kind: 'tool' }, {
                tier: 'execution',
                initFn: async () => { throw new Error('missing binary'); }
            });
            reg.register('soma', null, { tier: 'comms', status: 'offline' });

            const initSummary = await reg.runLifecycleInit(['core', 'memory', 'execution']);
            expect(order).toEqual(['core:brain', 'memory:db']);
            expect(initSummary.initialized.map(i => i.name)).toEqual(['brain', 'db']);
            expect(initSummary.failed).toHaveLength(1);
            expect(initSummary.failed[0].name).toBe('brokenTool');

            const report = await reg.getHealthReport();
            expect(report.total).toBe(4);
            expect(report.healthy).toBe(false);
            expect(report.summary).toEqual({ ready: 2, degraded: 1, registered: 0, offline: 1 });
            expect(report.byTier.core.ready).toBe(1);
            expect(report.byTier.execution.degraded).toBe(1);

            reg.markStatus('brokenTool', 'ready', { error: null });
            const recovered = await reg.getHealthReport();
            expect(recovered.healthy).toBe(true);
            expect(recovered.summary.degraded).toBe(0);
        });
    });

    describe('Upgrade 3: Unified CognitiveKernel coordinator', () => {
        test('enforces single pulse mutex, yields to _chatBusy, and dispatches Odyssey plans', async () => {
            let releaseCuriosity;
            const curiosityStarted = new Promise(resolve => {
                releaseCuriosity = resolve;
            });
            let gateResolve;
            const curiosityGate = new Promise(resolve => {
                gateResolve = resolve;
            });

            const mockMax = {
                _chatBusy: false,
                curiosity: {
                    runCycle: async () => {
                        releaseCuriosity();
                        await curiosityGate;
                        return { discovered: 1 };
                    }
                },
                sovereign: {
                    _cycle: async () => ({ researched: true })
                },
                odyssey: {
                    execute: async (goal) => ({ ok: true, goal })
                }
            };

            const kernel = new CognitiveKernel(mockMax);

            // Start pulse 1 and verify concurrent pulse 2 is rejected cleanly by mutex
            const pulse1Promise = kernel.runCognitivePulse();
            await curiosityStarted;
            const pulse2 = await kernel.runCognitivePulse();
            expect(pulse2).toEqual({ ok: false, skipped: true, reason: 'pulse_in_flight' });

            gateResolve();
            const pulse1 = await pulse1Promise;
            expect(pulse1.ok).toBe(true);
            expect(pulse1.phasesRan).toEqual(['curiosity', 'sovereign']);

            // Verify live chat busy priority yielding
            mockMax._chatBusy = true;
            const yielded = await kernel.runCognitivePulse();
            expect(yielded).toEqual({ ok: false, skipped: true, reason: 'chat_busy_yield' });
            expect(kernel.getStatus().yieldCount).toBe(1);

            const planned = await kernel.planWithOdyssey('verify kernel routing');
            expect(planned).toEqual({ ok: true, goal: 'verify kernel routing' });
        });
    });

    describe('Upgrade 4: Semantic Discord Intent & Extracted DiscordRouter', () => {
        test('uses fast heuristics for unambiguous turns and fast-tier LLM fallback for ambiguous messages', async () => {
            let brainCalls = 0;
            const mockBrain = {
                _ready: true,
                think: async () => {
                    brainCalls++;
                    return { text: '{"category":"status","mode":"inspect","confidence":0.91}' };
                }
            };

            const fastGreeting = await classifyDiscordIntentWithBrain('Hey MAX!', mockBrain);
            expect(fastGreeting.category).toBe('greeting');
            expect(fastGreeting.source).toBe('heuristic');
            expect(brainCalls).toBe(0);

            const fastFix = await classifyDiscordIntentWithBrain('Fix the timeout bug in core/MAX.js', mockBrain);
            expect(fastFix.category).toBe('execution');
            expect(fastFix.source).toBe('heuristic');
            expect(brainCalls).toBe(0);

            const ambiguous = 'i wonder if yesterday evening performance metrics shifted noticeably after that deployment window';
            expect(classifyDiscordIntent(ambiguous).confidence).toBeLessThan(0.75);

            const resolved = await classifyDiscordIntentWithBrain(ambiguous, mockBrain);
            expect(brainCalls).toBe(1);
            expect(resolved).toEqual({ category: 'status', mode: 'inspect', confidence: 0.91, source: 'llm' });

            // Graceful fallback when brain throws
            const throwingBrain = { _ready: true, think: async () => { throw new Error('sidecar busy'); } };
            const fallback = await classifyDiscordIntentWithBrain(ambiguous, throwingBrain);
            expect(fallback.source).toBe('heuristic');
            expect(fallback.fallback).toBe(true);
        });

        test('DiscordRouter builds live system prompt with telemetry, VerifiedKnowledge, and DeepUserModel', async () => {
            const router = new DiscordRouter({
                jobStore: { listActiveUserJobs: () => [{ task: 'backtest ETH-USD' }] },
                goals: { getCompleted: () => [{ title: 'Upgrade RAG boot' }] },
                quantSentinel: { getStatus: () => ({ isRunning: true, stats: { totalPolls: 12, signalsDetected: 2 } }) },
                cognitiveKernel: { getStatus: () => ({ pulseCount: 4, yieldCount: 1 }) },
                soma: { available: true },
                verifiedKnowledge: {
                    getAll: () => [{ key: 'API.port', fact: 'MAX listens on 3100', verifiedAt: '2026-11-19T00:00:00Z' }]
                },
                deepUserModel: { getContext: () => 'User Profile: Barry prefers concise engineering telemetry.' }
            });

            const prompt = router.buildLiveSystemPrompt(null, { content: 'Check API port status' });
            expect(prompt).toContain('Active jobs: backtest ETH-USD');
            expect(prompt).toContain('Recent completed goals: Upgrade RAG boot');
            expect(prompt).toContain('Quant Sentinel (paper): running (12 polls, 2 signals)');
            expect(prompt).toContain('Cognitive Kernel: online (pulses=4, busyYields=1)');
            expect(prompt).toContain('SOMA Machine A link: online');
            expect(prompt).toContain('API.port: MAX listens on 3100');
            expect(prompt).toContain('Barry prefers concise engineering telemetry.');
        });
    });

    describe('Level 88.5 Telemetry-Driven Upgrades', () => {
        test('DatasetCurator.load() activates ready state and syncs existing dataset count', () => {
            const curator = new DatasetCurator({}).load();
            expect(curator).toBeInstanceOf(DatasetCurator);
            expect(curator._ready).toBe(true);
            const status = curator.getStatus();
            expect(status.ready).toBe(true);
            if (status.export.totalExamples > 0) {
                expect(status.totalSaved).toBeGreaterThan(0);
            }
        });

        test('SelfImprovementEngine.pruneStaleProposals() strips test_suite, failed-eval, and hash-drifted proposals', () => {
            const dir = makeTmpDir('max-rsi-prune-');
            try {
                const targetFile = path.join(dir, 'sample.js');
                fs.writeFileSync(targetFile, 'export const v = 2;\n', 'utf8');
                const currentHash = crypto.createHash('sha256').update('export const v = 2;\n').digest('hex');
                const staleHash = crypto.createHash('sha256').update('export const v = 1;\n').digest('hex');

                const proposalsFile = path.join(dir, 'pending_proposals.json');
                fs.writeFileSync(proposalsFile, JSON.stringify([
                    { id: 'p_test', file: targetFile, instruction: 'test entry', source: 'test_suite', status: 'pending' },
                    { id: 'p_bad_eval', file: targetFile, instruction: 'bad eval', source: 'curiosity_auto', status: 'pending', eval: { accept: false } },
                    { id: 'p_drifted', file: targetFile, instruction: 'old hash', source: 'curiosity_auto', status: 'pending', originalHash: staleHash },
                    { id: 'p_valid', file: targetFile, instruction: 'keep me', source: 'curiosity_auto', status: 'pending', originalHash: currentHash }
                ], null, 2), 'utf8');

                const engine = new SelfImprovementEngine({ config: { proposalsFile } });
                const remaining = engine.list();
                expect(remaining).toHaveLength(1);
                expect(remaining[0].id).toBe('p_valid');
            } finally {
                fs.rmSync(dir, { recursive: true, force: true });
            }
        });

        test('CognitiveKernel.runCognitivePulse() invokes curiosity.runCuriosityCycle(max)', async () => {
            let receivedMax = null;
            const mockMax = {
                _chatBusy: false,
                curiosity: {
                    runCuriosityCycle: async (m) => {
                        receivedMax = m;
                        return { label: 'Explore: async pipelines' };
                    }
                }
            };

            const kernel = new CognitiveKernel(mockMax);
            const res = await kernel.runCognitivePulse({ phases: ['curiosity'] });
            expect(res.ok).toBe(true);
            expect(res.phasesRan).toEqual(['curiosity']);
            expect(receivedMax).toBe(mockMax);
            expect(res.results.curiosity.out.label).toBe('Explore: async pipelines');
        });
    });
});
