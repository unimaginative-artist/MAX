import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { jest } from '@jest/globals';
import { Heartbeat } from '../../../core/Heartbeat.js';
import { DiagnosticsSystem } from '../../../core/Diagnostics.js';
import { SelfCodeInspector } from '../../../core/SelfCodeInspector.js';
import { compileV4CodingDataset } from '../../../tools/compile_sovereign_dataset.mjs';

function makeTempDir(prefix) {
    return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('Phase 5A Harness & Dataset Hardening', () => {
    const tempDirs = [];

    afterEach(() => {
        while (tempDirs.length > 0) {
            const dir = tempDirs.pop();
            try {
                fs.rmSync(dir, { recursive: true, force: true });
            } catch { /* best-effort cleanup */ }
        }
    });

    describe('1. Heartbeat RSI Ollama Contention Lock', () => {
        test('yields _runCycle immediately when selfImprovement._inFlight.size > 0', async () => {
            const curiosityRun = jest.fn(async () => ({ label: 'should not run' }));
            const curiosityNext = jest.fn(() => ({ label: 'should not dequeue', prompt: 'p' }));
            const brainThink = jest.fn(async () => ({ text: 'ok' }));
            const agentRun = jest.fn(async () => ({ goal: 'g' }));

            const maxMock = {
                _chatBusy: false,
                selfImprovement: { _inFlight: new Set(['core/GMNTunnelManager.js']) },
                drive: { getStatus: () => ({ tension: 0.9 }), onIdleTick: jest.fn() },
                goals: { getNext: () => ({ id: 'g1' }), listActive: () => [] },
                agentLoop: { runCycle: agentRun },
                curiosity: { runCuriosityCycle: curiosityRun, getNextTask: curiosityNext },
                brain: { _ready: true, think: brainThink },
                config: {}
            };

            const hb = new Heartbeat(maxMock, { minIntervalMs: 1000, maxIntervalMs: 1000 });
            const executed = await hb._runCycle();

            expect(executed).toBe(false);
            expect(curiosityRun).not.toHaveBeenCalled();
            expect(curiosityNext).not.toHaveBeenCalled();
            expect(brainThink).not.toHaveBeenCalled();
            expect(agentRun).not.toHaveBeenCalled();
        });

        test('runs curiosity cycle normally once selfImprovement._inFlight is empty', async () => {
            const curiosityRun = jest.fn(async () => ({ label: 'topic', synthesis: 'insights' }));
            const maxMock = {
                _chatBusy: false,
                selfImprovement: { _inFlight: new Set() },
                drive: { getStatus: () => ({ tension: 0 }), onIdleTick: jest.fn() },
                goals: { getNext: () => null },
                curiosity: { runCuriosityCycle: curiosityRun },
                kb: { remember: jest.fn() },
                memory: { remember: jest.fn() },
                config: {}
            };

            const hb = new Heartbeat(maxMock, { minIntervalMs: 1000, maxIntervalMs: 1000 });
            const executed = await hb._runCycle();

            expect(executed).toBe(true);
            expect(curiosityRun).toHaveBeenCalledTimes(1);
        });
    });

    describe('2. Diagnostics._scanTestCoverage multi-root lookup', () => {
        test('recognizes tests in test/unit/core and avoids false positives for ActiveStateBuffer, AgentFactory & AgentLoop', async () => {
            const addedGoals = [];
            const diag = new DiagnosticsSystem({
                goals: { addGoal: (g) => addedGoals.push(g) }
            });

            await diag._scanTestCoverage();

            const titles = addedGoals.map(g => g.title);
            expect(titles.some(t => t.includes('ActiveStateBuffer.js'))).toBe(false);
            expect(titles.some(t => t.includes('AgentFactory.js'))).toBe(false);
            expect(titles.some(t => t.includes('AgentLoop.js'))).toBe(false);
        });
    });

    describe('3. SelfCodeInspector._resolveFailingTestLine', () => {
        test('resolves exact method declaration line in real source files from failing test name or test body', () => {
            const inspector = new SelfCodeInspector();

            // Direct identifier match in testName
            const heartbeatLine = inspector._resolveFailingTestLine(
                'core/Heartbeat.js',
                'test/unit/core/Heartbeat.test.js',
                'yields _runCycle cleanly'
            );
            expect(heartbeatLine).toBeGreaterThan(100);

            // Real target declaration match in SelfEditor.js
            const editorLine = inspector._resolveFailingTestLine(
                'core/SelfEditor.js',
                'test/unit/core/AntiNeuteringShield.test.js',
                'SelfEditor.validateStaticAnalysis (ESLint no-undef gate) :: rejects out-of-scope variable references'
            );
            expect(editorLine).toBeGreaterThan(500);

            // Falls back safely to 1 when no symbol matches
            const fallbackLine = inspector._resolveFailingTestLine(
                'core/Heartbeat.js',
                'test/unit/core/NonExistent.test.js',
                'totally unrelated prose description'
            );
            expect(fallbackLine).toBe(1);
        });
    });

    describe('4. compileV4CodingDataset purity & anti-poisoning', () => {
        test('excludes Discord/curiosity/sqlite noise, keeps real negatives only in DPO & passes QualityGate', async () => {
            const tmpDatasetDir = makeTempDir('max-v4-dataset-');
            tempDirs.push(tmpDatasetDir);

            // Seed noisy files that MUST be ignored by compileV4CodingDataset
            fs.writeFileSync(path.join(tmpDatasetDir, 'compiled_dpo.json'), JSON.stringify([
                {
                    prompt: 'Search the repo for Memory',
                    chosen: 'Memory/KnowledgeBase.js does not exist on disk in this codebase.',
                    rejected: 'I cannot assist with this task or write code for it.'
                }
            ]), 'utf8');

            fs.writeFileSync(path.join(tmpDatasetDir, 'curiosity_chains.jsonl'), JSON.stringify({
                instruction: 'Explore random abstract philosophy patterns',
                synthesis: 'Long curiosity synthesis about abstract patterns and organizational resilience exceeding eighty characters easily.'
            }) + '\n', 'utf8');

            // Seed real RSI pairs: one with empty rejected (SFT-only), one with real rejected (SFT+DPO)
            fs.writeFileSync(path.join(tmpDatasetDir, 'rsi_dpo_pairs.json'), JSON.stringify([
                {
                    id: 'rsi-sft-only',
                    file: 'core/Sample.js',
                    instruction: 'Guard null input in normalizeToken.',
                    prompt: 'Modify core/Sample.js: Guard null input in normalizeToken.',
                    chosen: '```javascript\nexport function normalizeToken(raw) {\n    if (raw == null) return "";\n    return String(raw).trim();\n}\n```',
                    rejected: ''
                },
                {
                    id: 'rsi-real-dpo',
                    file: 'core/Config.js',
                    instruction: 'Fix missing fs import without putting await in sync function.',
                    prompt: 'Modify core/Config.js: Fix no-undef require in loadConfig.',
                    chosen: '```javascript\nimport fs from "node:fs";\nexport function loadConfig(p) {\n    return JSON.parse(fs.readFileSync(p, "utf8"));\n}\n```',
                    rejected: '```javascript\nexport function loadConfig(p) {\n    return JSON.parse(await fs.readFile(p, "utf8"));\n}\n```'
                }
            ]), 'utf8');

            // Seed execution trajectories (one DPO with equal chosen/rejected to test rejection, one valid DPO, one SFT-only)
            fs.writeFileSync(path.join(tmpDatasetDir, 'trajectories_dpo.json'), JSON.stringify([
                {
                    prompt: 'Execute git status verification via MAX tool syntax before answering.',
                    chosen: 'Executed git status cleanly:\nTOOL:git:status:{}\nVerified clean working tree on max/dev.',
                    rejected: 'DONE: I checked git status mentally and everything looks fine without running any tools.'
                },
                {
                    prompt: 'Run duplicate check that has identical chosen and rejected strings.',
                    chosen: 'TOOL:file:read:{"filePath":"package.json","startLine":1,"endLine":20}\nVerified version cleanly.',
                    rejected: 'TOOL:file:read:{"filePath":"package.json","startLine":1,"endLine":20}\nVerified version cleanly.'
                }
            ]), 'utf8');

            fs.writeFileSync(path.join(tmpDatasetDir, 'trajectories_alpaca.json'), JSON.stringify([
                {
                    instruction: 'Inspect core/Brain.js and summarize active fallback order cleanly.',
                    input: 'tool=file.read',
                    output: '```javascript\nexport function selectBackend(localReady) {\n    return localReady ? "ollama" : "deepseek";\n}\n```'
                }
            ]), 'utf8');

            const res = await compileV4CodingDataset({
                datasetDir: tmpDatasetDir,
                includeCodebase: false
            });

            expect(res.alpacaCount).toBeGreaterThanOrEqual(24);
            expect(res.shareGptCount).toBe(res.alpacaCount);
            expect(res.dpoCount).toBeGreaterThanOrEqual(22);

            const alpaca = JSON.parse(fs.readFileSync(res.paths.alpacaV4, 'utf8'));
            const dpo = JSON.parse(fs.readFileSync(res.paths.dpoV4, 'utf8'));

            // Zero banned sources
            expect(alpaca.some(r => r.metadata?.source === 'discord_reaction_harvest')).toBe(false);
            expect(alpaca.some(r => r.metadata?.source === 'curiosity_reasoning_chain')).toBe(false);
            expect(alpaca.some(r => r.metadata?.source === 'sqlite_memory')).toBe(false);
            expect(dpo.some(r => r.metadata?.source === 'discord_reaction_harvest')).toBe(false);
            expect(dpo.some(r => r.metadata?.source === 'curiosity_reasoning_chain')).toBe(false);
            expect(dpo.some(r => r.metadata?.source === 'sqlite_memory')).toBe(false);

            // SFT-only records must NOT gain fake synthetic DPO negatives
            expect(dpo.some(r => String(r.rejected || '').includes('I need to inspect the physical code tools'))).toBe(false);
            expect(dpo.some(r => r.metadata?.source === 'verified_execution_trajectory')).toBe(false);
            expect(alpaca.some(r => r.metadata?.source === 'verified_execution_trajectory')).toBe(true);

            // Empty-rejected RSI record stays in SFT, excluded from DPO; real-rejected RSI record enters DPO
            expect(alpaca.some(r => r.instruction.includes('normalizeToken'))).toBe(true);
            expect(dpo.some(r => r.prompt.includes('normalizeToken'))).toBe(false);
            expect(dpo.some(r => r.prompt.includes('loadConfig'))).toBe(true);

            // Surgical SEARCH/REPLACE seeds included
            expect(dpo.some(r => r.metadata?.source === 'v4_surgical_coding_seed' && r.chosen.includes('<<<<<<< SEARCH'))).toBe(true);

            // Every DPO pair must have strictly non-empty distinct chosen/rejected
            for (const pair of dpo) {
                expect(String(pair.rejected).trim().length).toBeGreaterThanOrEqual(20);
                expect(pair.chosen.trim()).not.toBe(pair.rejected.trim());
            }
        });
    });
});
