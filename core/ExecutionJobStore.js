// ═══════════════════════════════════════════════════════════════════════════
// ExecutionJobStore.js — Durable SQLite WAL store for execution tasks & outbox
// Guarantees task results survive process restarts, dropped sockets, and client disconnects.
// ═══════════════════════════════════════════════════════════════════════════

import Database from 'better-sqlite3';
import { randomUUID } from 'crypto';
import path from 'path';
import fs from 'fs';

const DEFAULT_DB_PATH = path.join(process.cwd(), '.max', 'execution-jobs.db');

export const VALID_STATUSES = new Set([
    'queued',
    'planning',
    'executing',
    'awaiting_approval',
    'verifying',
    'reporting',
    'running',
    'completed',
    'failed',
    'blocked',
    'incomplete',
    'cancelled'
]);

export const TERMINAL_STATUSES = new Set([
    'completed',
    'failed',
    'blocked',
    'incomplete',
    'cancelled'
]);

export function isOutwardToolAction(tool = '', action = '') {
    const t = String(tool || '').toLowerCase();
    const a = String(action || '').toLowerCase();
    return (t === 'git' && a === 'push')
        || (t === 'email' && ['send', 'reply', 'broadcast'].includes(a))
        || (t === 'discord' && ['send', 'reply', 'senddm', 'broadcast'].includes(a))
        || (t === 'soma' && a === 'swarm_deploy');
}

export class ExecutionJobStore {
    /**
     * @param {Object} [options]
     * @param {string} [options.dbPath] - Database file path or ':memory:'
     */
    constructor(options = {}) {
        this.dbPath = options.dbPath || DEFAULT_DB_PATH;
        
        if (this.dbPath !== ':memory:') {
            const dir = path.dirname(this.dbPath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
        }

        this.db = new Database(this.dbPath);
        if (this.dbPath !== ':memory:') {
            this.db.pragma('journal_mode = WAL');
        }
        this.db.pragma('synchronous = NORMAL');

        this._initSchema();
        this._prepareStatements();
    }

    _initSchema() {
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS execution_jobs (
                job_id TEXT PRIMARY KEY,
                goal_id TEXT,
                task TEXT NOT NULL,
                status TEXT NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                started_at INTEGER,
                completed_at INTEGER,
                summary TEXT,
                evidence_json TEXT,
                tools_used_json TEXT,
                tool_results_json TEXT,
                verification_json TEXT,
                error TEXT,
                next_step TEXT,
                reporting_json TEXT,
                heartbeat_at INTEGER,
                approval_json TEXT
            );

            CREATE INDEX IF NOT EXISTS idx_execution_jobs_status ON execution_jobs(status, updated_at);
            CREATE INDEX IF NOT EXISTS idx_execution_task_history ON execution_jobs(task, updated_at);
            CREATE INDEX IF NOT EXISTS idx_execution_jobs_goal ON execution_jobs(goal_id);

            CREATE TABLE IF NOT EXISTS notification_outbox (
                id TEXT PRIMARY KEY,
                job_id TEXT NOT NULL,
                channel TEXT NOT NULL,
                event TEXT NOT NULL,
                payload_json TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                attempts INTEGER NOT NULL DEFAULT 0,
                max_attempts INTEGER NOT NULL DEFAULT 3,
                last_error TEXT,
                next_attempt_at INTEGER NOT NULL,
                created_at INTEGER NOT NULL,
                updated_at INTEGER NOT NULL,
                UNIQUE(job_id, channel, event)
            );

            CREATE INDEX IF NOT EXISTS idx_outbox_pending ON notification_outbox(status, next_attempt_at);

            CREATE TABLE IF NOT EXISTS execution_idempotency (
                idempotency_key TEXT PRIMARY KEY,
                job_id TEXT NOT NULL,
                payload_hash TEXT,
                created_at INTEGER NOT NULL,
                FOREIGN KEY (job_id) REFERENCES execution_jobs(job_id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_execution_idempotency_key ON execution_idempotency(idempotency_key);
        `);

        try {
            this.db.exec(`ALTER TABLE execution_idempotency ADD COLUMN payload_hash TEXT;`);
        } catch {}

        try {
            this.db.exec(`ALTER TABLE execution_jobs ADD COLUMN approval_json TEXT;`);
        } catch {}

        try {
            this.db.exec(`ALTER TABLE execution_jobs ADD COLUMN environment TEXT DEFAULT 'production';`);
        } catch {}
        try {
            this.db.exec(`ALTER TABLE execution_jobs ADD COLUMN visibility TEXT DEFAULT 'user';`);
        } catch {}
        try {
            this.db.exec(`ALTER TABLE execution_jobs ADD COLUMN source TEXT DEFAULT 'api';`);
        } catch {}
        try {
            this.db.exec(`ALTER TABLE execution_jobs ADD COLUMN owner TEXT DEFAULT 'MAX';`);
        } catch {}
    }

    _prepareStatements() {
        this.stmts = {
            insertJob: this.db.prepare(`
                INSERT INTO execution_jobs (
                    job_id, goal_id, task, status, created_at, updated_at,
                    started_at, completed_at, summary, evidence_json,
                    tools_used_json, tool_results_json, verification_json,
                    error, next_step, reporting_json, heartbeat_at, approval_json,
                    environment, visibility, source, owner
                ) VALUES (
                    @job_id, @goal_id, @task, @status, @created_at, @updated_at,
                    @started_at, @completed_at, @summary, @evidence_json,
                    @tools_used_json, @tool_results_json, @verification_json,
                    @error, @next_step, @reporting_json, @heartbeat_at, @approval_json,
                    @environment, @visibility, @source, @owner
                )
            `),
            getJob: this.db.prepare(`
                SELECT * FROM execution_jobs WHERE job_id = ?
            `),
            getJobByGoal: this.db.prepare(`
                SELECT * FROM execution_jobs WHERE goal_id = ? ORDER BY created_at DESC LIMIT 1
            `),
            updateHeartbeat: this.db.prepare(`
                UPDATE execution_jobs SET heartbeat_at = ?, updated_at = ? WHERE job_id = ?
            `),
            listRunning: this.db.prepare(`
                SELECT * FROM execution_jobs WHERE status IN ('running', 'queued', 'planning', 'executing', 'awaiting_approval', 'verifying', 'reporting')
            `),
            listActiveUserJobs: this.db.prepare(`
                SELECT * FROM execution_jobs
                WHERE environment = 'production'
                  AND visibility = 'user'
                  AND owner = ?
                  AND status IN ('queued', 'planning', 'executing', 'awaiting_approval', 'verifying', 'reporting')
                ORDER BY created_at DESC
            `),
            updateStatusAndResult: this.db.prepare(`
                UPDATE execution_jobs SET
                    status = COALESCE(@status, status),
                    updated_at = @updated_at,
                    started_at = COALESCE(@started_at, started_at),
                    completed_at = COALESCE(@completed_at, completed_at),
                    summary = COALESCE(@summary, summary),
                    evidence_json = COALESCE(@evidence_json, evidence_json),
                    tools_used_json = COALESCE(@tools_used_json, tools_used_json),
                    tool_results_json = COALESCE(@tool_results_json, tool_results_json),
                    verification_json = COALESCE(@verification_json, verification_json),
                    error = COALESCE(@error, error),
                    next_step = COALESCE(@next_step, next_step),
                    reporting_json = COALESCE(@reporting_json, reporting_json),
                    heartbeat_at = COALESCE(@heartbeat_at, heartbeat_at),
                    approval_json = CASE WHEN @has_approval = 1 THEN @approval_json ELSE approval_json END
                WHERE job_id = @job_id
            `),
            enqueueOutbox: this.db.prepare(`
                INSERT INTO notification_outbox (
                    id, job_id, channel, event, payload_json, status,
                    attempts, max_attempts, last_error, next_attempt_at,
                    created_at, updated_at
                ) VALUES (
                    @id, @job_id, @channel, @event, @payload_json, 'pending',
                    0, @max_attempts, NULL, @next_attempt_at,
                    @created_at, @updated_at
                )
                ON CONFLICT(job_id, channel, event) DO NOTHING
            `),
            getPendingOutbox: this.db.prepare(`
                SELECT * FROM notification_outbox
                WHERE status = 'pending' AND next_attempt_at <= ?
                ORDER BY next_attempt_at ASC
                LIMIT ?
            `),
            markOutboxDelivered: this.db.prepare(`
                UPDATE notification_outbox
                SET status = 'delivered', updated_at = ?
                WHERE id = ?
            `),
            markOutboxFailedAttempt: this.db.prepare(`
                UPDATE notification_outbox
                SET attempts = attempts + 1,
                    last_error = @last_error,
                    next_attempt_at = @next_attempt_at,
                    status = CASE WHEN attempts + 1 >= max_attempts THEN 'failed' ELSE 'pending' END,
                    updated_at = @updated_at
                WHERE id = @id
            `),
            getOutboxItem: this.db.prepare(`
                SELECT * FROM notification_outbox WHERE id = ?
            `),
            getOutboxForJob: this.db.prepare(`
                SELECT * FROM notification_outbox WHERE job_id = ?
            `),
            getIdempotentRecord: this.db.prepare(`
                SELECT i.idempotency_key, i.job_id, i.payload_hash, i.created_at,
                       j.job_id AS j_job_id, j.goal_id, j.task, j.status, j.created_at AS j_created_at,
                       j.updated_at, j.started_at, j.completed_at, j.summary, j.evidence_json,
                       j.tools_used_json, j.tool_results_json, j.verification_json, j.error,
                       j.next_step, j.reporting_json, j.heartbeat_at
                FROM execution_idempotency i
                LEFT JOIN execution_jobs j ON i.job_id = j.job_id
                WHERE i.idempotency_key = ?
            `),
            recordIdempotency: this.db.prepare(`
                INSERT INTO execution_idempotency (idempotency_key, job_id, payload_hash, created_at)
                VALUES (?, ?, ?, ?)
            `)
        };
    }

    /**
     * Create a new durable execution job.
     */
    createJob(params = {}) {
        const now = Date.now();
        const jobId = params.jobId || `job_${now}_${randomUUID().slice(0, 8)}`;
        const status = params.status || 'queued';

        if (!VALID_STATUSES.has(status)) {
            throw new Error(`Invalid job status: ${status}`);
        }

        const defaultReporting = {
            websocket: 'pending',
            sse: 'pending',
            notifier: 'pending',
            discord: 'pending',
            ...(params.reporting || {})
        };

        const record = {
            job_id: jobId,
            goal_id: params.goalId || null,
            task: String(params.task || '').trim(),
            status,
            created_at: params.createdAt || now,
            updated_at: params.updatedAt || now,
            started_at: params.startedAt || (status === 'running' ? now : null),
            completed_at: params.completedAt || null,
            summary: params.summary || null,
            evidence_json: JSON.stringify(params.evidence || []),
            tools_used_json: JSON.stringify(params.toolsUsed || []),
            tool_results_json: JSON.stringify(params.toolResults || []),
            verification_json: JSON.stringify(params.verification || {}),
            error: params.error || null,
            next_step: params.nextStep || null,
            reporting_json: JSON.stringify(defaultReporting),
            heartbeat_at: params.heartbeatAt || (status === 'running' ? now : null),
            approval_json: params.approval ? JSON.stringify(params.approval) : null,
            environment: params.environment || (params.userVisible === false || params.visibility === 'internal' ? 'test' : 'production'),
            visibility: params.visibility || (params.userVisible === false || params.environment === 'test' ? 'internal' : 'user'),
            source: params.source || 'api',
            owner: params.owner || 'MAX'
        };

        this.stmts.insertJob.run(record);
        return this.getJob(jobId);
    }

    /**
     * Retrieve a normalized job record by jobId.
     */
    getJob(jobId) {
        if (!jobId) return null;
        const row = this.stmts.getJob.get(jobId);
        if (!row) return null;
        return this._deserializeJob(row);
    }

    /**
     * Retrieve job by associated goalId.
     */
    getJobByGoalId(goalId) {
        if (!goalId) return null;
        const row = this.stmts.getJobByGoal.get(goalId);
        if (!row) return null;
        return this._deserializeJob(row);
    }

    /**
     * Update job state and fields durably.
     */
    updateJob(jobId, updates = {}) {
        const existing = this.getJob(jobId);
        if (!existing) {
            throw new Error(`Job not found: ${jobId}`);
        }

        const now = Date.now();
        const nextStatus = updates.status || existing.status;
        if (!VALID_STATUSES.has(nextStatus)) {
            throw new Error(`Invalid job status: ${nextStatus}`);
        }
        if (TERMINAL_STATUSES.has(existing.status)
            && updates.status !== undefined
            && updates.status !== existing.status
            && updates.allowTerminalOverride !== true) {
            throw new Error(`Illegal transition from terminal status "${existing.status}" to "${updates.status}" for job ${jobId}`);
        }

        let startedAt = updates.startedAt !== undefined ? updates.startedAt : existing.startedAt;
        if (nextStatus === 'running' && !startedAt) {
            startedAt = now;
        }

        let completedAt = updates.completedAt !== undefined ? updates.completedAt : existing.completedAt;
        if (['completed', 'failed', 'blocked', 'incomplete', 'cancelled'].includes(nextStatus) && !completedAt) {
            completedAt = now;
        }

        let reporting = existing.reporting;
        if (updates.reporting) {
            reporting = { ...existing.reporting, ...updates.reporting };
        }

        const hasApproval = updates.approval !== undefined;
        let approvalJson = null;
        if (hasApproval) {
            approvalJson = updates.approval ? JSON.stringify(updates.approval) : null;
        }

        const params = {
            job_id: jobId,
            status: nextStatus,
            updated_at: now,
            started_at: startedAt,
            completed_at: completedAt,
            summary: updates.summary !== undefined ? updates.summary : existing.summary,
            evidence_json: updates.evidence !== undefined ? JSON.stringify(updates.evidence) : JSON.stringify(existing.evidence),
            tools_used_json: updates.toolsUsed !== undefined ? JSON.stringify(updates.toolsUsed) : JSON.stringify(existing.toolsUsed),
            tool_results_json: updates.toolResults !== undefined ? JSON.stringify(updates.toolResults) : JSON.stringify(existing.toolResults),
            verification_json: updates.verification !== undefined ? JSON.stringify(updates.verification) : JSON.stringify(existing.verification),
            error: updates.error !== undefined ? updates.error : existing.error,
            next_step: updates.nextStep !== undefined ? updates.nextStep : existing.nextStep,
            reporting_json: JSON.stringify(reporting),
            heartbeat_at: updates.heartbeatAt !== undefined ? updates.heartbeatAt : (nextStatus === 'running' ? now : existing.heartbeatAt),
            has_approval: hasApproval ? 1 : 0,
            approval_json: approvalJson
        };

        this.stmts.updateStatusAndResult.run(params);
        return this.getJob(jobId);
    }

    /**
     * Touch the heartbeat timestamp for an active job.
     */
    updateHeartbeat(jobId) {
        const now = Date.now();
        this.stmts.updateHeartbeat.run(now, now, jobId);
    }

    /**
     * Update a specific channel delivery status in the reporting object.
     */
    updateReportingStatus(jobId, channel, status) {
        const job = this.getJob(jobId);
        if (!job) return null;
        const reporting = { ...job.reporting, [channel]: status };
        return this.updateJob(jobId, { reporting });
    }

    /**
     * List all currently running jobs.
     * @returns {Array<Object>}
     */
    listRunning() {
        return this.stmts.listRunning.all().map(r => this._deserializeJob(r));
    }

    /**
     * List all active production user jobs with fresh heartbeats.
     * Excludes test jobs, internal audit jobs, stale jobs, and completed/failed/blocked jobs.
     * @param {Object} [options]
     * @param {string} [options.owner='MAX']
     * @param {number} [options.maxHeartbeatStaleMs=60000]
     * @returns {Array<Object>}
     */
    listActiveUserJobs({ owner = 'MAX', maxHeartbeatStaleMs = 60000 } = {}) {
        const now = Date.now();
        const rows = this.stmts.listActiveUserJobs.all(owner);
        return rows.map(r => this._deserializeJob(r)).filter(job => {
            const lastActive = job.heartbeatAt || job.startedAt || job.updatedAt || job.createdAt;
            if (now - lastActive > maxHeartbeatStaleMs) {
                return false;
            }
            if (/infinite reasoning|2-step pipeline|poisoned task|adversarial/i.test(job.task)) {
                return false;
            }
            return true;
        });
    }

    /** Recent user work, excluding internal test traffic. */
    listRecentUserJobs({ owner = 'MAX', source = null, limit = 5 } = {}) {
        return this.db.prepare(`SELECT * FROM execution_jobs
            WHERE owner = ? AND environment = 'production' AND visibility = 'user'
              AND (? IS NULL OR source = ?)
            ORDER BY created_at DESC LIMIT ?`).all(owner, source, source, Math.min(50, Math.max(1, Number(limit) || 5)))
            .map(row => this._deserializeJob(row));
    }

    /** Mark abandoned non-terminal jobs incomplete, retaining their evidence. */
    recoverStaleJobs(thresholdMs = 60000) {
        const now = Date.now();
        const running = this.stmts.listRunning.all();
        const recovered = [];

        for (const row of running) {
            const job = this._deserializeJob(row);
            const lastActive = job.heartbeatAt || job.startedAt || job.updatedAt || job.createdAt;
            if (now - lastActive > thresholdMs) {
                console.warn(`[ExecutionJobStore] Recovering stale job ${job.jobId} (status: ${job.status} -> incomplete)`);
                const outwardReceipts = (job.toolResults || []).filter(r =>
                    r?.outwardAction === true || isOutwardToolAction(r?.tool, r?.action)
                );
                const outwardActionOccurred = outwardReceipts.length > 0;
                const localModified = (job.toolResults || []).some(r =>
                    r?.success === true && r?.tool === 'file' && ['write', 'patch', 'replace', 'delete'].includes(r?.action)
                );
                const restartReconciliation = {
                    recoveredAt: now,
                    previousStatus: job.status,
                    outwardActionOccurred,
                    outwardTools: outwardReceipts.map(r => `${r.tool}.${r.action}`),
                    localModified,
                    safeToRetry: !outwardActionOccurred,
                    decision: outwardActionOccurred
                        ? 'needs_review_outward_action'
                        : (localModified ? 'inspect_before_retry' : 'safe_to_retry')
                };
                const updated = this.updateJob(job.jobId, {
                    status: 'incomplete',
                    error: 'Process restarted or job heartbeat went stale before task finished',
                    completedAt: now,
                    approval: null,
                    verification: {
                        ...(job.verification || {}),
                        restartReconciliation
                    },
                    summary: job.summary || 'Task was interrupted by process restart or crash.'
                });
                recovered.push(updated);
            }
        }

        return recovered;
    }

    /**
     * Enqueue an external notification to the outbox with idempotency.
     */
    enqueueNotification({ jobId, channel, event, payload, maxAttempts = 3, nextAttemptAt = Date.now() }) {
        const id = `outbox_${Date.now()}_${randomUUID().slice(0, 8)}`;
        const now = Date.now();
        
        this.stmts.enqueueOutbox.run({
            id,
            job_id: jobId,
            channel,
            event,
            payload_json: JSON.stringify(payload || {}),
            max_attempts: maxAttempts,
            next_attempt_at: nextAttemptAt,
            created_at: now,
            updated_at: now
        });

        return id;
    }

    /**
     * Retrieve pending outbox items ready for dispatch.
     */
    getPendingNotifications(limit = 10) {
        const now = Date.now();
        const rows = this.stmts.getPendingOutbox.all(now, limit);
        return rows.map(r => ({
            id: r.id,
            jobId: r.job_id,
            channel: r.channel,
            event: r.event,
            payload: JSON.parse(r.payload_json || '{}'),
            status: r.status,
            attempts: r.attempts,
            maxAttempts: r.max_attempts,
            lastError: r.last_error,
            nextAttemptAt: r.next_attempt_at,
            createdAt: r.created_at,
            updatedAt: r.updated_at
        }));
    }

    /**
     * Mark an outbox item as delivered.
     */
    markNotificationDelivered(id) {
        const now = Date.now();
        this.stmts.markOutboxDelivered.run(now, id);
        const item = this.stmts.getOutboxItem.get(id);
        if (item) {
            this.updateReportingStatus(item.job_id, item.channel, 'sent');
        }
    }

    /**
     * Record a failed delivery attempt with exponential backoff.
     */
    markNotificationFailed(id, errorMsg, backoffMs = 5000) {
        const now = Date.now();
        const nextAttemptAt = now + backoffMs;
        this.stmts.markOutboxFailedAttempt.run({
            id,
            last_error: String(errorMsg || 'Delivery error'),
            next_attempt_at: nextAttemptAt,
            updated_at: now
        });

        const item = this.stmts.getOutboxItem.get(id);
        if (item && item.status === 'failed') {
            this.updateReportingStatus(item.job_id, item.channel, 'failed');
        }
    }

    /**
     * Get all outbox items for a specific job.
     */
    getOutboxForJob(jobId) {
        return this.stmts.getOutboxForJob.all(jobId).map(r => ({
            id: r.id,
            jobId: r.job_id,
            channel: r.channel,
            event: r.event,
            payload: JSON.parse(r.payload_json || '{}'),
            status: r.status,
            attempts: r.attempts,
            maxAttempts: r.max_attempts,
            lastError: r.last_error
        }));
    }

    /**
     * Retrieve an existing idempotency record and its associated job.
     * @param {string} idempotencyKey
     * @returns {{ idempotencyKey: string, jobId: string, payloadHash: string, job: Object|null }|null}
     */
    getIdempotencyRecord(idempotencyKey) {
        if (!idempotencyKey) return null;
        const row = this.stmts.getIdempotentRecord.get(String(idempotencyKey));
        if (!row) return null;
        return {
            idempotencyKey: row.idempotency_key,
            jobId: row.job_id,
            payloadHash: row.payload_hash || '',
            job: row.task ? this._deserializeJob({
                job_id: row.j_job_id,
                goal_id: row.goal_id,
                task: row.task,
                status: row.status,
                created_at: row.j_created_at,
                updated_at: row.updated_at,
                started_at: row.started_at,
                completed_at: row.completed_at,
                summary: row.summary,
                evidence_json: row.evidence_json,
                tools_used_json: row.tools_used_json,
                tool_results_json: row.tool_results_json,
                verification_json: row.verification_json,
                error: row.error,
                next_step: row.next_step,
                reporting_json: row.reporting_json,
                heartbeat_at: row.heartbeat_at
            }) : null
        };
    }

    /**
     * Retrieve an existing execution job by its idempotency key.
     * @param {string} idempotencyKey
     * @returns {Object|null}
     */
    getJobByIdempotencyKey(idempotencyKey) {
        const record = this.getIdempotencyRecord(idempotencyKey);
        return record ? record.job : null;
    }

    /**
     * Atomically associate an idempotency key with an execution job ID and payload hash.
     * Returns true if successfully inserted, false if a conflict occurred (key already exists).
     * @param {string} idempotencyKey
     * @param {string} jobId
     * @param {string} [payloadHash='']
     * @returns {boolean}
     */
    recordIdempotency(idempotencyKey, jobId, payloadHash = '') {
        if (!idempotencyKey || !jobId) return false;
        try {
            this.stmts.recordIdempotency.run(String(idempotencyKey), String(jobId), String(payloadHash || ''), Date.now());
            return true;
        } catch (err) {
            return false;
        }
    }

    /**
     * Atomically get existing job by idempotency key or create a new job within a transaction.
     * Guarantees SQLite WAL serialization, foreign key integrity, and payload hash matching.
     * @param {Object} params
     * @returns {{ isDuplicate: boolean, isConflict?: boolean, job?: Object }}
     */
    createOrGetIdempotentJob(params = {}) {
        const { idempotencyKey, payloadHash = '' } = params;
        if (!idempotencyKey) {
            const job = this.createJob(params);
            return { isDuplicate: false, job };
        }

        const txn = this.db.transaction(() => {
            const existingRow = this.stmts.getIdempotentRecord.get(String(idempotencyKey));
            if (existingRow) {
                if (existingRow.payload_hash && existingRow.payload_hash !== payloadHash) {
                    return { isConflict: true, payloadMismatch: true };
                }
                const job = existingRow.task ? this._deserializeJob({
                    job_id: existingRow.j_job_id,
                    goal_id: existingRow.goal_id,
                    task: existingRow.task,
                    status: existingRow.status,
                    created_at: existingRow.j_created_at,
                    updated_at: existingRow.updated_at,
                    started_at: existingRow.started_at,
                    completed_at: existingRow.completed_at,
                    summary: existingRow.summary,
                    evidence_json: existingRow.evidence_json,
                    tools_used_json: existingRow.tools_used_json,
                    tool_results_json: existingRow.tool_results_json,
                    verification_json: existingRow.verification_json,
                    error: existingRow.error,
                    next_step: existingRow.next_step,
                    reporting_json: existingRow.reporting_json,
                    heartbeat_at: existingRow.heartbeat_at
                }) : this.getJob(existingRow.job_id);
                return { isDuplicate: true, job };
            }

            const now = Date.now();
            const jobId = params.jobId || `job_${now}_${randomUUID().slice(0, 8)}`;
            const defaultReporting = {
                websocket: 'pending',
                sse: 'pending',
                notifier: 'pending',
                discord: 'pending',
                ...(params.reporting || {})
            };
            const record = {
                job_id: jobId,
                goal_id: params.goalId || null,
                task: String(params.task || '').trim(),
                status: params.status || 'queued',
                created_at: params.createdAt || now,
                updated_at: params.updatedAt || now,
                started_at: params.startedAt || null,
                completed_at: params.completedAt || null,
                summary: params.summary || null,
                evidence_json: JSON.stringify(params.evidence || []),
                tools_used_json: JSON.stringify(params.toolsUsed || []),
                tool_results_json: JSON.stringify(params.toolResults || []),
                verification_json: JSON.stringify(params.verification || {}),
                error: params.error || null,
                next_step: params.nextStep || null,
                reporting_json: JSON.stringify(defaultReporting),
                heartbeat_at: params.heartbeatAt || null,
                approval_json: params.approval ? JSON.stringify(params.approval) : null,
                environment: params.environment || (params.userVisible === false || params.visibility === 'internal' ? 'test' : 'production'),
                visibility: params.visibility || (params.userVisible === false || params.environment === 'test' ? 'internal' : 'user'),
                source: params.source || 'api',
                owner: params.owner || 'MAX'
            };
            this.stmts.insertJob.run(record);
            this.stmts.recordIdempotency.run(String(idempotencyKey), jobId, String(payloadHash || ''), now);
            const job = this._deserializeJob(record);
            return { isDuplicate: false, job };
        });

        return txn();
    }

    close() {
        try {
            this.db.close();
        } catch {}
    }

    _deserializeJob(row) {
        return {
            jobId: row.job_id,
            goalId: row.goal_id,
            task: row.task,
            status: row.status,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
            startedAt: row.started_at,
            completedAt: row.completed_at,
            summary: row.summary,
            evidence: JSON.parse(row.evidence_json || '[]'),
            toolsUsed: JSON.parse(row.tools_used_json || '[]'),
            toolResults: JSON.parse(row.tool_results_json || '[]'),
            verification: JSON.parse(row.verification_json || '{}'),
            error: row.error,
            nextStep: row.next_step,
            reporting: JSON.parse(row.reporting_json || '{}'),
            heartbeatAt: row.heartbeat_at,
            approval: row.approval_json ? JSON.parse(row.approval_json) : null,
            environment: row.environment || 'production',
            visibility: row.visibility || 'user',
            source: row.source || 'api',
            owner: row.owner || 'MAX'
        };
    }
}
