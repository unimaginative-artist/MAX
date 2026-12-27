// ═══════════════════════════════════════════════════════════════════════════
// ExecutionCadenceStore.js — Durable 12-state collaborative cadence & resume
//
// Persists execution state atomically to data/execution-cadence/<taskId>.json
// matching SOMA's 12-state cadence protocol:
//   received -> acknowledged -> planning -> working -> progress_update ->
//   replanning -> blocked -> awaiting_user -> verifying -> completed ->
//   failed -> resumable
//
// Provides:
//   - All 10 required fields + channelId + originalTask
//   - Warp-speed 1-2 sentence acknowledgment formatter
//   - Milestone-only progress updates (never empty filler)
//   - Compact 5-section Final Report formatter
//   - True "resume" / "keep going" recovery from disk across restarts
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';

export const CADENCE_PHASES = Object.freeze([
    'received',
    'acknowledged',
    'planning',
    'working',
    'progress_update',
    'replanning',
    'blocked',
    'awaiting_user',
    'verifying',
    'completed',
    'failed',
    'resumable'
]);

const VALID_PHASE_SET = new Set(CADENCE_PHASES);
const RESUMABLE_PHASES = new Set(['resumable', 'blocked', 'awaiting_user', 'working', 'replanning']);

export const RESUME_COMMAND_RE = /^(?:please\s+)?(?:resume|keep\s+going|continue(?:\s+(?:that|this|the\s+task|working))?|pick\s+(?:that|it)\s+back\s+up)[.!?\s]*$/i;

export function isResumeRequest(text) {
    return RESUME_COMMAND_RE.test(String(text || '').trim());
}

function safeTaskFilename(taskId) {
    return String(taskId || 'unknown').replace(/[^a-zA-Z0-9._-]/g, '_');
}

export class ExecutionCadenceStore {
    constructor({ dir = path.resolve(process.cwd(), 'data', 'execution-cadence') } = {}) {
        this.dir = dir;
        fs.mkdirSync(this.dir, { recursive: true });
    }

    _filePath(taskId) {
        return path.join(this.dir, `${safeTaskFilename(taskId)}.json`);
    }

    _writeAtomic(record) {
        fs.mkdirSync(this.dir, { recursive: true });
        const dest = this._filePath(record.taskId);
        const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(record, null, 2), 'utf8');
        fs.renameSync(tmp, dest);
        return record;
    }

    create({
        taskId = `task_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        channelId = null,
        originalTask = '',
        currentPlan = [],
        nextAction = 'Inspect target files and plan execution',
        nextCheckInCondition = 'on first discovery, failure/replan, or verification result'
    } = {}) {
        const now = new Date().toISOString();
        const record = {
            taskId,
            channelId: channelId ? String(channelId) : null,
            originalTask: String(originalTask || '').trim(),
            phase: 'received',
            lastCompletedAction: 'Task received',
            nextAction: String(nextAction || ''),
            progressTimestamp: now,
            currentPlan: Array.isArray(currentPlan) ? currentPlan : (currentPlan ? [String(currentPlan)] : []),
            blockers: [],
            artifacts: [],
            verificationStatus: 'pending',
            nextCheckInCondition: String(nextCheckInCondition || ''),
            commandsRun: [],
            history: [{ phase: 'received', at: now, note: 'Task received' }]
        };
        return this._writeAtomic(record);
    }

    get(taskId) {
        const fp = this._filePath(taskId);
        if (!fs.existsSync(fp)) return null;
        try {
            return JSON.parse(fs.readFileSync(fp, 'utf8'));
        } catch {
            return null;
        }
    }

    transition(taskId, phase, patch = {}) {
        if (!VALID_PHASE_SET.has(phase)) {
            throw new Error(`Invalid cadence phase: ${phase}`);
        }
        const existing = this.get(taskId);
        if (!existing) {
            throw new Error(`Cadence record not found: ${taskId}`);
        }

        const now = new Date().toISOString();
        const mergedArtifacts = patch.artifacts
            ? [...new Set([...(existing.artifacts || []), ...patch.artifacts])]
            : existing.artifacts;
        const mergedCommands = patch.commandsRun
            ? [...new Set([...(existing.commandsRun || []), ...patch.commandsRun])]
            : existing.commandsRun;
        const mergedBlockers = patch.blockers !== undefined
            ? (Array.isArray(patch.blockers) ? patch.blockers : [String(patch.blockers)])
            : existing.blockers;

        const updated = {
            ...existing,
            ...(patch.lastCompletedAction !== undefined ? { lastCompletedAction: String(patch.lastCompletedAction) } : {}),
            ...(patch.nextAction !== undefined ? { nextAction: String(patch.nextAction) } : {}),
            ...(patch.currentPlan !== undefined ? { currentPlan: Array.isArray(patch.currentPlan) ? patch.currentPlan : [String(patch.currentPlan)] } : {}),
            ...(patch.verificationStatus !== undefined ? { verificationStatus: String(patch.verificationStatus) } : {}),
            ...(patch.nextCheckInCondition !== undefined ? { nextCheckInCondition: String(patch.nextCheckInCondition) } : {}),
            phase,
            blockers: mergedBlockers,
            artifacts: mergedArtifacts,
            commandsRun: mergedCommands,
            progressTimestamp: now,
            history: [
                ...(existing.history || []).slice(-29),
                { phase, at: now, note: String(patch.note || patch.lastCompletedAction || phase).slice(0, 180) }
            ]
        };

        return this._writeAtomic(updated);
    }

    listRecent({ channelId = null, limit = 20 } = {}) {
        if (!fs.existsSync(this.dir)) return [];
        const files = fs.readdirSync(this.dir).filter(f => f.endsWith('.json'));
        const records = [];
        for (const f of files) {
            try {
                const rec = JSON.parse(fs.readFileSync(path.join(this.dir, f), 'utf8'));
                if (channelId && rec.channelId !== String(channelId)) continue;
                records.push(rec);
            } catch {}
        }
        records.sort((a, b) => String(b.progressTimestamp || '').localeCompare(String(a.progressTimestamp || '')));
        return records.slice(0, limit);
    }

    /**
     * Locate the most recent resumable/blocked cadence record for a channel (or globally).
     */
    findLatestResumable({ channelId = null } = {}) {
        const recent = this.listRecent({ channelId, limit: 30 });
        return recent.find(r => RESUMABLE_PHASES.has(r.phase)) || null;
    }

    /**
     * Warp-speed 1-2 sentence acknowledgment: intended outcome + first concrete action + check-in condition.
     */
    formatAcknowledgment(record) {
        const shortTask = String(record.originalTask || '').replace(/\s+/g, ' ').trim().slice(0, 110);
        return `On it (\`${record.taskId}\`): **${shortTask}** — starting with ${record.nextAction}. I’ll check in ${record.nextCheckInCondition}.`;
    }

    /**
     * Format a milestone update ONLY for meaningful events (discovery, failure/replan, verification).
     * Returns null for empty/filler events so MAX never spams "I'm working on it."
     */
    formatMilestoneUpdate({ kind = '', detail = '', nextAction = '' } = {}) {
        const cleanDetail = String(detail || '').trim();
        if (!cleanDetail) return null;
        if (!['discovery', 'edit', 'failure_replan', 'verification', 'blocked'].includes(kind)) {
            return null;
        }
        const icons = {
            discovery: '🔎',
            edit: '✏️',
            failure_replan: '🔄',
            verification: '🧪',
            blocked: '🛑'
        };
        const nextSuffix = nextAction ? ` Next: ${nextAction}` : '';
        return `${icons[kind]} **${cleanDetail}**${nextSuffix}`;
    }

    /**
     * Build a resume prompt from a saved cadence record so MAX continues cleanly
     * from `nextAction` with prior artifacts and blockers intact.
     */
    buildResumePrompt(record) {
        const lines = [
            `RESUME TASK (${record.taskId}): ${record.originalTask}`,
            `Prior phase: ${record.phase}`,
            `Last completed action: ${record.lastCompletedAction}`,
            `Next action to execute now: ${record.nextAction}`
        ];
        if (record.artifacts?.length > 0) {
            lines.push(`Artifacts already touched/found: ${record.artifacts.join(', ')}`);
        }
        if (record.blockers?.length > 0) {
            lines.push(`Previous blocker(s): ${record.blockers.join('; ')}`);
        }
        lines.push('Continue directly from Next action without repeating already-completed work.');
        return lines.join('\n');
    }

    /**
     * Compact 5-section Final Report matching the collaborative cadence spec.
     */
    formatFinalReport(record, {
        workPerformed = '',
        artifactsChanged = null,
        commandsRun = null,
        remainingLimitations = 'None.',
        recommendedNextSteps = 'Ready for next task.'
    } = {}) {
        const artifacts = Array.isArray(artifactsChanged) ? artifactsChanged : (record?.artifacts || []);
        const commands = Array.isArray(commandsRun) ? commandsRun : (record?.commandsRun || []);
        const statusIcon = record?.phase === 'completed' ? '✅' : (record?.phase === 'resumable' ? '⏸️' : '❌');
        const header = `${statusIcon} **${record?.phase === 'completed' ? 'Completed' : `Task ${record?.phase || 'failed'}`}** (\`${record?.taskId || 'task'}\`)`;

        return [
            header,
            `**Work Performed:** ${String(workPerformed || record?.lastCompletedAction || 'No verified work recorded.').slice(0, 420)}`,
            `**Artifacts Changed:** ${artifacts.length > 0 ? artifacts.map(a => `\`${a}\``).join(', ') : 'none'}`,
            `**Commands/Tests Run:** ${commands.length > 0 ? commands.slice(0, 6).map(c => `\`${c}\``).join(', ') : 'none'}`,
            `**Remaining Limitations:** ${String(remainingLimitations || 'None.').slice(0, 220)}`,
            `**Recommended Next Steps:** ${String(recommendedNextSteps || 'None.').slice(0, 220)}`
        ].join('\n');
    }
}
