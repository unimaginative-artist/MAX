// ═══════════════════════════════════════════════════════════════════════════
// Notifier.js — MAX outbound notifications via Discord
// Delegates to DiscordTool (the shared bot connection) — no duplicate client.
// Credentials live in .max/integrations.json (set via: discord.setup in chat).
// Optional override: DISCORD_CHANNEL_ID env var for the notification channel.
// ═══════════════════════════════════════════════════════════════════════════

import crypto from 'crypto';
import fs   from 'fs';
import path from 'path';

const CREDS_FILE = path.join(process.cwd(), '.max', 'integrations.json');

function loadCreds() {
    try {
        return fs.existsSync(CREDS_FILE)
            ? JSON.parse(fs.readFileSync(CREDS_FILE, 'utf8'))
            : {};
    } catch { return {}; }
}

export class Notifier {
    constructor(config = {}) {
        this.cooldownMs    = config.cooldownMs    ?? 600_000;
        this.dedupWindowMs = config.dedupWindowMs ?? 60_000;
        this.minImportance = config.minImportance ?? 0.6;
        this._lastSent     = 0;
        this._dedupCache   = new Map();
        this.stats         = { sent: 0, dropped: 0, deduplicated: 0, errors: 0 };

        // DiscordTool is injected after construction (MAX.js wires it post-boot)
        this._discord = null;

        // Resolve channel: env var → integrations.json → null
        this._channelId = process.env.DISCORD_CHANNEL_ID || loadCreds()?.discord?.channelId || null;

        // enabled is determined at send-time (DiscordTool may connect after Notifier is created)
        console.log(this._channelId
            ? `[Notifier] ✅ Discord channel set (${this._channelId}) — waiting for bot connection`
            : '[Notifier] ⚠️  No Discord channel configured — run: discord.setup in chat, or set DISCORD_CHANNEL_ID'
        );
    }

    /** Called by MAX.js after DiscordTool is ready */
    setDiscordTool(discordTool) {
        this._discord = discordTool;
        // Re-check channel from creds in case setup happened after construction
        if (!this._channelId) {
            this._channelId = loadCreds()?.discord?.channelId || null;
        }
        if (this._channelId) {
            console.log('[Notifier] ✅ Discord bot connected — notifications active');
        }
    }

    get enabled() {
        return !!(this._discord && this._channelId);
    }

    // ── Public API ────────────────────────────────────────────────────────

    async notify(message, options = {}) {
        if (!this.enabled) return false;

        const now = Date.now();
        const hash = crypto.createHash('md5').update(String(message || '')).digest('hex');
        const lastSeen = this._dedupCache.get(hash);
        if (!options.force && lastSeen && (now - lastSeen) < this.dedupWindowMs) {
            this.stats.deduplicated++;
            this.stats.dropped++;
            return false;
        }
        this._dedupCache.set(hash, now);
        if (this._dedupCache.size > 100) {
            for (const [k, ts] of this._dedupCache.entries()) {
                if (now - ts > this.dedupWindowMs * 10) this._dedupCache.delete(k);
            }
        }

        if (!options.force && now - this._lastSent < this.cooldownMs) {
            this.stats.dropped++;
            return false;
        }
        return this._send(message, options.force, options);
    }

    async onInsight(insight) {
        if (!this.enabled) return;

        const { source, label, result, success, goalSource, internal } = insight || {};
        if (internal === true) return;
        // Direct receipts already handle scheduled executes, watchers, and reminders
        if (source === 'scheduled_execute' || source === 'watcher' || source === 'reminder') {
            return;
        }

        const combined = `${label || ''} ${result || ''}`;
        // Never flood Discord with noisy background agent retries, failures, pauses, or intermediate diagnostics
        if (source === 'agent') {
            const isUserGoal = goalSource === 'user';
            const isFailureOrNoise = success === false
                || /Goal blocked|Could not complete|loop error|Task paused|Building investigation plan|Diagnosed:|Research:|Self-healing:|Duplicate step ID|Plan exceeds step budget|No verified execution evidence/i.test(combined);
            if (isFailureOrNoise && !isUserGoal) {
                this.stats.dropped++;
                return;
            }
        }

        const isHighSignal =
            (source === 'agent' && (success === true || goalSource === 'user' || /✅|Goal done/i.test(String(label || '')))) ||
            source === 'proactive' ||
            source === 'curiosity_outreach' ||
            (source === 'curiosity' && /critical|urgent/i.test(combined)) ||
            (result?.length > 20 && /complet|success|fix|solved|done/i.test(result) && !/Could not complete|failed/i.test(combined));

        if (!isHighSignal) return;

        const body = result ? `${label}\n> ${result.slice(0, 400)}` : label;
        await this.notify(`**MAX** — ${body}`);
    }

    buildBriefing(max = {}, now = new Date()) {
        const nowMs = now instanceof Date ? now.getTime() : Date.now();
        const cutoffMs = nowMs - 86_400_000;
        const day = (now instanceof Date ? now : new Date(nowMs)).toLocaleDateString('en-US', {
            weekday: 'long',
            month: 'short',
            day: 'numeric'
        });

        // 1. Autonomous Judge decisions over the last 24h
        const recentRaw = max?.agentLoop?.judge?.getRecentDecisions?.(50)
            || max?.autonomousJudge?.getRecentDecisions?.(50)
            || [];
        const last24h = recentRaw.filter(d => {
            const ts = d?.ts ? Date.parse(d.ts) : NaN;
            return !Number.isFinite(ts) || ts >= cutoffMs;
        });
        const approved = last24h.filter(d => d?.approved).length;
        const denied   = last24h.filter(d => d && !d.approved).length;
        const somaCount = last24h.filter(d => String(d?.judge || '').includes('SOMA')).length;
        const maxCount  = last24h.filter(d => String(d?.judge || '').includes('MAX')).length;
        const railCount = last24h.filter(d => String(d?.judge || '').includes('Hard Safety Rail')).length;
        const vetoes    = last24h.filter(d => d && !d.approved).slice(-2);

        // 2. Persistent custom schedules & watchers
        const allJobs = max?.scheduler?.listJobs?.() || [];
        const customJobs = allJobs.filter(j => j?.persistent);
        const activeCustom = customJobs.filter(j => !j.paused && !j.completed).length;
        const pausedCustom = customJobs.filter(j => j.paused && !j.completed).length;
        const watchChanges = max?.scheduler?.stats?.watchChanges ?? 0;

        // 3. Goals & outcome stats
        const goals    = max?.goals?.listActive?.().slice(0, 5) || [];
        const outcomes = max?.outcomes?.getStats?.() || {};
        const rate     = outcomes.total > 0
            ? `${Math.round((outcomes.success / outcomes.total) * 100)}%`
            : '—';

        // 4. Cluster, Quant Sentinel & Web Security state
        const somaOnline = Boolean(max?.soma?.available || max?.soma?._available);
        const qStatus = max?.quantSentinel?.getStatus?.() || max?.quantSentinel || null;
        const qPolls = qStatus?.totalPolls ?? qStatus?.polls ?? 0;
        const qSignals = qStatus?.signalsDetected ?? qStatus?.signals ?? 0;
        const taint = max?.autonomy?.getWebTaint?.() || max?.autonomy?._webTaint || null;
        const securityLine = taint
            ? `Web Security: TAINTED (${taint.verdict || 'hostile'} from ${taint.url || taint.source || 'web'})`
            : 'Web Security: clean';

        const lines = [
            `## MAX — Morning Briefing · ${day}`,
            '',
            `**Autonomous Governance (24h)** — ${last24h.length} judged (${approved} approved · ${denied} denied | SOMA: ${somaCount}, MAX: ${maxCount}, Rails: ${railCount})`,
            ...vetoes.map(v => `• Veto: \`${v.tool}.${v.action}\` (${v.judge}): ${String(v.reason || '').slice(0, 100)}`),
            '',
            `**Schedules & Watchers** — ${activeCustom} active · ${pausedCustom} paused · ${watchChanges} watch diff(s)`,
            ...(customJobs.length > 0
                ? customJobs.slice(0, 4).map(j => {
                    const state = j.completed ? 'done' : (j.paused ? 'paused' : `next ${j.nextRunIn || '?'}`);
                    return `• \`${j.id}\` [${j.type}] ${String(j.label || '').slice(0, 50)} (${state})`;
                })
                : ['• *(no custom schedules)*']),
            '',
            `**Active Goals (${goals.length})** · Actions: ${outcomes.total || 0} (${rate} success)`,
            ...(goals.length > 0
                ? goals.map(g => `• **${String(g.title || '').slice(0, 70)}** \`${g.status || 'pending'}\``)
                : ['• *(none)*']),
            '',
            `**Cluster & Defense** — SOMA Queen: ${somaOnline ? 'online' : 'offline'} · Quant: ${qPolls} polls/${qSignals} sig · ${securityLine}`
        ];

        const text = lines.join('\n');
        return text.length <= 1900 ? text : `${text.slice(0, 1897)}...`;
    }

    async briefing(max, options = {}) {
        if (!this.enabled) return false;
        const content = this.buildBriefing(max);
        return await this._send(content, true, options);
    }

    async sendReceipt({ title, summary = '', status = 'done', judge = null, toolsUsed = [], dm = false, userId = null, force = false } = {}) {
        if (!this.enabled) return false;
        const icon = status === 'vetoed' ? '🛡️' : (status === 'failed' ? '⚠️' : '✅');
        const parts = [`${icon} **${title || 'MAX Autonomous Action'}**`];
        if (judge) parts.push(`Judge: ${judge}`);
        if (Array.isArray(toolsUsed) && toolsUsed.length > 0) parts.push(`Tools: ${toolsUsed.join(', ')}`);
        if (summary) parts.push(String(summary).slice(0, 800));
        return await this.notify(parts.join('\n'), {
            force,
            dm: Boolean(dm),
            ...(userId ? { userId } : {})
        });
    }

    getStatus() {
        return { enabled: this.enabled, channelId: this._channelId, ...this.stats, cooldownMs: this.cooldownMs };
    }

    // ── Internal ──────────────────────────────────────────────────────────

    async _send(content, force = false, options = {}) {
        if (!this._discord) return false;

        const now = Date.now();
        if (!force && now - this._lastSent < this.cooldownMs) {
            this.stats.dropped++;
            return false;
        }

        try {
            let result = null;
            if (options.dm || options.directMessage) {
                if (typeof this._discord.actions?.sendDM === 'function') {
                    result = await this._discord.actions.sendDM({
                        userId: options.userId,
                        message: content
                    });
                } else if (typeof this._discord.sendDM === 'function') {
                    result = await this._discord.sendDM({
                        userId: options.userId,
                        message: content
                    });
                }
            }

            if (!result || !result.success) {
                if (!this._channelId) return false;
                result = await this._discord.actions.send({
                    channelId: this._channelId,
                    message:   content
                });
            }

            if (result.success) {
                this._lastSent = Date.now();
                this.stats.sent++;
                return true;
            }
            this.stats.errors++;
            return false;
        } catch {
            this.stats.errors++;
            return false;
        }
    }
}
