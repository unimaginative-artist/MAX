import { jest } from '@jest/globals';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import fetch from 'node-fetch';
import { createServer } from '../../../server/server.js';
import { ExecutionJobStore } from '../../../core/ExecutionJobStore.js';
import { CuriosityEngine } from '../../../core/CuriosityEngine.js';

describe('Phase 3: Telemetry API, Co-Evolution Bridge, /telemetry UI & Curiosity Contention Lock', () => {
    let server;
    let jobStore;
    let tmpDir;
    let maxMock;
    let apiKey;
    const port = 3192;

    beforeAll(async () => {
        const keyFile = path.join(process.cwd(), '.max', 'api-key.txt');
        if (fs.existsSync(keyFile)) {
            apiKey = fs.readFileSync(keyFile, 'utf8').trim();
        } else {
            apiKey = 'test_telemetry_key_999';
            process.env.MAX_API_KEY = apiKey;
        }

        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-telemetry-api-'));
        fs.mkdirSync(path.join(tmpDir, '.max', 'eval'), { recursive: true });
        fs.mkdirSync(path.join(tmpDir, '.max', 'dataset'), { recursive: true });
        fs.mkdirSync(path.join(tmpDir, '.max', 'distillation'), { recursive: true });

        fs.writeFileSync(
            path.join(tmpDir, '.max', 'eval', 'evolution_archive.json'),
            JSON.stringify({
                entries: [
                    {
                        id: 'gemma3:4b@1',
                        domain: 'code',
                        label: 'gemma3:4b',
                        overallScore: 0.6,
                        nicheScores: { bug_fixing: 0.6667 },
                        timestamp: '2026-11-22T14:00:00Z'
                    },
                    {
                        id: 'max-coder:v3@2',
                        domain: 'code',
                        label: 'max-coder:v3',
                        overallScore: 0.8,
                        nicheScores: { bug_fixing: 0.6667, debugging: 1 },
                        timestamp: '2026-11-22T14:20:00Z'
                    }
                ],
                champions: { code: 'max-coder:v3@2' },
                nicheChampions: { 'code::debugging': 'max-coder:v3@2' }
            }),
            'utf8'
        );
        fs.writeFileSync(
            path.join(tmpDir, '.max', 'dataset', 'sovereign_v3_alpaca.json'),
            JSON.stringify([{ instruction: 'fix bug', input: '', output: 'fixed' }]),
            'utf8'
        );
        fs.writeFileSync(
            path.join(tmpDir, '.max', 'distillation', 'latest_inspect.json'),
            JSON.stringify({ ok: true, fitConfirmed: true, profile: 'machine_a', estimatedVramGb: 9.0 }),
            'utf8'
        );

        jobStore = new ExecutionJobStore({ dbPath: ':memory:' });
        const appliedMap = new Map([
            ['abc12345', { id: 'abc12345', file: 'core/Sample.js', instruction: 'Fix null guard', gitCommit: { committed: true, sha: '9dcece8' } }]
        ]);

        maxMock = {
            _ready: true,
            nodeId: 'machine_b',
            clusterRole: 'worker',
            config: { baseDir: tmpDir },
            jobStore,
            subsystems: {
                getHealthReport: async () => ({
                    summary: { total: 87, ready: 87, degraded: 0, registered: 0, offline: 0 },
                    subsystems: [{ name: 'brain', tier: 'core', status: 'ready', ok: true }]
                })
            },
            brain: {
                getStatus: () => ({
                    ready: true,
                    fast: { backend: 'ollama', model: 'qwen2.5-coder:1.5b', ready: true },
                    smart: { backend: 'ollama', model: 'gemma3:4b', ready: true },
                    code: { backend: 'ollama', model: 'max-coder:v3', ready: true }
                })
            },
            cognitiveKernel: {
                getStatus: () => ({ pulseCount: 2, yieldCount: 1, inFlight: false }),
                runCognitivePulse: jest.fn(async (opts) => ({ ok: true, skipped: false, opts }))
            },
            selfImprovement: {
                _appliedProposals: appliedMap,
                on: jest.fn(),
                stats: { proposed: 2, approved: 1, denied: 0, reverted: 0 },
                getStatus: () => ({ pending: 1, proposed: 2, approved: 1, denied: 0, reverted: 0, proposals: [] }),
                approve: jest.fn(async (id) => id === 'valid1'
                    ? { success: true, file: 'core/Sample.js' }
                    : { success: false, error: `No proposal "${id}"` }),
                deny: jest.fn(async (id) => id === 'valid2'
                    ? { success: true, file: 'core/Sample.js' }
                    : { success: false, error: `No proposal "${id}"` })
            },
            selfInspector: {
                getStatus: () => ({ findings: 2, lastRun: '2026-11-22T14:00:00.000Z', summary: 'Self-inspection: 2 findings' })
            },
            soma: { available: true, _signalConnected: true, baseUrl: 'http://192.168.1.254:3001', subscribe: jest.fn() },
            economics: {
                getBudgetStatus: () => ({ used: '$0.0000', cap: '$0.50', overBudget: false })
            }
        };

        server = await createServer(maxMock, { port });
    });

    afterAll(async () => {
        if (server?.close) {
            await server.close();
        }
        if (jobStore) {
            jobStore.close();
        }
        if (tmpDir) {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        }
    });

    test('GET /telemetry serves HTML dashboard with injected API key', async () => {
        const res = await fetch(`http://127.0.0.1:${port}/telemetry`);
        expect(res.status).toBe(200);
        expect(res.headers.get('content-type')).toContain('text/html');
        const html = await res.text();
        expect(html).toContain('MAX Sovereign Telemetry');
        expect(html).toContain('window.__MAX_API_KEY');
    });

    test('GET /api/telemetry/overview enforces auth and returns full overview including fallback evolution archive', async () => {
        const unauth = await fetch(`http://127.0.0.1:${port}/api/telemetry/overview`);
        expect(unauth.status).toBe(401);

        const res = await fetch(`http://127.0.0.1:${port}/api/telemetry/overview`, {
            headers: { Authorization: `Bearer ${apiKey}` }
        });
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.subsystems.summary.ready).toBe(87);
        expect(body.brain.code.model).toBe('max-coder:v3');
        expect(body.cognitive.pulseCount).toBe(2);
        expect(body.rsi.appliedRecent).toHaveLength(1);
        expect(body.evolution.champions.code.label).toBe('max-coder:v3');
        expect(body.evolution.champions.code.overallScore).toBe(0.8);
        expect(body.soma.available).toBe(true);
        expect(body.economics.cap).toBe('$0.50');
    });

    test('POST /api/cognitive/pulse triggers cognitiveKernel.runCognitivePulse', async () => {
        const res = await fetch(`http://127.0.0.1:${port}/api/cognitive/pulse`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${apiKey}`
            },
            body: JSON.stringify({ force: true, phases: ['selfImprovement'] })
        });
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.pulse.ok).toBe(true);
        expect(maxMock.cognitiveKernel.runCognitivePulse).toHaveBeenCalledWith({ force: true, phases: ['selfImprovement'] });
    });

    test('POST /api/rsi/approve/:id and /api/rsi/deny/:id route cleanly', async () => {
        const appOk = await fetch(`http://127.0.0.1:${port}/api/rsi/approve/valid1`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}` }
        });
        expect(appOk.status).toBe(200);
        expect((await appOk.json()).success).toBe(true);

        const appBad = await fetch(`http://127.0.0.1:${port}/api/rsi/approve/missing`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}` }
        });
        expect(appBad.status).toBe(400);

        const denyOk = await fetch(`http://127.0.0.1:${port}/api/rsi/deny/valid2`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}` }
        });
        expect(denyOk.status).toBe(200);
        expect((await denyOk.json()).success).toBe(true);

        const denyBad = await fetch(`http://127.0.0.1:${port}/api/rsi/deny/missing`, {
            method: 'POST',
            headers: { Authorization: `Bearer ${apiKey}` }
        });
        expect(denyBad.status).toBe(400);
    });

    test('GET /api/bridge/coevolution returns live archive, datasets, preflight, and RSI status', async () => {
        const res = await fetch(`http://127.0.0.1:${port}/api/bridge/coevolution`, {
            headers: { Authorization: `Bearer ${apiKey}` }
        });
        expect(res.status).toBe(200);
        const body = await res.json();
        expect(body.ok).toBe(true);
        expect(body.evolutionArchive.champions.code.label).toBe('max-coder:v3');
        expect(body.datasets.alpaca.records).toBe(1);
        expect(body.preflight.fitConfirmed).toBe(true);
        expect(body.rsi.appliedRecent).toHaveLength(1);
        expect(body.somaBridge.available).toBe(true);
    });

    test('CuriosityEngine.runCuriosityCycle yields immediately when RSI holds in-flight lock or chat is busy', async () => {
        const ce = new CuriosityEngine();
        const orientSpy = jest.spyOn(ce, 'orient').mockImplementation(async () => ({}));

        const rsiBusy = await ce.runCuriosityCycle({
            selfImprovement: { _inFlight: new Set(['tools/FileTools.js']) },
            _chatBusy: false
        });
        expect(rsiBusy).toBeNull();
        expect(orientSpy).not.toHaveBeenCalled();

        const chatBusy = await ce.runCuriosityCycle({
            selfImprovement: { _inFlight: new Set() },
            _chatBusy: true
        });
        expect(chatBusy).toBeNull();
        expect(orientSpy).not.toHaveBeenCalled();
    });
});
