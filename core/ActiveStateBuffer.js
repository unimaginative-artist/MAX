// ═══════════════════════════════════════════════════════════════════════════
// ActiveStateBuffer.js — Structured Operational Blackboard for MAX
//
// Maintains live, observable operational state (active tasks, tool receipts,
// system health, pending approvals, and recent failures) with strict TTLs,
// provenance, agent ownership, and zero hidden reasoning or internal monologue.
// ═══════════════════════════════════════════════════════════════════════════

export class ActiveStateBuffer {
    /**
     * @param {Object} [options]
     * @param {number} [options.ttlMs] - Default TTL for active state entries (5 min default)
     * @param {number} [options.maxEvents] - Max rolling events to retain (50 default)
     */
    constructor(options = {}) {
        this.ttlMs = options.ttlMs || 5 * 60 * 1000;
        this.maxEvents = options.maxEvents || 50;

        this.activeTasks = new Map();       // jobId -> taskRecord
        this.recentEvents = [];             // rolling event list
        this.pendingApprovals = new Map();  // jobId -> approvalRecord
        this.lastFailures = [];             // rolling failure list (max 10)

        this.systemHealth = {
            max: {
                status: 'healthy',
                checkedAt: Date.now(),
                ready: true
            },
            soma: {
                status: 'unknown',
                reachable: false,
                checkedAt: 0,
                activeGoalsCount: 0
            }
        };
    }

    // ── Task Lifecycle Events ─────────────────────────────────────────────

    recordTaskCreated({
        jobId,
        agent = 'MAX',
        task,
        environment = 'production',
        visibility = 'user',
        source = 'system',
        owner = 'MAX'
    }) {
        if (!jobId) return;
        const now = Date.now();
        const entry = {
            jobId,
            agent,
            task: String(task || '').slice(0, 300),
            status: 'queued',
            currentStep: null,
            environment,
            visibility,
            source,
            owner,
            createdAt: now,
            updatedAt: now,
            expiresAt: now + this.ttlMs,
            isTest: environment === 'test' || visibility === 'internal'
        };

        this.activeTasks.set(jobId, entry);
        this._pushEvent({
            type: 'task_created',
            jobId,
            agent,
            status: 'queued',
            timestamp: now,
            isTest: entry.isTest
        });
    }

    recordTaskStarted({ jobId, agent = 'MAX', step = null }) {
        const task = this.activeTasks.get(jobId);
        const now = Date.now();
        if (task) {
            task.status = 'executing';
            task.currentStep = step;
            task.updatedAt = now;
            task.expiresAt = now + this.ttlMs;
        }

        this._pushEvent({
            type: 'task_started',
            jobId,
            agent,
            step,
            timestamp: now,
            isTest: task?.isTest || false
        });
    }

    recordToolStarted({ jobId, agent = 'MAX', tool, action }) {
        const task = this.activeTasks.get(jobId);
        const now = Date.now();
        if (task) {
            task.currentStep = `${tool}.${action}`;
            task.updatedAt = now;
            task.expiresAt = now + this.ttlMs;
        }

        this._pushEvent({
            type: 'tool_started',
            jobId,
            agent,
            tool,
            action,
            timestamp: now,
            isTest: task?.isTest || false
        });
    }

    recordToolCompleted({ jobId, agent = 'MAX', tool, action, success, summary = null, error = null }) {
        const task = this.activeTasks.get(jobId);
        const now = Date.now();
        if (task) {
            task.updatedAt = now;
            task.expiresAt = now + this.ttlMs;
        }

        const event = {
            type: 'tool_completed',
            jobId,
            agent,
            tool,
            action,
            success: Boolean(success),
            summary: summary ? String(summary).slice(0, 200) : null,
            error: error ? String(error).slice(0, 200) : null,
            timestamp: now,
            isTest: task?.isTest || false
        };

        this._pushEvent(event);
        if (!success && error) {
            this._pushFailure({
                jobId,
                agent,
                tool: `${tool}.${action}`,
                error: String(error).slice(0, 300),
                timestamp: now,
                isTest: task?.isTest || false
            });
        }
    }

    recordVerification({ jobId, agent = 'MAX', passed, reason = '' }) {
        const task = this.activeTasks.get(jobId);
        const now = Date.now();
        if (task) {
            task.updatedAt = now;
            task.verification = { passed: Boolean(passed), reason };
        }

        this._pushEvent({
            type: 'verification',
            jobId,
            agent,
            passed: Boolean(passed),
            reason,
            timestamp: now,
            isTest: task?.isTest || false
        });
    }

    recordApprovalRequested({ jobId, agent = 'MAX', action, step = null, details = null }) {
        const task = this.activeTasks.get(jobId);
        const now = Date.now();
        if (task) {
            task.status = 'awaiting_approval';
            task.updatedAt = now;
        }

        const approval = {
            jobId,
            agent,
            action,
            step,
            details,
            requestedAt: now,
            expiresAt: now + (30 * 1000) // 30s default approval window
        };
        this.pendingApprovals.set(jobId, approval);

        this._pushEvent({
            type: 'approval_requested',
            jobId,
            agent,
            action,
            timestamp: now,
            isTest: task?.isTest || false
        });
    }

    recordApprovalResolved({ jobId, approved }) {
        this.pendingApprovals.delete(jobId);
        const task = this.activeTasks.get(jobId);
        const now = Date.now();
        if (task) {
            task.updatedAt = now;
        }

        this._pushEvent({
            type: 'approval_resolved',
            jobId,
            approved: Boolean(approved),
            timestamp: now,
            isTest: task?.isTest || false
        });
    }

    recordTaskCompleted({ jobId, agent = 'MAX', summary = '', evidence = [] }) {
        const task = this.activeTasks.get(jobId);
        const now = Date.now();
        if (task) {
            task.status = 'completed';
            task.summary = String(summary).slice(0, 300);
            task.completedAt = now;
            task.updatedAt = now;
            // Short retention window after completion before pruning
            task.expiresAt = now + (60 * 1000);
        }

        this._pushEvent({
            type: 'task_completed',
            jobId,
            agent,
            summary: String(summary).slice(0, 200),
            timestamp: now,
            isTest: task?.isTest || false
        });
    }

    recordTaskFailed({ jobId, agent = 'MAX', error = '' }) {
        const task = this.activeTasks.get(jobId);
        const now = Date.now();
        if (task) {
            task.status = 'failed';
            task.error = String(error).slice(0, 300);
            task.updatedAt = now;
            task.expiresAt = now + (60 * 1000);
        }

        this._pushEvent({
            type: 'task_failed',
            jobId,
            agent,
            error: String(error).slice(0, 200),
            timestamp: now,
            isTest: task?.isTest || false
        });

        this._pushFailure({
            jobId,
            agent,
            error: String(error).slice(0, 300),
            timestamp: now,
            isTest: task?.isTest || false
        });
    }

    recordTaskBlocked({ jobId, agent = 'MAX', reason = '' }) {
        const task = this.activeTasks.get(jobId);
        const now = Date.now();
        if (task) {
            task.status = 'blocked';
            task.error = String(reason).slice(0, 300);
            task.updatedAt = now;
            task.expiresAt = now + (60 * 1000);
        }

        this._pushEvent({
            type: 'task_blocked',
            jobId,
            agent,
            reason: String(reason).slice(0, 200),
            timestamp: now,
            isTest: task?.isTest || false
        });
    }

    // ── System Health ─────────────────────────────────────────────────────

    updateHealth(system, status, details = {}) {
        const key = String(system).toLowerCase();
        if (!this.systemHealth[key]) {
            this.systemHealth[key] = {};
        }

        this.systemHealth[key] = {
            ...this.systemHealth[key],
            status,
            ...details,
            checkedAt: Date.now()
        };
    }

    // ── Housekeeping ──────────────────────────────────────────────────────

    pruneStale() {
        const now = Date.now();
        for (const [jobId, task] of this.activeTasks.entries()) {
            if (task.expiresAt && task.expiresAt <= now) {
                this.activeTasks.delete(jobId);
            }
        }

        for (const [jobId, approval] of this.pendingApprovals.entries()) {
            if (approval.expiresAt && approval.expiresAt <= now) {
                this.pendingApprovals.delete(jobId);
            }
        }
    }

    // ── Relevance-Filtered Prompt Context Builder ─────────────────────────

    getRelevantContext({
        task = '',
        targetAgent = 'MAX',
        isCoding = false,
        isStatus = false,
        isCasual = false
    } = {}) {
        this.pruneStale();

        // 1. SOMA Target Query
        if (targetAgent === 'SOMA') {
            const somaHealth = this.systemHealth.soma || {};
            const isReachable = Boolean(somaHealth.reachable);
            const activeGoals = somaHealth.activeGoalsCount || 0;

            const lines = [
                `Target: SOMA (Machine A 192.168.1.254:3001)`,
                `Reachability: ${isReachable ? 'online (HTTP 200)' : 'unreachable'}`,
                `Active Goals Count: ${activeGoals}`,
                `Execution Grounding: ${activeGoals > 0 ? 'active goals registered' : 'idle (0 active goals)'}`,
                `RULE: SOMA reachability does NOT prove execution. Report idle unless an active goal or fresh heartbeat is verified.`
            ];
            return lines.join('\n');
        }

        // 2. Casual / Greeting Mode (Minimal State)
        if (isCasual) {
            const activeUserTasks = [...this.activeTasks.values()]
                .filter(t => !t.isTest && (t.status === 'executing' || t.status === 'queued'));

            if (activeUserTasks.length === 0) {
                return `Systems idle and ready. Background builder daemon active. Local GPU healthy.`;
            }
            const titles = activeUserTasks.slice(0, 2).map(t => t.task).join('; ');
            return `Active work: ${titles}.`;
        }

        // 3. Coding / Technical Execution Mode
        if (isCoding) {
            const activeCoding = [...this.activeTasks.values()]
                .find(t => !t.isTest && t.status === 'executing');

            const latestToolEvent = [...this.recentEvents]
                .reverse()
                .find(e => !e.isTest && e.type === 'tool_completed');

            const recentFail = [...this.lastFailures]
                .reverse()
                .find(f => !f.isTest);

            const lines = [];
            if (activeCoding) {
                lines.push(`Current Coding Task: [${activeCoding.jobId}] ${activeCoding.task}`);
                if (activeCoding.currentStep) lines.push(`Current Step: ${activeCoding.currentStep}`);
            }
            if (latestToolEvent) {
                lines.push(`Latest Tool Receipt: ${latestToolEvent.tool}.${latestToolEvent.action} → ${latestToolEvent.success ? 'SUCCESS' : 'FAILURE'}`);
            }
            if (recentFail && (Date.now() - recentFail.timestamp < 120_000)) {
                lines.push(`Recent Failure Warning: ${recentFail.tool || recentFail.jobId}: ${recentFail.error}`);
            }
            return lines.length ? lines.join('\n') : 'Ready for coding directives.';
        }

        // 4. Status Query Mode
        if (isStatus) {
            const activeUserTasks = [...this.activeTasks.values()]
                .filter(t => !t.isTest);

            const executing = activeUserTasks.filter(t => t.status === 'executing');
            const queued = activeUserTasks.filter(t => t.status === 'queued');
            const awaiting = [...this.pendingApprovals.values()];

            const lines = [
                `MAX Local Node Status: ${this.systemHealth.max.status}`,
                `Executing User Tasks: ${executing.length}`,
                `Queued User Tasks: ${queued.length}`,
                `Awaiting Approval: ${awaiting.length}`
            ];

            if (executing.length > 0) {
                lines.push(`Active: ${executing.map(t => `${t.jobId} (${t.currentStep || 'running'})`).join(', ')}`);
            }
            return lines.join('\n');
        }

        // Default General Context
        const activeCount = [...this.activeTasks.values()].filter(t => !t.isTest && t.status === 'executing').length;
        return `Active tasks: ${activeCount}. Systems operational.`;
    }

    _pushEvent(event) {
        this.recentEvents.push(event);
        if (this.recentEvents.length > this.maxEvents) {
            this.recentEvents.shift();
        }
    }

    _pushFailure(failure) {
        this.lastFailures.push(failure);
        if (this.lastFailures.length > 10) {
            this.lastFailures.shift();
        }
    }
}
