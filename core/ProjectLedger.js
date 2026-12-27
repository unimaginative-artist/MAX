// ═══════════════════════════════════════════════════════════════════════════
// ProjectLedger.js — Living Project Roadmap & Invariants on Disk
//
// Persists long-horizon project state atomically to:
//   .max/projects/<projectId>/roadmap.json
//
// Keeps Day 28 just as sharp as Day 1 by maintaining a compact (<350 token)
// disk-verified brief: vision, invariants, milestone tree, known bugs,
// last verified commit, and recent Reality Audit receipts.
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';

function slugifyId(name) {
    return String(name || 'project')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 40) || 'project';
}

export class ProjectLedger {
    constructor({ baseDir = path.resolve(process.cwd(), '.max', 'projects') } = {}) {
        this.baseDir = baseDir;
        fs.mkdirSync(this.baseDir, { recursive: true });
    }

    _projectPath(projectId) {
        return path.join(this.baseDir, slugifyId(projectId), 'roadmap.json');
    }

    _writeAtomic(project) {
        const dest = this._projectPath(project.projectId);
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        const tmp = `${dest}.${process.pid}.${Date.now()}.tmp`;
        fs.writeFileSync(tmp, JSON.stringify(project, null, 2), 'utf8');
        fs.renameSync(tmp, dest);
        return project;
    }

    create({
        projectId = null,
        name = 'Untitled Project',
        repoRoot = process.cwd(),
        vision = '',
        invariants = [],
        testCommand = null,
        visualUrl = null,
        milestones = []
    } = {}) {
        const id = slugifyId(projectId || name);
        const now = new Date().toISOString();
        const normalizedMilestones = (Array.isArray(milestones) ? milestones : []).map((m, idx) => ({
            id: m.id || `M${idx + 1}`,
            title: String(m.title || `Milestone ${idx + 1}`),
            status: m.status || (idx === 0 ? 'in_progress' : 'pending'),
            phases: (Array.isArray(m.phases) ? m.phases : []).map((p, pIdx) => ({
                id: p.id || `M${idx + 1}_P${pIdx + 1}`,
                title: String(p.title || `Phase ${pIdx + 1}`),
                prompt: String(p.prompt || p.title || ''),
                targetFile: p.targetFile || null,
                verifyCommand: p.verifyCommand || null,
                status: p.status || 'pending',
                attempts: Number(p.attempts || 0),
                lastError: p.lastError || null
            }))
        }));

        const project = {
            projectId: id,
            name: String(name),
            repoRoot: path.resolve(repoRoot),
            vision: String(vision || ''),
            invariants: Array.isArray(invariants) ? invariants.map(String) : [],
            testCommand: testCommand || null,
            visualUrl: visualUrl || null,
            milestones: normalizedMilestones,
            knownBugs: [],
            completedPhasesTotal: 0,
            completedPhasesSinceAudit: 0,
            consecutiveFailures: 0,
            lastVerifiedCommit: null,
            lastAuditAt: null,
            auditHistory: [],
            createdAt: now,
            updatedAt: now
        };
        return this._writeAtomic(project);
    }

    get(projectId) {
        const fp = this._projectPath(projectId);
        if (!fs.existsSync(fp)) return null;
        try {
            return JSON.parse(fs.readFileSync(fp, 'utf8'));
        } catch {
            return null;
        }
    }

    save(project) {
        project.updatedAt = new Date().toISOString();
        return this._writeAtomic(project);
    }

    listProjects() {
        if (!fs.existsSync(this.baseDir)) return [];
        const entries = fs.readdirSync(this.baseDir, { withFileTypes: true });
        const out = [];
        for (const e of entries) {
            if (!e.isDirectory()) continue;
            const p = this.get(e.name);
            if (p) out.push(p);
        }
        out.sort((a, b) => String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')));
        return out;
    }

    /**
     * Find the next pending/in_progress phase across active milestones.
     * Automatically promotes completed milestones and activates the next one.
     */
    getNextActionablePhase(project) {
        if (!project || !Array.isArray(project.milestones)) return null;

        for (const m of project.milestones) {
            if (m.status === 'completed') continue;
            const nextPhase = (m.phases || []).find(p => p.status === 'pending' || p.status === 'in_progress' || p.status === 'failed');
            if (nextPhase) {
                if (m.status === 'pending') m.status = 'in_progress';
                return { milestone: m, phase: nextPhase };
            }
            // All phases in this milestone are done -> mark milestone complete and advance
            if ((m.phases || []).length > 0 && m.phases.every(p => p.status === 'completed')) {
                m.status = 'completed';
            }
        }
        return null;
    }

    /**
     * Render a compact (<350 token) Project Brief for Turn 1 context.
     */
    formatCompactBrief(project) {
        if (!project) return '';
        const activeM = (project.milestones || []).find(m => m.status !== 'completed') || project.milestones?.slice(-1)[0];
        const doneCount = (project.milestones || []).filter(m => m.status === 'completed').length;
        const lines = [
            `[PROJECT LEDGER: ${project.name} (${project.projectId})]`,
            `Vision: ${project.vision.slice(0, 180)}`,
            `Progress: ${doneCount}/${project.milestones?.length || 0} milestones complete | ${project.completedPhasesTotal} phases verified` +
                (project.lastVerifiedCommit ? ` | Last commit: ${project.lastVerifiedCommit}` : '')
        ];
        if (project.invariants?.length > 0) {
            lines.push(`Invariants: ${project.invariants.slice(0, 4).join('; ')}`);
        }
        if (activeM) {
            const pDone = (activeM.phases || []).filter(p => p.status === 'completed').length;
            lines.push(`Active Milestone (${activeM.id}): ${activeM.title} [${pDone}/${activeM.phases?.length || 0} phases]`);
        }
        if (project.knownBugs?.length > 0) {
            lines.push(`Known Bugs: ${project.knownBugs.slice(0, 4).join('; ')}`);
        }
        return lines.join('\n');
    }
}
