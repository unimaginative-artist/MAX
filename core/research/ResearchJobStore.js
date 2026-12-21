// ═══════════════════════════════════════════════════════════════════════════
// ResearchJobStore.js — Durable SQLite store for autonomous web research jobs
// Tracks all 12 lifecycle states, checkpoints, deduplicated URLs/sources,
// extracted claims, contradictions, execution receipts, and restart recovery.
// ═══════════════════════════════════════════════════════════════════════════

import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { canonicalizeUrl } from './ResearchScope.js';

export const RESEARCH_STATUSES = Object.freeze([
    'queued',
    'planning',
    'searching',
    'reading',
    'extracting',
    'comparing',
    'synthesizing',
    'verifying',
    'completed',
    'paused',
    'blocked',
    'failed'
]);

const VALID_STATUS_SET = new Set(RESEARCH_STATUSES);
const ACTIVE_STATUSES = new Set([
    'queued',
    'planning',
    'searching',
    'reading',
    'extracting',
    'comparing',
    'synthesizing',
    'verifying'
]);

function safeJsonParse(raw, fallback = null) {
    if (raw == null) return fallback;
    try {
        return JSON.parse(raw);
    } catch {
        return fallback;
    }
}

export class ResearchJobStore {
    constructor(dbPath = path.join(process.cwd(), '.max', 'research-jobs.db')) {
        this.dbPath = dbPath;
        if (dbPath !== ':memory:') {
            fs.mkdirSync(path.dirname(dbPath), { recursive: true });
        }
        this.db = new Database(dbPath);
        this.db.pragma('journal_mode = WAL');
        this.db.pragma('foreign_keys = ON');
        this._initSchema();
    }

    _initSchema() {
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS research_jobs (
                id TEXT PRIMARY KEY,
                status TEXT NOT NULL,
                request TEXT NOT NULL,
                question TEXT NOT NULL,
                topic TEXT NOT NULL,
                scope_json TEXT NOT NULL,
                origin_json TEXT NOT NULL DEFAULT '{}',
                checkpoint_json TEXT NOT NULL DEFAULT '{}',
                queries_json TEXT NOT NULL DEFAULT '[]',
                report_path TEXT,
                report_verified INTEGER NOT NULL DEFAULT 0,
                summary_text TEXT,
                bytes_downloaded INTEGER NOT NULL DEFAULT 0,
                pages_read INTEGER NOT NULL DEFAULT 0,
                pages_skipped INTEGER NOT NULL DEFAULT 0,
                failures_count INTEGER NOT NULL DEFAULT 0,
                next_action TEXT,
                error TEXT,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                started_at INTEGER,
                completed_at INTEGER
            );

            CREATE TABLE IF NOT EXISTS research_sources (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                job_id TEXT NOT NULL REFERENCES research_jobs(id) ON DELETE CASCADE,
                source_ref TEXT,
                url TEXT NOT NULL,
                canonical_url TEXT NOT NULL,
                domain TEXT NOT NULL,
                title TEXT,
                published_date TEXT,
                source_type TEXT DEFAULT 'web',
                depth INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL, -- queued | read | skipped | blocked | failed | duplicate
                skip_reason TEXT,
                http_status INTEGER,
                content_type TEXT,
                content_hash TEXT,
                bytes_downloaded INTEGER NOT NULL DEFAULT 0,
                security_verdict TEXT DEFAULT 'clean',
                injection_findings_json TEXT DEFAULT '[]',
                extracted_text TEXT,
                links_json TEXT DEFAULT '[]',
                fetched_at INTEGER,
                created_at INTEGER NOT NULL,
                UNIQUE(job_id, canonical_url)
            );

            CREATE TABLE IF NOT EXISTS research_claims (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                job_id TEXT NOT NULL REFERENCES research_jobs(id) ON DELETE CASCADE,
                claim_hash TEXT NOT NULL,
                claim_text TEXT NOT NULL,
                category TEXT NOT NULL DEFAULT 'finding', -- finding | figure | date | definition | limitation | question
                polarity TEXT NOT NULL DEFAULT 'neutral', -- supports | refutes | neutral | mixed
                topic_key TEXT NOT NULL DEFAULT '',
                source_ref TEXT NOT NULL,
                source_url TEXT NOT NULL,
                quote TEXT,
                confidence REAL NOT NULL DEFAULT 0.7,
                created_at INTEGER NOT NULL,
                UNIQUE(job_id, claim_hash, source_ref)
            );

            CREATE TABLE IF NOT EXISTS research_contradictions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                job_id TEXT NOT NULL REFERENCES research_jobs(id) ON DELETE CASCADE,
                topic_key TEXT NOT NULL,
                summary TEXT NOT NULL,
                claim_a TEXT NOT NULL,
                source_a TEXT NOT NULL,
                claim_b TEXT NOT NULL,
                source_b TEXT NOT NULL,
                created_at INTEGER NOT NULL
            );

            CREATE TABLE IF NOT EXISTS research_receipts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                job_id TEXT NOT NULL REFERENCES research_jobs(id) ON DELETE CASCADE,
                action TEXT NOT NULL, -- search | fetch | robots | extract | write_report | verify_report | notify | checkpoint
                target TEXT NOT NULL,
                outcome TEXT NOT NULL, -- ok | skipped | blocked | failed
                details_json TEXT NOT NULL DEFAULT '{}',
                created_at INTEGER NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_research_jobs_status ON research_jobs(status, updated_at);
            CREATE INDEX IF NOT EXISTS idx_research_sources_job_status ON research_sources(job_id, status);
            CREATE INDEX IF NOT EXISTS idx_research_sources_hash ON research_sources(job_id, content_hash);
            CREATE INDEX IF NOT EXISTS idx_research_receipts_job ON research_receipts(job_id, action);
        `);
    }

    createJob({ request, scope, origin = {} }) {
        const now = Date.now();
        const id = `res_${now.toString(36)}_${crypto.randomBytes(3).toString('hex')}`;
        const stmt = this.db.prepare(`
            INSERT INTO research_jobs (
                id, status, request, question, topic, scope_json, origin_json,
                checkpoint_json, queries_json, created_at, updated_at
            ) VALUES (?, 'queued', ?, ?, ?, ?, ?, ?, '[]', ?, ?)
        `);
        stmt.run(
            id,
            String(request || scope?.rawRequest || ''),
            String(scope?.question || request || ''),
            String(scope?.topic || scope?.question || ''),
            JSON.stringify(scope || {}),
            JSON.stringify(origin || {}),
            JSON.stringify({ phase: 'queued', completedQueries: [], nextSourceRefNum: 1 }),
            now,
            now
        );
        return this.getJob(id);
    }

    getJob(jobId) {
        const row = this.db.prepare('SELECT * FROM research_jobs WHERE id = ?').get(jobId);
        if (!row) return null;
        return {
            id: row.id,
            status: row.status,
            request: row.request,
            question: row.question,
            topic: row.topic,
            scope: safeJsonParse(row.scope_json, {}),
            origin: safeJsonParse(row.origin_json, {}),
            checkpoint: safeJsonParse(row.checkpoint_json, {}),
            queries: safeJsonParse(row.queries_json, []),
            reportPath: row.report_path,
            reportVerified: Boolean(row.report_verified),
            summaryText: row.summary_text,
            bytesDownloaded: row.bytes_downloaded,
            pagesRead: row.pages_read,
            pagesSkipped: row.pages_skipped,
            failuresCount: row.failures_count,
            nextAction: row.next_action,
            error: row.error,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            startedAt: row.started_at,
            completedAt: row.completed_at
        };
    }

    updateStatus(jobId, status, patch = {}) {
        if (!VALID_STATUS_SET.has(status)) {
            throw new Error(`Invalid research status: ${status}`);
        }
        const existing = this.getJob(jobId);
        if (!existing) throw new Error(`Research job not found: ${jobId}`);

        const now = Date.now();
        const checkpoint = patch.checkpoint
            ? { ...existing.checkpoint, ...patch.checkpoint, phase: status }
            : { ...existing.checkpoint, phase: status };

        const startedAt = existing.startedAt || (status !== 'queued' ? now : null);
        const completedAt = ['completed', 'failed', 'blocked'].includes(status)
            ? (patch.completedAt || now)
            : existing.completedAt;

        this.db.prepare(`
            UPDATE research_jobs
            SET status = ?,
                checkpoint_json = ?,
                queries_json = ?,
                report_path = ?,
                report_verified = ?,
                summary_text = ?,
                bytes_downloaded = ?,
                pages_read = ?,
                pages_skipped = ?,
                failures_count = ?,
                next_action = ?,
                error = ?,
                started_at = ?,
                completed_at = ?,
                updated_at = ?
            WHERE id = ?
        `).run(
            status,
            JSON.stringify(checkpoint),
            JSON.stringify(patch.queries ?? existing.queries),
            patch.reportPath !== undefined ? patch.reportPath : existing.reportPath,
            patch.reportVerified !== undefined ? (patch.reportVerified ? 1 : 0) : (existing.reportVerified ? 1 : 0),
            patch.summaryText !== undefined ? patch.summaryText : existing.summaryText,
            patch.bytesDownloaded !== undefined ? patch.bytesDownloaded : existing.bytesDownloaded,
            patch.pagesRead !== undefined ? patch.pagesRead : existing.pagesRead,
            patch.pagesSkipped !== undefined ? patch.pagesSkipped : existing.pagesSkipped,
            patch.failuresCount !== undefined ? patch.failuresCount : existing.failuresCount,
            patch.nextAction !== undefined ? patch.nextAction : existing.nextAction,
            patch.error !== undefined ? patch.error : existing.error,
            startedAt,
            completedAt,
            now,
            jobId
        );

        return this.getJob(jobId);
    }

    enqueueSource(jobId, { url, title = '', sourceType = 'web', depth = 0 }) {
        const canonical = canonicalizeUrl(url);
        let domain = '';
        try {
            domain = new URL(canonical).hostname.toLowerCase();
        } catch {
            domain = 'invalid';
        }
        const now = Date.now();
        const info = this.db.prepare(`
            INSERT OR IGNORE INTO research_sources (
                job_id, url, canonical_url, domain, title, source_type, depth, status, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, 'queued', ?)
        `).run(jobId, String(url || ''), canonical, domain, String(title || ''), sourceType, depth, now);
        return { inserted: info.changes > 0, canonicalUrl: canonical, domain };
    }

    getQueuedSources(jobId, limit = 20) {
        return this.db.prepare(`
            SELECT * FROM research_sources
            WHERE job_id = ? AND status = 'queued'
            ORDER BY depth ASC, id ASC
            LIMIT ?
        `).all(jobId, limit);
    }

    hasContentHash(jobId, contentHash) {
        if (!contentHash) return null;
        return this.db.prepare(`
            SELECT id, source_ref, canonical_url FROM research_sources
            WHERE job_id = ? AND content_hash = ? AND status = 'read'
            LIMIT 1
        `).get(jobId, contentHash) || null;
    }

    recordSourceOutcome(jobId, canonicalUrl, outcome) {
        const now = Date.now();
        const existing = this.db.prepare(
            'SELECT * FROM research_sources WHERE job_id = ? AND canonical_url = ?'
        ).get(jobId, canonicalUrl);
        if (!existing) return null;

        this.db.prepare(`
            UPDATE research_sources
            SET source_ref = COALESCE(?, source_ref),
                title = COALESCE(NULLIF(?, ''), title),
                published_date = COALESCE(?, published_date),
                status = ?,
                skip_reason = ?,
                http_status = ?,
                content_type = ?,
                content_hash = ?,
                bytes_downloaded = ?,
                security_verdict = ?,
                injection_findings_json = ?,
                extracted_text = ?,
                links_json = ?,
                fetched_at = ?
            WHERE id = ?
        `).run(
            outcome.sourceRef ?? null,
            outcome.title ?? '',
            outcome.publishedDate ?? null,
            outcome.status,
            outcome.skipReason ?? null,
            outcome.httpStatus ?? null,
            outcome.contentType ?? null,
            outcome.contentHash ?? null,
            Number(outcome.bytesDownloaded || 0),
            outcome.securityVerdict || 'clean',
            JSON.stringify(outcome.injectionFindings || []),
            outcome.extractedText ?? null,
            JSON.stringify(outcome.links || []),
            now,
            existing.id
        );

        // Recompute job aggregate counters from ground truth in SQLite
        const stats = this.db.prepare(`
            SELECT
                SUM(CASE WHEN status = 'read' THEN 1 ELSE 0 END) AS pages_read,
                SUM(CASE WHEN status IN ('skipped', 'duplicate', 'blocked') THEN 1 ELSE 0 END) AS pages_skipped,
                SUM(CASE WHEN status = 'failed' THEN 1 ELSE 0 END) AS failures_count,
                COALESCE(SUM(bytes_downloaded), 0) AS bytes_downloaded
            FROM research_sources
            WHERE job_id = ?
        `).get(jobId);

        this.db.prepare(`
            UPDATE research_jobs
            SET pages_read = ?, pages_skipped = ?, failures_count = ?, bytes_downloaded = ?, updated_at = ?
            WHERE id = ?
        `).run(
            Number(stats?.pages_read || 0),
            Number(stats?.pages_skipped || 0),
            Number(stats?.failures_count || 0),
            Number(stats?.bytes_downloaded || 0),
            now,
            jobId
        );

        return this.db.prepare('SELECT * FROM research_sources WHERE id = ?').get(existing.id);
    }

    listSources(jobId, status = null) {
        const rows = status
            ? this.db.prepare('SELECT * FROM research_sources WHERE job_id = ? AND status = ? ORDER BY id ASC').all(jobId, status)
            : this.db.prepare('SELECT * FROM research_sources WHERE job_id = ? ORDER BY id ASC').all(jobId);
        return rows.map(r => ({
            id: r.id,
            sourceRef: r.source_ref,
            url: r.url,
            canonicalUrl: r.canonical_url,
            domain: r.domain,
            title: r.title,
            publishedDate: r.published_date,
            sourceType: r.source_type,
            depth: r.depth,
            status: r.status,
            skipReason: r.skip_reason,
            httpStatus: r.http_status,
            contentType: r.content_type,
            contentHash: r.content_hash,
            bytesDownloaded: r.bytes_downloaded,
            securityVerdict: r.security_verdict,
            injectionFindings: safeJsonParse(r.injection_findings_json, []),
            extractedText: r.extracted_text,
            links: safeJsonParse(r.links_json, []),
            fetchedAt: r.fetched_at
        }));
    }

    addClaim(jobId, claim) {
        const normalized = String(claim.claimText || '').toLowerCase().replace(/\s+/g, ' ').trim();
        if (!normalized) return { inserted: false };
        const claimHash = crypto.createHash('sha256').update(normalized).digest('hex').slice(0, 24);
        const info = this.db.prepare(`
            INSERT OR IGNORE INTO research_claims (
                job_id, claim_hash, claim_text, category, polarity, topic_key,
                source_ref, source_url, quote, confidence, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            jobId,
            claimHash,
            String(claim.claimText).trim(),
            claim.category || 'finding',
            claim.polarity || 'neutral',
            String(claim.topicKey || '').toLowerCase().trim(),
            String(claim.sourceRef || ''),
            String(claim.sourceUrl || ''),
            claim.quote ? String(claim.quote).slice(0, 400) : null,
            Number.isFinite(claim.confidence) ? claim.confidence : 0.7,
            Date.now()
        );
        return { inserted: info.changes > 0, claimHash };
    }

    listClaims(jobId) {
        return this.db.prepare(
            'SELECT * FROM research_claims WHERE job_id = ? ORDER BY id ASC'
        ).all(jobId);
    }

    replaceContradictions(jobId, contradictions = []) {
        const tx = this.db.transaction((items) => {
            this.db.prepare('DELETE FROM research_contradictions WHERE job_id = ?').run(jobId);
            const ins = this.db.prepare(`
                INSERT INTO research_contradictions (
                    job_id, topic_key, summary, claim_a, source_a, claim_b, source_b, created_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            `);
            const now = Date.now();
            for (const c of items) {
                ins.run(jobId, c.topicKey || '', c.summary || '', c.claimA || '', c.sourceA || '', c.claimB || '', c.sourceB || '', now);
            }
        });
        tx(contradictions);
    }

    listContradictions(jobId) {
        return this.db.prepare(
            'SELECT * FROM research_contradictions WHERE job_id = ? ORDER BY id ASC'
        ).all(jobId);
    }

    addReceipt(jobId, { action, target, outcome, details = {} }) {
        const info = this.db.prepare(`
            INSERT INTO research_receipts (job_id, action, target, outcome, details_json, created_at)
            VALUES (?, ?, ?, ?, ?, ?)
        `).run(
            jobId,
            String(action || 'unknown'),
            String(target || ''),
            String(outcome || 'ok'),
            JSON.stringify(details || {}),
            Date.now()
        );
        return info.lastInsertRowid;
    }

    listReceipts(jobId, action = null) {
        const rows = action
            ? this.db.prepare('SELECT * FROM research_receipts WHERE job_id = ? AND action = ? ORDER BY id ASC').all(jobId, action)
            : this.db.prepare('SELECT * FROM research_receipts WHERE job_id = ? ORDER BY id ASC').all(jobId);
        return rows.map(r => ({
            id: r.id,
            action: r.action,
            target: r.target,
            outcome: r.outcome,
            details: safeJsonParse(r.details_json, {}),
            createdAt: r.created_at
        }));
    }

    listResumableJobs() {
        const placeholders = [...ACTIVE_STATUSES].map(() => '?').join(',');
        return this.db.prepare(`
            SELECT id FROM research_jobs
            WHERE status IN (${placeholders})
            ORDER BY updated_at ASC
        `).all(...ACTIVE_STATUSES).map(r => this.getJob(r.id));
    }

    listRecentJobs(limit = 10) {
        return this.db.prepare(
            'SELECT id FROM research_jobs ORDER BY updated_at DESC LIMIT ?'
        ).all(limit).map(r => this.getJob(r.id));
    }

    close() {
        try { this.db.close(); } catch {}
    }
}
