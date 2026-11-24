// ═══════════════════════════════════════════════════════════════════════════
// ScheduleManager.js — Natural-language Discord self-scheduling & `schedule` tool
//
// Lets operators (via Discord) and MAX himself (via TOOL:schedule:...) create,
// list, pause, resume, run, and delete persistent action schedules, URL
// change-watchers, and one-shot reminders.
// ═══════════════════════════════════════════════════════════════════════════

import crypto from 'crypto';

const UNIT_ALIASES = {
    s: 's', sec: 's', secs: 's', second: 's', seconds: 's',
    m: 'm', min: 'm', mins: 'm', minute: 'm', minutes: 'm',
    h: 'h', hr: 'h', hrs: 'h', hour: 'h', hours: 'h',
    d: 'd', day: 'd', days: 'd'
};

export function parseClockTime(str) {
    if (!str || typeof str !== 'string') return null;
    const cleaned = str.trim().toLowerCase();
    const ampm = cleaned.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)$/);
    if (ampm) {
        let h = parseInt(ampm[1], 10);
        const m = ampm[2] ? parseInt(ampm[2], 10) : 0;
        if (h < 1 || h > 12 || m < 0 || m > 59) return null;
        if (ampm[3] === 'pm' && h < 12) h += 12;
        if (ampm[3] === 'am' && h === 12) h = 0;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
    const h24 = cleaned.match(/^(\d{1,2}):(\d{2})$/);
    if (h24) {
        const h = parseInt(h24[1], 10);
        const m = parseInt(h24[2], 10);
        if (h < 0 || h > 23 || m < 0 || m > 59) return null;
        return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
    }
    return null;
}

export function parseDurationMs(amount, unitRaw) {
    const n = Number(amount);
    if (!Number.isFinite(n) || n <= 0) return null;
    const unit = UNIT_ALIASES[String(unitRaw || '').trim().toLowerCase()];
    if (!unit) return null;
    if (unit === 's') {
        const secs = Math.max(10, Math.round(n));
        return { ms: secs * 1000, every: `${secs}s` };
    }
    if (unit === 'm') {
        const mins = Math.max(1, Math.round(n));
        return { ms: mins * 60_000, every: `${mins}m` };
    }
    if (unit === 'h') {
        const hrs = Math.max(1, Math.round(n));
        return { ms: hrs * 3_600_000, every: `${hrs}h` };
    }
    const days = Math.max(1, Math.round(n));
    return { ms: days * 86_400_000, every: `${days}d` };
}

function makeJobId(prefix, seed) {
    const slug = String(seed || 'job')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 20) || 'job';
    const hash = crypto.createHash('sha1').update(`${prefix}:${seed}`).digest('hex').slice(0, 4);
    return `${prefix}_${slug}_${hash}`;
}

export function parseNaturalSchedule(text, now = Date.now()) {
    const raw = String(text || '').trim();
    if (!raw) return { intent: 'unknown' };

    const dm = /\b(?:dm\s+me|direct\s+message(?:\s+me)?|private\s+message(?:\s+me)?|privately)\b/i.test(raw);

    // 1. List schedules / watchers / reminders
    if (/^(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?(?:list|show|view|get|check|what\s+are|what'?s)\s+(?:all\s+|the\s+|my\s+|active\s+)?(?:schedules?|cron(?:\s*jobs?)?|watchers?|reminders?|scheduled\s+(?:tasks?|jobs?))\s*[?.!]*$/i.test(raw)
        || /^(?:list|show)\s+(?:schedules?|watchers?|reminders?)\b/i.test(raw)) {
        return { intent: 'list' };
    }

    // 2. Pause / Resume / Delete / Run schedule <id>
    const ctrlMatch = raw.match(/^(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?(pause|stop|disable|resume|enable|unpause|cancel|delete|remove|unwatch|run)\s+(?:the\s+|my\s+)?(?:(?:schedule|cron\s*job|job|watcher|reminder)\s+)?([a-z0-9_.:/-]{3,64})(?:\s+now)?[.!]*$/i);
    if (ctrlMatch) {
        const verb = ctrlMatch[1].toLowerCase();
        const id = ctrlMatch[2];
        if (!/^https?:\/\//i.test(id)) {
            if (['pause', 'stop', 'disable'].includes(verb)) return { intent: 'pause', id };
            if (['resume', 'enable', 'unpause'].includes(verb)) return { intent: 'resume', id };
            if (['cancel', 'delete', 'remove', 'unwatch'].includes(verb)) return { intent: 'delete', id };
            if (verb === 'run') return { intent: 'run', id };
        }
    }

    // 3. URL Watcher: "watch <url> [every <N><unit>|hourly|daily|at <time>] [for <keyword>] [and dm me]"
    const watchMatch = raw.match(/^(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?(?:watch|monitor|track)\s+(https?:\/\/[^\s<>()]+)(.*)$/i);
    if (watchMatch) {
        const url = watchMatch[1].replace(/[.,;!?]+$/, '');
        let tail = (watchMatch[2] || '').trim();

        let every = '1h';
        let at = null;

        const atMatch = tail.match(/\b(?:every\s+(?:day|morning|night)\s+)?at\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)/i);
        if (atMatch) {
            const parsedAt = parseClockTime(atMatch[1]);
            if (parsedAt) {
                at = parsedAt;
                every = null;
            }
        } else {
            const everyMatch = tail.match(/\bevery\s+(\d+)\s*(s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?)\b/i);
            if (everyMatch) {
                const dur = parseDurationMs(everyMatch[1], everyMatch[2]);
                if (dur) every = dur.every;
            } else if (/\bhourly\b/i.test(tail)) {
                every = '1h';
            } else if (/\bdaily\b/i.test(tail)) {
                at = '08:00';
                every = null;
            }
        }

        let keyword = null;
        const kwMatch = tail.match(/\bfor\s+(?:changes?\s+(?:matching|containing|about|with)|keyword|mentions?\s+of|updates?\s+on)\s+["']?([^"'\n,.;!?]+)["']?/i)
            || tail.match(/\b(?:containing|matching)\s+["']?([^"'\n,.;!?]+)["']?/i);
        if (kwMatch && !/\bchanges?\b/i.test(kwMatch[1].trim())) {
            keyword = kwMatch[1].trim().slice(0, 80);
        }

        let hostSlug = 'site';
        try {
            hostSlug = new URL(url).hostname.replace(/^www\./, '');
        } catch {}

        const id = makeJobId('watch', url);
        return {
            intent: 'create',
            job: {
                id,
                type: 'watch',
                label: `Watch ${hostSlug}${keyword ? ` (${keyword})` : ''}`,
                url,
                ...(every ? { every } : {}),
                ...(at ? { at } : {}),
                ...(keyword ? { keyword } : {}),
                dm,
                notify: true,
                persistent: true
            }
        };
    }

    // 4. One-shot reminder: "remind me in <N> <unit> [to|about|that] <msg>" or "remind me at <clock> [to|about|that] <msg>"
    const remInMatch = raw.match(/^(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?remind\s+me\s+in\s+(\d+)\s*(s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?)(?:\s+(?:to|about|that))?\s+(.+)$/i);
    if (remInMatch) {
        const dur = parseDurationMs(remInMatch[1], remInMatch[2]);
        const message = remInMatch[3].trim();
        if (dur && message) {
            return {
                intent: 'create',
                job: {
                    id: makeJobId('rem', `${now}_${message}`),
                    type: 'reminder',
                    label: message.slice(0, 80),
                    message,
                    runAt: now + dur.ms,
                    oneShot: true,
                    dm: true,
                    notify: true,
                    persistent: true
                }
            };
        }
    }

    const remAtMatch = raw.match(/^(?:please\s+)?(?:(?:can|could|would)\s+you\s+)?remind\s+me\s+at\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)(?:\s+(?:to|about|that))?\s+(.+)$/i);
    if (remAtMatch) {
        const parsedClock = parseClockTime(remAtMatch[1]);
        const message = remAtMatch[2].trim();
        if (parsedClock && message) {
            const [hour, minute] = parsedClock.split(':').map(Number);
            const target = new Date(now);
            target.setHours(hour, minute, 0, 0);
            if (target.getTime() <= now) {
                target.setDate(target.getDate() + 1);
            }
            return {
                intent: 'create',
                job: {
                    id: makeJobId('rem', `${target.getTime()}_${message}`),
                    type: 'reminder',
                    label: message.slice(0, 80),
                    message,
                    runAt: target.getTime(),
                    oneShot: true,
                    dm: true,
                    notify: true,
                    persistent: true
                }
            };
        }
    }

    // 5. Recurring execute job: daily wall-clock or interval
    const dailyExec = raw.match(/^(?:please\s+)?(?:every\s+(?:day|morning|afternoon|evening|night)\s+at|daily\s+at)\s+(\d{1,2}(?::\d{2})?\s*(?:am|pm)?)\s*[,:]?\s+(.+)$/i);
    if (dailyExec) {
        const parsedAt = parseClockTime(dailyExec[1]);
        const task = dailyExec[2].trim();
        if (parsedAt && task) {
            const mode = /\b(?:fix|edit|write|patch|commit|build|create|refactor|update)\b/i.test(task) ? 'modify' : 'general';
            return {
                intent: 'create',
                job: {
                    id: makeJobId('sched', `${parsedAt}_${task}`),
                    type: 'execute',
                    label: task.slice(0, 80),
                    task,
                    at: parsedAt,
                    mode,
                    dm,
                    notify: true,
                    persistent: true
                }
            };
        }
    }

    const everyExec = raw.match(/^(?:please\s+)?every\s+(\d+)\s*(s|secs?|seconds?|m|mins?|minutes?|h|hrs?|hours?|d|days?)\s*[,:]?\s+(.+)$/i);
    if (everyExec) {
        const dur = parseDurationMs(everyExec[1], everyExec[2]);
        const task = everyExec[3].trim();
        if (dur && task) {
            const mode = /\b(?:fix|edit|write|patch|commit|build|create|refactor|update)\b/i.test(task) ? 'modify' : 'general';
            return {
                intent: 'create',
                job: {
                    id: makeJobId('sched', `${dur.every}_${task}`),
                    type: 'execute',
                    label: task.slice(0, 80),
                    task,
                    every: dur.every,
                    mode,
                    dm,
                    notify: true,
                    persistent: true
                }
            };
        }
    }

    return { intent: 'unknown' };
}

function formatCadence(job) {
    if (job.at) return `daily at \`${job.at}\``;
    if (job.every) return `every \`${job.every}\``;
    if (Number.isFinite(job.runAt)) return `once at \`${new Date(job.runAt).toLocaleString()}\``;
    return 'unknown';
}

export class ScheduleManager {
    constructor(max) {
        this.max = max;
    }

    async handleDiscordCommand(content, payload = {}) {
        const scheduler = this.max?.scheduler;
        if (!scheduler) {
            return 'Scheduler is not initialized yet.';
        }

        const parsed = parseNaturalSchedule(content);

        if (parsed.intent === 'unknown') {
            return [
                'Here is how to schedule tasks or watchers with me:',
                '• `every morning at 8am scrape https://news.ycombinator.com and dm me the top 5`',
                '• `every 30m check the repository status and run unit tests`',
                '• `watch https://example.com every 1h`',
                '• `remind me in 2 hours to check SOMA memory`',
                '• `list schedules`, `pause schedule <id>`, `resume schedule <id>`, `cancel schedule <id>`'
            ].join('\n');
        }

        if (parsed.intent === 'list') {
            const jobs = scheduler.listJobs();
            const custom = jobs.filter(j => j.persistent);
            const builtIn = jobs.filter(j => !j.persistent);
            if (jobs.length === 0) return 'No scheduled jobs are currently registered.';

            const lines = [];
            if (custom.length > 0) {
                lines.push(`**Custom Action Schedules & Watchers (${custom.length}):**`);
                for (const j of custom) {
                    const state = j.completed ? 'done' : (j.paused ? 'paused' : `next ${j.nextRunIn}`);
                    lines.push(`• \`${j.id}\` [${j.type}] — ${j.label} (${formatCadence(j)} · ${state})`);
                }
            } else {
                lines.push('**Custom Action Schedules & Watchers (0):** *(none created yet)*');
            }
            lines.push(`\n**System Background Jobs:** ${builtIn.length} active (\`run_now\` or \`list\`).`);
            return lines.join('\n');
        }

        if (parsed.intent === 'pause') {
            const ok = scheduler.pauseJob(parsed.id);
            return ok
                ? `⏸️ Paused schedule \`${parsed.id}\`. Use \`resume schedule ${parsed.id}\` anytime.`
                : `Schedule \`${parsed.id}\` not found. Say \`list schedules\` to see exact IDs.`;
        }

        if (parsed.intent === 'resume') {
            const ok = scheduler.resumeJob(parsed.id);
            return ok
                ? `▶️ Resumed schedule \`${parsed.id}\`.`
                : `Schedule \`${parsed.id}\` not found. Say \`list schedules\` to see exact IDs.`;
        }

        if (parsed.intent === 'delete') {
            const ok = scheduler.removeJob(parsed.id);
            return ok
                ? `🗑️ Deleted schedule \`${parsed.id}\`.`
                : `Schedule \`${parsed.id}\` not found. Say \`list schedules\` to see exact IDs.`;
        }

        if (parsed.intent === 'run') {
            const res = await scheduler.runJobNow(parsed.id);
            return res?.success
                ? `⚡ Executed \`${parsed.id}\` immediately.`
                : `Could not run \`${parsed.id}\`: ${res?.error || 'not found'}.`;
        }

        // intent === 'create'
        const job = { ...parsed.job };
        if (job.dm && payload?.authorId) {
            job.userId = payload.authorId;
        }
        const saved = scheduler.addPersistentJob(job);
        if (!saved) {
            return 'Could not register schedule — invalid interval or time expression.';
        }

        if (job.type === 'watch' && payload?.skipAutoBaseline !== true) {
            setImmediate(() => scheduler.runJobNow(job.id).catch(() => {}));
        }

        return [
            `✅ Scheduled **[${job.type}]** \`${job.id}\` (${formatCadence(job)})`,
            `Task: ${job.url || job.message || job.task || job.label}`,
            job.type === 'watch'
                ? `Capturing initial baseline now — I’ll ping you only when the content changes. Manage: \`pause schedule ${job.id}\` / \`cancel schedule ${job.id}\``
                : `Manage: \`pause schedule ${job.id}\` / \`cancel schedule ${job.id}\``
        ].join('\n');
    }
}

export function createScheduleTool(max) {
    return {
        name: 'schedule',
        description: `Create, list, pause, resume, run, or delete persistent cron jobs, URL change-watchers, and reminders.
Actions:
  create   → TOOL:schedule:create:{"id":"optional_id","type":"execute|watch|reminder","label":"Daily check","every":"1h","at":"08:00","runAt":1795550000000,"task":"...","url":"https://...","keyword":"optional","message":"...","dm":true}
  list     → TOOL:schedule:list:{}
  pause    → TOOL:schedule:pause:{"id":"sched_id"}
  resume   → TOOL:schedule:resume:{"id":"sched_id"}
  delete   → TOOL:schedule:delete:{"id":"sched_id"}
  run_now  → TOOL:schedule:run_now:{"id":"sched_id"}`,
        actions: {
            create: async (params = {}) => {
                const scheduler = max?.scheduler;
                if (!scheduler) return { success: false, error: 'Scheduler not initialized' };
                const type = ['execute', 'watch', 'reminder', 'brain'].includes(params.type)
                    ? params.type
                    : (params.url ? 'watch' : (params.message && params.runAt ? 'reminder' : 'execute'));
                if (type === 'watch' && !params.url) {
                    return { success: false, error: 'url is required for watch jobs' };
                }
                if (type === 'execute' && !params.task && !params.prompt) {
                    return { success: false, error: 'task is required for execute jobs' };
                }
                const id = params.id || makeJobId(
                    type === 'watch' ? 'watch' : (type === 'reminder' ? 'rem' : 'sched'),
                    params.url || params.task || params.label || String(Date.now())
                );
                const job = {
                    ...params,
                    id,
                    type,
                    label: params.label || (params.task || params.url || params.message || id).slice(0, 80),
                    oneShot: params.oneShot ?? (type === 'reminder' || Number.isFinite(params.runAt)),
                    persistent: true,
                    notify: params.notify ?? true
                };
                const saved = scheduler.addPersistentJob(job);
                if (!saved) {
                    return { success: false, error: 'Invalid schedule (provide every, at "HH:MM", or runAt timestamp)' };
                }
                return { success: true, id: saved.id, job: { id: saved.id, type: saved.type, label: saved.label, every: saved.every, at: saved.at, runAt: saved.runAt } };
            },
            list: async () => {
                const scheduler = max?.scheduler;
                if (!scheduler) return { success: false, error: 'Scheduler not initialized' };
                return { success: true, jobs: scheduler.listJobs() };
            },
            pause: async ({ id } = {}) => {
                if (!id) return { success: false, error: 'id is required' };
                const ok = Boolean(max?.scheduler?.pauseJob(id));
                return ok ? { success: true, id, paused: true } : { success: false, error: `Schedule "${id}" not found` };
            },
            resume: async ({ id } = {}) => {
                if (!id) return { success: false, error: 'id is required' };
                const ok = Boolean(max?.scheduler?.resumeJob(id));
                return ok ? { success: true, id, paused: false } : { success: false, error: `Schedule "${id}" not found` };
            },
            delete: async ({ id } = {}) => {
                if (!id) return { success: false, error: 'id is required' };
                const ok = Boolean(max?.scheduler?.removeJob(id));
                return ok ? { success: true, id, deleted: true } : { success: false, error: `Schedule "${id}" not found` };
            },
            run_now: async ({ id } = {}) => {
                if (!id) return { success: false, error: 'id is required' };
                if (!max?.scheduler) return { success: false, error: 'Scheduler not initialized' };
                return await max.scheduler.runJobNow(id);
            }
        }
    };
}
