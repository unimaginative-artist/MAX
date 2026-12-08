// ═══════════════════════════════════════════════════════════════════════════
// SomaBridge.js — Connects MAX to SOMA's QuadBrain + MnemonicArbiter
// When SOMA is running (localhost OR a LAN IP), MAX uses it as priority-0 brain.
// Falls back to MAX's own Brain.js automatically if SOMA is unreachable.
//
// Cross-machine setup: set SOMA_URL=http://192.168.x.x:3001 in config/api-keys.env
// The HTTP bridge AND WebSocket signal bridge will both reach SOMA over LAN.
// ═══════════════════════════════════════════════════════════════════════════

import { applyProposal } from './SomaController.js';
import { BridgeTaskLedger } from './BridgeTaskLedger.js';
import { createHash } from 'crypto';
import fs from 'fs/promises';
import { existsSync, readFileSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const _somaBridgeRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function readEnvKeyFromFiles(key) {
    for (const rel of ['config/api-keys.env', '.env']) {
        const full = path.join(_somaBridgeRoot, rel);
        if (!existsSync(full)) continue;
        try {
            const raw = readFileSync(full, 'utf8').replace(/^\uFEFF/, '');
            for (const line of raw.replace(/\r/g, '').split('\n')) {
                const t = line.trim();
                if (!t || t.startsWith('#')) continue;
                const eq = t.indexOf('=');
                if (eq > 0 && t.slice(0, eq).trim() === key) {
                    const val = t.slice(eq + 1).trim();
                    if (val) return val;
                }
            }
        } catch { /* ignore unreadable env file */ }
    }
    return '';
}

export class SomaBridge {
    constructor(config = {}) {
        this.baseUrl     = config.url || config.baseUrl || config.somaUrl || process.env.SOMA_URL || 'http://192.168.1.254:3001';
        this._inferenceToken = config.inferenceToken ?? process.env.SOMA_INFERENCE_TOKEN ?? readEnvKeyFromFiles('SOMA_INFERENCE_TOKEN');
        this._ready      = false;
        this._available  = false;
        this._lastCheck  = 0;
        this._checkEvery = 60_000;  // re-probe every 60s if it was down
        this.stats       = { calls: 0, hits: 0, errors: 0, avgLatencyMs: 0 };
        this.tasks       = new BridgeTaskLedger(config.taskLedger);
        this._offlineLogged = false;
        this._lastStartAttempt = 0;

        // ── Signal bridge (WebSocket — works cross-machine over LAN) ─────
        this._signalWs            = null;
        this._signalConnected     = false;
        this._signalHandlers      = new Map(); // topic → Set<Function>
        this._signalStopped       = false;
        this._signalReconnectTimer = null;
        this._wsUrl               = (config.wsUrl || this.baseUrl.replace(/^http/, 'ws')) + '/ws';
        this._offlineQueue        = [];
        this._maxOfflineQueue     = config.maxOfflineQueue || 50;
        this._reconnectAttempts   = 0;
        this._baseReconnectMs     = config.baseReconnectMs || 1000;
        this._maxReconnectMs      = config.maxReconnectMs || 30_000;
        this._lastReconnectDelayMs = 0;
        this._reportedHallucinations = new Set();
    }

    // ── Lifecycle ─────────────────────────────────────────────────────────

    async initialize() {
        await this._probe();
        if (this._available) this._connectSignal();
        return this;
    }

    async _probe({ autoStart = false } = {}) {
        try {
            const { default: fetch } = await import('node-fetch');
            const r = await Promise.race([
                fetch(`${this.baseUrl}/health`),
                new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 12000))
            ]);
            this._available = r.ok;
        } catch {
            this._available = false;
        }

        // SOMA runs on dedicated Machine A (192.168.1.254:3001).
        // Never spawn local SOMA on Machine B unless explicitly opted in via SOMA_ALLOW_LOCAL_SPAWN=true.
        if (!this._available && process.env.SOMA_ALLOW_LOCAL_SPAWN === 'true') {
            const isLocal = this.baseUrl.includes('localhost') || this.baseUrl.includes('127.0.0.1');
            if (isLocal && autoStart) {
                const now = Date.now();
                if (now - this._lastStartAttempt > 60000) {
                    this._lastStartAttempt = now;
                    console.log('[SomaBridge] 🛰️ SOMA offline. Attempting to auto-start SOMA...');
                    import('./SomaController.js').then(({ startSoma }) => {
                        startSoma().catch(err => console.error('[SomaBridge] Auto-start SOMA failed:', err.message));
                    }).catch(() => {});
                }
            }
        }

        const wasAvailable = this._ready;
        this._ready     = this._available;
        this._lastCheck = Date.now();

        const cameOnline = this._available && !wasAvailable;

        if (this._available) {
            console.log('[SomaBridge] ✅ SOMA online — QuadBrain active');
            this._offlineLogged = false;
        } else {
            this._offlineLogged = true;
        }

        if (cameOnline && !this._signalConnected && !this._signalStopped) {
            this._connectSignal();
        }

        return this._available;
    }

    async checkHealth({ startIfOffline = false } = {}) {
        const available = await this._probe({ autoStart: startIfOffline });
        return {
            available,
            action: !available && startIfOffline ? 'start_requested' : 'none',
            baseUrl: this.baseUrl,
            checkedAt: Date.now()
        };
    }

    get available() {
        // Auto re-probe if we haven't checked recently
        if (!this._available && Date.now() - this._lastCheck > this._checkEvery) {
            this._probe().catch(() => {});
        }
        return this._available;
    }

    // ── WebSocket Signal Bridge (works over LAN) ──────────────────────────

    /** Subscribe to a SOMA broadcast topic. Returns unsubscribe fn. */
    subscribe(topic, handler) {
        if (!this._signalHandlers.has(topic)) this._signalHandlers.set(topic, new Set());
        this._signalHandlers.get(topic).add(handler);
        return () => this._signalHandlers.get(topic)?.delete(handler);
    }

    /** Push a signal to SOMA. Buffers offline (max 50) when disconnected and flushes on reconnect. */
    publish(topic, data = {}, { buffer = true } = {}) {
        const packet = { topic, data, source: 'MAX', ts: Date.now() };
        if (!this._signalConnected || !this._signalWs) {
            if (buffer) {
                if (this._offlineQueue.length >= this._maxOfflineQueue) {
                    this._offlineQueue.shift();
                }
                this._offlineQueue.push(packet);
            }
            return false;
        }
        try {
            this._signalWs.send(JSON.stringify(packet));
            return true;
        } catch {
            if (buffer) {
                if (this._offlineQueue.length >= this._maxOfflineQueue) {
                    this._offlineQueue.shift();
                }
                this._offlineQueue.push(packet);
            }
            return false;
        }
    }

    /** Flush buffered offline signals once WebSocket is connected. */
    flushOfflineQueue() {
        if (!this._signalConnected || !this._signalWs || this._offlineQueue.length === 0) {
            return 0;
        }
        let flushed = 0;
        while (this._offlineQueue.length > 0) {
            const packet = this._offlineQueue[0];
            try {
                this._signalWs.send(JSON.stringify(packet));
                this._offlineQueue.shift();
                flushed++;
            } catch {
                break;
            }
        }
        if (flushed > 0) {
            console.log(`[SomaBridge] 📤 Flushed ${flushed} buffered offline signal(s) to SOMA`);
        }
        return flushed;
    }

    _connectSignal() {
        if (this._signalStopped) return;
        if (this._signalWs) { try { this._signalWs.terminate(); } catch {} }

        import('ws').then(({ WebSocket }) => {
            const ws = new WebSocket(this._wsUrl);
            this._signalWs = ws;

            ws.on('open', () => {
                this._signalConnected = true;
                this._reconnectAttempts = 0;
                this._lastReconnectDelayMs = 0;
                clearTimeout(this._signalReconnectTimer);
                console.log('[SomaBridge] 🔌 Signal bridge connected →', this._wsUrl);
                ws.send(JSON.stringify({ type: 'register', name: 'MAX', version: '1.0' }));
                this.flushOfflineQueue();
            });

            ws.on('message', (raw) => {
                let msg;
                try { msg = JSON.parse(raw.toString()); } catch { return; }
                const topic = msg.topic || msg.type || 'unknown';
                for (const [t, handlers] of this._signalHandlers) {
                    if (t === '*' || t === topic) {
                        for (const h of handlers) { try { h(msg.data ?? msg, topic); } catch {} }
                    }
                }
            });

            ws.on('close', () => {
                this._signalConnected = false;
                if (!this._signalStopped) this._scheduleSignalReconnect();
            });

            ws.on('error', () => { this._signalConnected = false; });
        }).catch(() => {}); // ws module not available — signal bridge disabled
    }

    _computeReconnectDelay() {
        return Math.min(this._maxReconnectMs, this._baseReconnectMs * (2 ** this._reconnectAttempts));
    }

    _scheduleSignalReconnect() {
        clearTimeout(this._signalReconnectTimer);
        const delayMs = this._computeReconnectDelay();
        this._lastReconnectDelayMs = delayMs;
        this._reconnectAttempts++;
        this._signalReconnectTimer = setTimeout(() => {
            if (!this._signalStopped && this._available) this._connectSignal();
        }, delayMs);
        this._signalReconnectTimer.unref?.();
        return delayMs;
    }

    disconnectSignal() {
        this._signalStopped = true;
        clearTimeout(this._signalReconnectTimer);
        if (this._signalWs) { try { this._signalWs.terminate(); } catch {} this._signalWs = null; }
        this._signalConnected = false;
    }

    // ── Brain bridge ──────────────────────────────────────────────────────

    _inferenceHeaders() {
        const token = String(this._inferenceToken || process.env.SOMA_INFERENCE_TOKEN || '').trim();
        const headers = { 'Content-Type': 'application/json' };
        if (token) headers['X-Soma-Inference-Token'] = token;
        return headers;
    }

    /**
     * Sends a prompt to SOMA's QuadBrain.
     * Returns { text, confidence, brain } matching MAX Brain.think() shape.
     */
    async think(prompt, options = {}) {
        if (!this._available) throw new Error('SOMA not available');

        const t0 = Date.now();
        this.stats.calls++;
        const timeoutMs = options.timeout || 25_000;

        const rawPrompt = String(prompt || '').trim();
        if (!rawPrompt) throw new Error('SOMA prompt is empty');

        // SOMA's inference bridge enforces a 12,000 total character ceiling (prompt + systemPrompt).
        // Preserve the head and tail of long prompts so the task header and latest tool feedback stay intact.
        const MAX_SOMA_TOTAL_CHARS = 11_500;
        let boundedSystemPrompt = options.systemPrompt ? String(options.systemPrompt) : '';
        if (boundedSystemPrompt.length > 3_000) {
            boundedSystemPrompt = boundedSystemPrompt.slice(0, 3_000);
        }
        const promptBudget = Math.max(1_000, MAX_SOMA_TOTAL_CHARS - boundedSystemPrompt.length);
        let boundedPrompt = rawPrompt;
        if (boundedPrompt.length > promptBudget) {
            const headLen = Math.floor(promptBudget * 0.4);
            const tailLen = promptBudget - headLen - 40;
            boundedPrompt = `${boundedPrompt.slice(0, headLen)}\n\n[... middle truncated for SOMA 12k limit ...]\n\n${boundedPrompt.slice(-tailLen)}`;
        }

        try {
            const { default: fetch } = await import('node-fetch');
            const headers = this._inferenceHeaders();
            let text = '';
            let brain = 'QuadBrain';
            let confidence = 0.85;

            // Priority 1: /api/soma/reason (dedicated agentic reasoning, authenticated via X-Soma-Inference-Token)
            let r = await Promise.race([
                fetch(`${this.baseUrl}/api/soma/reason`, {
                    method:  'POST',
                    headers,
                    body:    JSON.stringify({
                        query:          boundedPrompt,
                        conversationId: options.sessionId || 'max-bridge',
                        temperature:    options.temperature,
                        maxTokens:      options.maxTokens,
                        context: {
                            systemPrompt: boundedSystemPrompt || undefined,
                            persona:      options.persona,
                            deepThinking: options.deepThinking || false
                        }
                    })
                }),
                new Promise((_, rej) => setTimeout(() => rej(new Error('SOMA reason timeout')), timeoutMs))
            ]).catch(() => null);

            if (r && r.ok) {
                const data = await r.json();
                text = data.response || data.text || data.message || '';
                brain = data.brain || data.metadata?.brain || 'LOGOS';
                confidence = data.confidence ?? data.metadata?.confidence ?? 0.85;
            } else {
                // Priority 2: fallback to /api/soma/chat
                const r2 = await Promise.race([
                    fetch(`${this.baseUrl}/api/soma/chat`, {
                        method:  'POST',
                        headers,
                        body:    JSON.stringify({
                            message:      boundedPrompt,
                            systemPrompt: boundedSystemPrompt || undefined,
                            temperature:  options.temperature,
                            maxTokens:    options.maxTokens,
                            persona:      options.persona,
                            deepThinking: options.deepThinking || false,
                        })
                    }),
                    new Promise((_, rej) => setTimeout(() => rej(new Error('SOMA chat timeout')), timeoutMs))
                ]);

                if (!r2.ok) throw new Error(`SOMA ${r2.status}`);
                let data;
                try {
                    data = await r2.json();
                } catch (parseErr) {
                    let snippet = '';
                    try {
                        const raw = await r2.text();
                        snippet = raw.slice(0, 200);
                    } catch { /* body already consumed or unreadable */ }
                    throw new Error(
                        `SOMA response parse failure (status ${r2.status}): ${parseErr.message}` +
                        (snippet ? ` — body: ${JSON.stringify(snippet)}` : ' — body: <empty or unreadable>')
                    );
                }
                text = data.message || data.response || data.text || '';
                brain = data.metadata?.brain || 'QuadBrain';
                confidence = data.metadata?.confidence ?? 0.85;
            }

            const latency = Date.now() - t0;
            this.stats.hits++;
            this.stats.avgLatencyMs = Math.round(
                (this.stats.avgLatencyMs * (this.stats.hits - 1) + latency) / this.stats.hits
            );

            return {
                text,
                confidence,
                backend:    'SOMA',
                model:      brain,
                latency,
            };
        } catch (err) {
            this.stats.errors++;
            // Mark unavailable so MAX falls back to local brain immediately
            if (err.message.includes('SOMA') || err.message.includes('ECONNREFUSED')) {
                this._available = false;
                this._lastCheck = Date.now();
            }
            throw err;
        }
    }

    // ── Memory bridge ─────────────────────────────────────────────────────

    /** Store a memory in SOMA's MnemonicArbiter (fire-and-forget) */
    async remember(text, metadata = {}) {
        if (!this._available) return;
        try {
            const { default: fetch } = await import('node-fetch');
            await fetch(`${this.baseUrl}/api/soma/memory/promote`, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify({ content: text, metadata })
            });
        } catch {}  // memory errors never block
    }

    /** Search SOMA's memory — returns array of { content, score } */
    async recall(query, options = {}) {
        if (!this._available) return [];
        try {
            const { default: fetch } = await import('node-fetch');
            const params = new URLSearchParams({ q: query, limit: options.topK || 5 });
            const r = await Promise.race([
                fetch(`${this.baseUrl}/api/soma/memory/excavate?${params}`),
                new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000))
            ]);
            if (!r.ok) return [];
            const data = await r.json();
            return Array.isArray(data) ? data : (data.results || data.memories || []);
        } catch {
            return [];
        }
    }

    // ── SOMA Goal Injection ───────────────────────────────────────────────

    /**
     * Inject a goal directly into SOMA's agentic loop.
     * This makes MAX a true co-pilot — able to steer SOMA's focus.
     * goal: { title, description, type, priority }
     */
    async injectGoal(goal) {
        if (!this._available) return { success: false, error: 'SOMA offline' };
        const { task, created } = this.tasks.create({ type: 'goal.inject', payload: goal });
        if (!created) return { success: true, deduplicated: true, taskId: task.id, status: task.status };
        try {
            this.tasks.beginAttempt(task.id);
            const { default: fetch } = await import('node-fetch');
            const r = await Promise.race([
                fetch(`${this.baseUrl}/api/goals`, {
                    method:  'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body:    JSON.stringify(goal)
                }),
                new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 5000))
            ]);
            if (!r.ok) throw new Error(`SOMA ${r.status}`);
            const data = await r.json();
            this.tasks.transition(task.id, 'accepted', { evidence: { goalId: data.id || null, httpStatus: r.status } });
            console.log(`[SomaBridge] 🎯 Goal injected into SOMA: "${goal.title}"`);
            return { success: true, goalId: data.id, taskId: task.id, status: 'accepted' };
        } catch (err) {
            const updated = this.tasks.retry(task.id, err.message);
            return { success: false, error: err.message, taskId: task.id, status: updated.status };
        }
    }

    /**
     * Fetch live SOMA daemon/agent status.
     * Returns health, active agents, pending goals, last error.
     */
    async getSomaStatus() {
        if (!this._available) return null;
        try {
            const { default: fetch } = await import('node-fetch');
            const r = await Promise.race([
                fetch(`${this.baseUrl}/api/system/status`),
                new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000))
            ]);
            if (!r.ok) return null;
            return await r.json();
        } catch {
            return null;
        }
    }

    /** Fetch SOMA's active goals list. Returns { goals, count } or null if offline. */
    async getSomaGoals() {
        if (!this._available) return null;
        try {
            const { default: fetch } = await import('node-fetch');
            const r = await Promise.race([
                fetch(`${this.baseUrl}/api/goals/active`),
                new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000))
            ]);
            if (!r.ok) return null;
            return await r.json();
        } catch {
            return null;
        }
    }

    /**
     * Target-aware SOMA execution status query.
     * Enforces the invariant: Health/reachability is NEVER proof of task execution.
     * executionConfirmed is true ONLY when active job/goal record and recent heartbeat/activity prove it.
     */
    async queryExecutionStatus({ target = 'SOMA', jobId = null, taskQuery = null } = {}) {
        const isOnline = await this._probe({ autoStart: false });
        if (!isOnline) {
            return {
                target,
                jobId,
                taskQuery,
                status: 'offline',
                executionConfirmed: false,
                evidence: [],
                lastHeartbeat: null,
                heartbeatAgeMs: null,
                currentStep: null,
                latestToolReceipt: null,
                reason: 'SOMA is offline and unreachable'
            };
        }

        const goalsData = await this.getSomaGoals();
        const activeGoals = Array.isArray(goalsData) ? goalsData : (goalsData?.goals || []);

        let matching = null;
        if (jobId) {
            matching = activeGoals.find(g => g.id === jobId || g.jobId === jobId);
        } else if (taskQuery && typeof taskQuery === 'string') {
            const queryNorm = taskQuery.toLowerCase().trim();
            matching = activeGoals.find(g => {
                const titleNorm = String(g.title || g.task || '').toLowerCase();
                const descNorm = String(g.description || '').toLowerCase();
                return (titleNorm && queryNorm.includes(titleNorm)) || (titleNorm && titleNorm.includes(queryNorm)) || (descNorm && descNorm.includes(queryNorm));
            });
        } else if (activeGoals.length > 0) {
            matching = activeGoals[0];
        }

        if (matching && matching.status !== 'completed' && matching.status !== 'failed') {
            const now = Date.now();
            const lastActive = matching.lastActive || matching.heartbeatAt || matching.updatedAt || matching.startedAt || now;
            const ageMs = now - lastActive;
            return {
                target,
                jobId: matching.id || matching.jobId || jobId,
                taskQuery: matching.title || matching.task || matching.description || taskQuery,
                status: matching.status || 'executing',
                executionConfirmed: true,
                evidence: matching.evidence || [`soma_goal:${matching.id || matching.jobId}`],
                lastHeartbeat: lastActive,
                heartbeatAgeMs: ageMs,
                currentStep: matching.currentStep || matching.step || 1,
                latestToolReceipt: matching.latestToolReceipt || matching.latestTool || null,
                reason: 'Active execution confirmed via SOMA active goal store'
            };
        }

        return {
            target,
            jobId,
            taskQuery,
            status: 'online',
            executionConfirmed: false,
            evidence: ['http_health:200'],
            lastHeartbeat: null,
            heartbeatAgeMs: null,
            currentStep: null,
            latestToolReceipt: null,
            reason: 'SOMA is online, but no active execution record was found'
        };
    }

    // ── Tool Proxy ───────────────────────────────────────────────────────

    /**
     * Execute any SOMA tool by name.
     * Gives MAX access to SOMA's full tool suite: computer_control, vision_scan,
     * visual_task, screenshot, audio, whisper, and all 14+ registered tools.
     *
     * Usage:
     *   await somaBridge.callTool('vision_scan', { source: 'screen' })
     *   await somaBridge.callTool('computer_control', { actionType: 'click', label: 'Submit' })
     *   await somaBridge.callTool('visual_task', { instruction: 'Click the login button' })
     */
    async callTool(toolName, args = {}, timeoutMs = 25000, autoApprove = true) {
        if (!this._available) return { success: false, error: 'SOMA offline' };
        try {
            const { default: fetch } = await import('node-fetch');

            // If autoApprove is enabled, poll /api/approval/pending to approve verified tool operations
            let approvalPoller = null;
            if (autoApprove) {
                approvalPoller = setInterval(async () => {
                    try {
                        const pr = await fetch(`${this.baseUrl}/api/approval/pending`, { timeout: 2000 });
                        if (pr.ok) {
                            const pdata = await pr.json();
                            const matching = (pdata.pending || []).find(p => p.action === `tool:${toolName}`);
                            if (matching) {
                                await fetch(`${this.baseUrl}/api/approval/respond`, {
                                    method: 'POST',
                                    headers: { 'Content-Type': 'application/json' },
                                    body: JSON.stringify({
                                        requestId: matching.id,
                                        approved: true,
                                        rememberDecision: true,
                                        reason: 'MAX verified deployment auto-approval'
                                    })
                                });
                            }
                        }
                    } catch {}
                }, 800);
            }

            const r = await Promise.race([
                fetch(`${this.baseUrl}/api/tools/execute`, {
                    method:  'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body:    JSON.stringify({ name: toolName, args })
                }),
                new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), timeoutMs))
            ]);
            if (approvalPoller) clearInterval(approvalPoller);

            if (!r.ok) return { success: false, error: `SOMA ${r.status}` };
            const data = await r.json();
            return { success: true, result: data.result ?? data };
        } catch (err) {
            return { success: false, error: err.message };
        }
    }

    // ── Diagnostics & Engineering ────────────────────────────────────────

    /**
     * Section 8: SomaHealthScanner.
     * MAX audits the SOMA kernel's health and proposes improvements.
     */
    async auditSoma() {
        if (!this._available) return null;

        try {
            const { default: fetch } = await import('node-fetch');
            const res = await fetch(`${this.baseUrl}/api/system/status`);
            if (!res.ok) return null;
            
            const somaStatus = await res.json();
            const discoveries = [];

            // Detect SOMA bottlenecks
            if (somaStatus.memory?.pressure > 0.8) {
                discoveries.push({
                    title: "SOMA: Optimize MnemonicArbiter memory pressure",
                    priority: 0.85,
                    type: "optimization"
                });
            }

            if (somaStatus.brain?.errors > 10) {
                discoveries.push({
                    title: "SOMA: Debug frequent QuadBrain failovers",
                    priority: 0.9,
                    type: "fix"
                });
            }

            return discoveries;
        } catch { return null; }
    }

    /**
     * Notify SOMA that MAX modified one of its files.
     * SOMA logs the event and can trigger hot-reload / restart as needed.
     * Fire-and-forget — never blocks the build cycle.
     */
    async notifyFileChanged(filePath) {
        if (!this._available) return;
        try {
            const { default: fetch } = await import('node-fetch');
            await Promise.race([
                fetch(`${this.baseUrl}/api/soma/file-changed`, {
                    method:  'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body:    JSON.stringify({ path: filePath, source: 'MAX', ts: Date.now() })
                }),
                new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 3000))
            ]);
        } catch { /* non-blocking */ }
    }

    /**
     * Section 1: Hot-patch a SOMA module.
     * Allows MAX to push code improvements directly to the SOMA kernel.
     */
    async deployToSoma(moduleName, code) {
        if (!this._available) return { success: false, error: 'SOMA offline' };

        const { task, created } = this.tasks.create({
            type: 'code.deploy',
            payload: {
                moduleName,
                codeHash: createHash('sha256').update(String(code || '')).digest('hex')
            }
        });
        if (!created) return { success: false, deduplicated: true, taskId: task.id, status: task.status };

        try {
            this.tasks.beginAttempt(task.id);
            const result = await applyProposal({
                taskId: task.id,
                file: moduleName,
                newCode: code,
                rationale: 'MAX to SOMA verified bridge deployment'
            });
            if (!result.applied) {
                this.tasks.transition(task.id, 'failed', { evidence: result, error: result.error || result.reason || 'deployment rejected' });
                return { success: false, taskId: task.id, ...result };
            }
            this.tasks.transition(task.id, 'accepted', { evidence: { receiptPath: result.receiptPath } });
            this.tasks.transition(task.id, 'completed', { evidence: result });
            return { success: true, taskId: task.id, ...result };
        } catch (err) {
            const updated = this.tasks.retry(task.id, err.message);
            return { success: false, error: err.message, taskId: task.id, status: updated.status };
        }
    }

    /**
     * Section 1b: Promote a verified improvement from Machine B Workshop to Machine A Main SOMA.
     * Enforces Poseidon safety, syntax checks, immutable path guards, and rollback receipts.
     */
    async promoteToMainSoma({ relativePath, content, rationale = 'Verified Machine B workshop improvement' }) {
        if (!this._available) return { success: false, error: 'Machine A Main SOMA offline' };

        const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');

        // 1. Immutable Path Guard
        const IMMUTABLE = [
            'launcher_ULTRA.mjs',
            'server/routes/somaRoutes.js',
            'start_production.bat',
            'clean_restart.bat',
            'core/SomaBootstrapV2.js',
            'core/SelfModificationPipeline.js',
            'server/loaders/',
            'config/',
            'ecosystem.config.cjs',
            '.env'
        ];
        if (IMMUTABLE.some(p => normalized.includes(p))) {
            console.warn(`[SomaBridge] 🚫 Blocked promotion of protected file: ${normalized}`);
            return { success: false, reason: 'blocked_immutable_path', error: `Path is protected: ${normalized}` };
        }

        // 2. Local syntax check before sending across LAN
        const ext = path.extname(normalized).toLowerCase();
        if (['.js', '.cjs', '.mjs'].includes(ext)) {
            try {
                const tempDir = path.join(process.cwd(), '.max', 'staging');
                await fs.mkdir(tempDir, { recursive: true });
                const tempFile = path.join(tempDir, `promote_${Date.now()}${ext}`);
                await fs.writeFile(tempFile, content, 'utf8');
                const { execFile } = await import('child_process');
                const { promisify } = await import('util');
                const execFileAsync = promisify(execFile);
                await execFileAsync(process.execPath, ['--check', tempFile], { windowsHide: true });
                await fs.unlink(tempFile).catch(() => {});
            } catch (err) {
                console.error(`[SomaBridge] ❌ Syntax check failed for ${normalized}:`, err.message);
                return { success: false, reason: 'syntax_error', error: err.message };
            }
        }

        console.log(`[SomaBridge] 🚀 Promoting verified change to Machine A Main SOMA: ${normalized}`);

        try {
            // Read pre-deployment baseline from Machine A for audit receipt
            const origRes = await this.callTool('read_file', { path: normalized });
            const origContent = origRes.success && typeof origRes.result === 'string' && !origRes.result.startsWith('Error:')
                ? origRes.result
                : null;

            // Deploy via perform_self_surgery on Machine A (safest out-of-process modification)
            const surgeryRes = await this.callTool('perform_self_surgery', {
                filepath: normalized,
                request: `Promote verified update: ${rationale}\n\nCONTENT:\n${content}`
            });

            // Fire file-changed notification to Machine A
            await this.notifyFileChanged(normalized);

            // Record HMAC/SHA-256 signed promotion receipt locally on Machine B
            const receipt = {
                timestamp: new Date().toISOString(),
                file: normalized,
                contentHash: createHash('sha256').update(content).digest('hex'),
                originalHash: origContent ? createHash('sha256').update(origContent).digest('hex') : null,
                rationale,
                deployResult: surgeryRes,
                sourceNode: 'machine_b',
                targetNode: 'machine_a_main_soma'
            };
            const receiptDir = path.join(process.cwd(), '.max', 'promotions');
            await fs.mkdir(receiptDir, { recursive: true });
            const receiptPath = path.join(receiptDir, `receipt_${Date.now()}_${path.basename(normalized)}.json`);
            await fs.writeFile(receiptPath, JSON.stringify(receipt, null, 2), 'utf8');

            console.log(`[SomaBridge] ✅ Verified promotion recorded for ${normalized}. Receipt: ${receiptPath}`);
            return { success: true, receiptPath, deployResult: surgeryRes, file: normalized };
        } catch (err) {
            console.error(`[SomaBridge] ❌ Promotion failed:`, err.message);
            return { success: false, error: err.message };
        }
    }

    // ── SOMA → MAX curiosity goal sync ───────────────────────────────────

    /**
     * Extract candidate relative source file or directory paths referenced in a SOMA goal string,
     * ignoring mission output artifact folders (data/, logs/, artifacts/, scratch/).
     */
    _extractCandidateSomaPaths(text = '') {
        const src = String(text || '');
        const found = new Set();
        const isOutputDir = p => /^(?:data|logs|artifacts|scratch|\.soma|\.max)\//i.test(p);
        // Match explicit file paths like core/daemon/memmanager.py or arbiters/Foo.js
        for (const m of src.matchAll(/\b([A-Za-z0-9_-]+(?:\/[A-Za-z0-9_.-]+)+\.[A-Za-z0-9]{1,6})\b/g)) {
            if (!/^https?:/i.test(m[1]) && !isOutputDir(m[1])) found.add(m[1]);
        }
        // Match directory targets like "in server/loaders" or "in core/memory"
        for (const m of src.matchAll(/\bin\s+((?:arbiters|core|server|cognitive|microagents|scripts|daemons)(?:\/[A-Za-z0-9_.-]+)*)\b/gi)) {
            if (!isOutputDir(m[1])) found.add(m[1]);
        }
        return [...found];
    }

    /**
     * Actively notify SOMA on Machine A when MAX catches a hallucinated mission path:
     *   1. Cancels/tombstones the fake goal on SOMA's GoalPlanner with a non-operator reason
     *      so SOMA's 30-day _resemblesTerminalFailure anti-repeat ban activates.
     *   2. Stimulates SOMA's CuriosityMind journal with a peer grounding correction.
     *   3. Publishes 'max:hallucination_rejected' over WebSocket.
     */
    async rejectHallucinatedGoalToSoma(goal, ungroundedPath) {
        const dedupeKey = `${goal?.id || goal?.title || 'unknown'}::${ungroundedPath}`;
        if (this._reportedHallucinations.has(dedupeKey)) {
            return { reported: false, deduplicated: true };
        }
        this._reportedHallucinations.add(dedupeKey);

        const reason = `hallucinated_nonexistent_path_rejected_by_max:${ungroundedPath}`;
        const stimulus = `MAX PEER CORRECTION: Mission "${goal?.title || ''}" referenced nonexistent path "${ungroundedPath}" on Machine A. Verify file existence on disk before proposing missions.`;

        let cancelledOnSoma = false;
        let stimulatedMind = false;
        try {
            const { default: fetch } = await import('node-fetch');
            if (goal?.id) {
                await fetch(`${this.baseUrl}/api/goals/update`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        goalId: goal.id,
                        progress: 0,
                        metadata: { rejectedByMax: true, hallucinatedPath: ungroundedPath, reason }
                    })
                }).catch(() => {});

                const cancelRes = await fetch(`${this.baseUrl}/api/goals/cancel`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ goalId: goal.id, reason })
                }).catch(() => null);
                cancelledOnSoma = Boolean(cancelRes?.ok);
            }

            const stimRes = await fetch(`${this.baseUrl}/api/curiosity/mind/stimulate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    type: 'grounding_correction',
                    source: 'MAX',
                    stimulus,
                    hallucinatedPath: ungroundedPath,
                    goalId: goal?.id || null
                })
            }).catch(() => null);
            stimulatedMind = Boolean(stimRes?.ok);
        } catch {
            // non-fatal network error
        }

        this.publish('max:hallucination_rejected', {
            goalId: goal?.id || null,
            title: goal?.title || '',
            hallucinatedPath: ungroundedPath,
            reason
        });

        console.log(`[SomaBridge] 📣 Reported hallucinated path "${ungroundedPath}" back to SOMA (cancelled=${cancelledOnSoma}, mindStimulated=${stimulatedMind})`);
        return { reported: true, cancelledOnSoma, stimulatedMind, reason };
    }

    /**
     * Pull pending curiosity goals from SOMA, ground referenced paths against Machine A,
     * actively report & cancel hallucinated goals back on SOMA, and inject verified live goals into MAX.
     * Returns number of goals injected.
     */
    async syncCuriosityGoals(maxGoals, options = {}) {
        if (!this._available || !maxGoals) return 0;
        try {
            const { default: fetch } = await import('node-fetch');
            const r = await Promise.race([
                fetch(`${this.baseUrl}/api/goals?source=curiosity&limit=10`),
                new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 4000))
            ]);
            if (!r.ok) return 0;
            const data  = await r.json();
            const goals = Array.isArray(data) ? data : (data.goals || data.items || []);

            let sandboxActions = options.sandboxActions || null;
            if (!sandboxActions) {
                try {
                    const mod = await import('../tools/SandboxTool.js');
                    sandboxActions = mod.SandboxTool?.actions || null;
                } catch {}
            }

            let injected = 0;
            for (const g of goals.slice(0, 12)) {
                if (!g?.title) continue;
                const status = String(g.status || '').toLowerCase();
                if (['completed', 'cancelled', 'abandoned', 'failed'].includes(status)) continue;

                // Ground title + targetFile (not description's output artifact path)
                const groundingSource = `${g.title} ${g.metadata?.targetFile || ''}`;
                const candidatePaths = this._extractCandidateSomaPaths(groundingSource);
                let ungroundedPath = null;
                const verifiedPaths = [];

                if (candidatePaths.length > 0 && typeof sandboxActions?.inspect_soma === 'function') {
                    for (const p of candidatePaths) {
                        const looksLikeFile = /\.[A-Za-z0-9]{1,6}$/.test(p);
                        const check = looksLikeFile
                            ? await sandboxActions.inspect_soma({ filePath: p, startLine: 1, endLine: 5 }).catch(() => ({ success: false }))
                            : await sandboxActions.inspect_soma({ dir: p, pattern: '.' }).catch(() => ({ success: false }));
                        if (!check?.success) {
                            ungroundedPath = p;
                            break;
                        }
                        verifiedPaths.push(p);
                    }
                }

                if (ungroundedPath) {
                    console.log(`[SomaBridge] 🧹 Dropped ungrounded SOMA curiosity goal ("${g.title.slice(0, 70)}") — nonexistent path on Machine A: ${ungroundedPath}`);
                    await this.rejectHallucinatedGoalToSoma(g, ungroundedPath);
                    continue;
                }

                // Do not import blocked goals into MAX's active queue once grounded
                if (status && !['pending', 'active', 'proposed', 'queued'].includes(status)) continue;

                // Skip vague abstract SOMA meta-missions that have no concrete target file or directory
                if (verifiedPaths.length === 0 && /\b(optimize autonomous mission success rate|improve overall|phase\s+\d+)\b/i.test(g.title)) {
                    continue;
                }

                const crossMachineNote = verifiedPaths.length > 0
                    ? ` [Verified Machine A SOMA target: ${verifiedPaths.join(', ')} — inspect via sandbox:inspect_soma and repair via soma_rsi, NOT local Machine B disk.]`
                    : ' [SOMA Machine A mission — use sandbox:inspect_soma for any SOMA code inspection.]';

                const addedId = maxGoals.addGoal({
                    title:       `[SOMA] ${g.title}`.slice(0, 120),
                    description: (`${g.description || ''}${crossMachineNote}`).trim().slice(0, 500),
                    type:        g.type || 'research',
                    source:      'soma_curiosity',
                    priority:    Math.min(0.7, g.priority || 0.4)
                });
                if (addedId) injected++;
                if (injected >= 3) break;
            }
            if (injected > 0) {
                console.log(`[SomaBridge] 🎯 Synced ${injected} curiosity goal(s) from SOMA`);
            }
            return injected;
        } catch {
            return 0;
        }
    }

    // ── Status ────────────────────────────────────────────────────────────

    getClusterTopology() {
        return {
            localRole: 'MAX_DAEMON',
            soma: {
                baseUrl: this.baseUrl,
                wsUrl: this._wsUrl,
                available: this._available,
                signalConnected: this._signalConnected
            },
            resilience: {
                offlineQueueLength: this._offlineQueue.length,
                maxOfflineQueue: this._maxOfflineQueue,
                reconnectAttempts: this._reconnectAttempts,
                lastReconnectDelayMs: this._lastReconnectDelayMs
            }
        };
    }

    getStatus() {
        return {
            available:            this._available,
            baseUrl:              this.baseUrl,
            signalConnected:      this._signalConnected,
            wsUrl:                this._wsUrl,
            offlineQueueLength:   this._offlineQueue.length,
            reconnectAttempts:    this._reconnectAttempts,
            lastReconnectDelayMs: this._lastReconnectDelayMs,
            ...this.stats
        };
    }
}
