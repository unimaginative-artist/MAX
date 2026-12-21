import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { jest } from '@jest/globals';
import { executeDiscordOperatorCommand } from '../../../tools/DiscordTool.js';
import { ResearchJobStore } from '../../../core/research/ResearchJobStore.js';
import { ResearchWebClient } from '../../../core/research/ResearchWebClient.js';
import { ResearchAgent } from '../../../core/research/ResearchAgent.js';

describe('Phase 4 — Discord Research Operator Commands & Delivery', () => {
    let tmpDir;
    let store;
    let agent;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-discord-research-'));
        store = new ResearchJobStore(path.join(tmpDir, 'research.db'));
        const webClient = new ResearchWebClient({
            searchImpl: async () => ({
                success: true,
                results: [{ url: 'https://science.example/battery', title: 'Battery Evidence' }]
            }),
            fetchImpl: async (url) => {
                if (url.endsWith('/robots.txt')) {
                    return { ok: false, status: 404, headers: { get: () => null }, text: async () => '' };
                }
                return {
                    ok: true,
                    status: 200,
                    headers: { get: (k) => k.toLowerCase() === 'content-type' ? 'text/html' : null },
                    text: async () => '<html><head><title>Battery Evidence</title></head><body><p>Solid-state batteries reached 450 Wh/kg in 2026 trials.</p></body></html>'
                };
            },
            lookupFn: async () => [{ address: '93.184.216.34', family: 4 }]
        });
        agent = new ResearchAgent({ store, webClient, reportsDir: path.join(tmpDir, 'reports') });
    });

    afterEach(() => {
        store?.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('handles /research list, status, pause, and resume for authorized operators', async () => {
        const job = agent.createResearchJob('Research solid-state batteries', {
            overrides: { maxQueries: 1, rateLimitMs: 0 },
            origin: { channelId: 'chan-1', messageId: 'msg-1' }
        });
        const resumeSpy = jest.fn();
        const fakeMax = {
            researchAgent: agent,
            researchStore: store,
            _runDiscordResearchJob: resumeSpy
        };

        // Unauthorized user blocked
        const denied = await executeDiscordOperatorCommand({
            commandContent: `/research status ${job.id}`,
            isOperator: false,
            maxInstance: fakeMax
        });
        expect(denied.handled).toBe(true);
        expect(denied.content).toMatch(/Only a configured MAX operator/i);

        // List shows job ID
        const listed = await executeDiscordOperatorCommand({
            commandContent: '/research list',
            isOperator: true,
            maxInstance: fakeMax
        });
        expect(listed.handled).toBe(true);
        expect(listed.content).toContain(job.id);

        // Status returns structured summary
        const statusRes = await executeDiscordOperatorCommand({
            commandContent: `/research status ${job.id}`,
            isOperator: true,
            maxInstance: fakeMax
        });
        expect(statusRes.handled).toBe(true);
        expect(statusRes.content).toContain(job.id);
        expect(statusRes.content).toContain('`queued`');

        // Pause updates SQLite status to paused
        const pauseRes = await executeDiscordOperatorCommand({
            commandContent: `/research pause ${job.id}`,
            isOperator: true,
            maxInstance: fakeMax
        });
        expect(pauseRes.handled).toBe(true);
        expect(store.getJob(job.id).status).toBe('paused');

        // Resume schedules background continuation
        const resumeRes = await executeDiscordOperatorCommand({
            commandContent: `/research resume ${job.id}`,
            isOperator: true,
            maxInstance: fakeMax
        });
        expect(resumeRes.handled).toBe(true);
        expect(resumeRes.content).toContain('Resuming research job');
        await new Promise(r => setImmediate(r));
        expect(resumeSpy).toHaveBeenCalledWith(job.id, { channelId: 'chan-1', messageId: 'msg-1' });
    });

    test('completes job and produces verified Markdown report file suitable for Discord attachment', async () => {
        const job = agent.createResearchJob('Research solid-state batteries', {
            overrides: { maxQueries: 1, rateLimitMs: 0 }
        });
        const finished = await agent.runJob(job.id);
        expect(finished.status).toBe('completed');
        expect(finished.reportVerified).toBe(true);
        expect(fs.existsSync(finished.reportPath)).toBe(true);

        const summary = agent.formatDiscordSummary(finished);
        expect(summary).toContain(job.id);
        expect(summary).toContain('`completed`');
        expect(summary).toContain('**Report Verified:** yes');
    });
});
