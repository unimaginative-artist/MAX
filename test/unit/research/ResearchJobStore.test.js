import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
    parseResearchScope,
    isDiscordResearchRequest,
    canonicalizeUrl,
    isDomainAllowedByScope
} from '../../../core/research/ResearchScope.js';
import { ResearchJobStore, RESEARCH_STATUSES } from '../../../core/research/ResearchJobStore.js';

describe('Phase 1 — ResearchScope & ResearchJobStore', () => {
    let tmpDir;
    let dbPath;
    let store;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-research-store-'));
        dbPath = path.join(tmpDir, 'research-jobs.db');
        store = new ResearchJobStore(dbPath);
    });

    afterEach(() => {
        store?.close();
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('parses natural-language Discord research requests into bounded scopes', () => {
        expect(isDiscordResearchRequest('Research the current evidence about solid-state batteries and give me a readable report.')).toBe(true);
        expect(isDiscordResearchRequest('/status')).toBe(false);
        expect(isDiscordResearchRequest('restart soma')).toBe(false);

        const scope = parseResearchScope(
            'Research the current evidence about GLP-1 agonists since 2024 from nih.gov, nature.com pages=6 minutes=2 max_mb=4'
        );
        expect(scope.topic.toLowerCase()).toContain('glp-1 agonists');
        expect(scope.dateRange).toBe('since:2024');
        expect(scope.allowedDomains).toEqual(['nih.gov', 'nature.com']);
        expect(scope.pageLimit).toBe(6);
        expect(scope.timeLimitMs).toBe(120_000);
        expect(scope.downloadLimitBytes).toBe(4 * 1024 * 1024);
        expect(scope.outputFormat).toBe('markdown_report');
    });

    test('canonicalizes URLs and enforces domain allowlists/denylists', () => {
        const a = canonicalizeUrl('https://Example.ORG/article/?utm_source=x&b=2&a=1#section');
        const b = canonicalizeUrl('https://example.org/article?a=1&b=2');
        expect(a).toBe(b);

        const scope = { allowedDomains: ['nih.gov', 'arxiv.org'], blockedDomains: ['bad.nih.gov'] };
        expect(isDomainAllowedByScope('pubmed.ncbi.nlm.nih.gov', scope).allowed).toBe(true);
        expect(isDomainAllowedByScope('bad.nih.gov', scope).allowed).toBe(false);
        expect(isDomainAllowedByScope('evil.com', scope).allowed).toBe(false);
    });

    test('supports all 12 required statuses, URL/content deduplication, receipts, and restart persistence', () => {
        expect(RESEARCH_STATUSES).toEqual([
            'queued', 'planning', 'searching', 'reading', 'extracting',
            'comparing', 'synthesizing', 'verifying', 'completed',
            'paused', 'blocked', 'failed'
        ]);

        const scope = parseResearchScope('Research CRISPR off-target effects');
        const job = store.createJob({
            request: scope.rawRequest,
            scope,
            origin: { channelId: '123', messageId: '456', authorId: '789' }
        });
        expect(job.id).toMatch(/^res_/);
        expect(job.status).toBe('queued');

        for (const st of ['planning', 'searching', 'reading', 'extracting']) {
            store.updateStatus(job.id, st, { checkpoint: { completedQueries: ['crispr off target'] } });
        }

        expect(() => store.updateStatus(job.id, 'bogus_state')).toThrow(/Invalid research status/);

        const first = store.enqueueSource(job.id, { url: 'https://arxiv.org/abs/2401.00001?utm_source=ddg' });
        const dup = store.enqueueSource(job.id, { url: 'https://arxiv.org/abs/2401.00001#top' });
        expect(first.inserted).toBe(true);
        expect(dup.inserted).toBe(false);

        store.recordSourceOutcome(job.id, first.canonicalUrl, {
            sourceRef: 'S1',
            title: 'CRISPR Paper',
            status: 'read',
            httpStatus: 200,
            contentHash: 'hash-abc',
            bytesDownloaded: 2048,
            extractedText: 'Measured off-target rate was 0.2%.'
        });
        expect(store.hasContentHash(job.id, 'hash-abc')?.source_ref).toBe('S1');

        store.addClaim(job.id, {
            claimText: 'Measured off-target rate was 0.2%.',
            category: 'figure',
            sourceRef: 'S1',
            sourceUrl: first.canonicalUrl
        });
        const dupClaim = store.addClaim(job.id, {
            claimText: '  measured off-target rate was 0.2%. ',
            category: 'figure',
            sourceRef: 'S1',
            sourceUrl: first.canonicalUrl
        });
        expect(dupClaim.inserted).toBe(false);

        store.addReceipt(job.id, { action: 'fetch', target: first.canonicalUrl, outcome: 'ok', details: { bytes: 2048 } });

        // Simulate process restart by reopening SQLite DB
        store.close();
        store = new ResearchJobStore(dbPath);
        const resumable = store.listResumableJobs();
        expect(resumable).toHaveLength(1);
        expect(resumable[0].id).toBe(job.id);
        expect(resumable[0].status).toBe('extracting');
        expect(resumable[0].pagesRead).toBe(1);
        expect(resumable[0].bytesDownloaded).toBe(2048);
        expect(store.listReceipts(job.id, 'fetch')).toHaveLength(1);
    });
});
