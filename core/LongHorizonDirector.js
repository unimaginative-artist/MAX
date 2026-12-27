// ═══════════════════════════════════════════════════════════════════════════
// LongHorizonDirector.js — Multi-Day Autonomous Project Director & Critic
//
// Enables MAX to work coherently on a long-running project (e.g. a game or
// multi-week app) without losing the plot:
//   1. Reads compact ProjectLedger + RepoMap (fresh context every phase)
//   2. Executes verified phases via PhaseExecutor / ReactiveCodingLoop
//   3. Automatically pauses to run a "Step-Back Reality Audit" every N phases,
//      on 2+ consecutive failures, or on milestone closeout:
//        - Inspects RepoMap + full test suite + optional runtime/Playwright check
//        - Critiques Reality on Disk vs. Roadmap
//        - Rewrites/injects bug-fix or next-step phases into roadmap.json
// ═══════════════════════════════════════════════════════════════════════════

import { ProjectLedger } from './ProjectLedger.js';
import { RepoMap } from './RepoMap.js';
import { parseFailureDiagnostic } from './WarpExecutionBlock.js';
import { DevinDeliveryManager } from './DevinDeliveryManager.js';

export class LongHorizonDirector {
    constructor({
        ledger = null,
        codingLoop = null,
        phaseExecutor = null,
        tools = null,
        criticThink = null,
        auditIntervalPhases = 3
    } = {}) {
        this.ledger = ledger || new ProjectLedger();
        this.codingLoop = codingLoop;
        this.phaseExecutor = phaseExecutor;
        this.tools = tools;
        this.criticThink = criticThink;
        this.auditIntervalPhases = Math.max(1, Number(auditIntervalPhases) || 3);
    }

    /**
     * Decide whether MAX should stop coding and run a Step-Back Reality Audit.
     */
    needsReorientation(project) {
        if (!project) return { needed: false, reason: 'no_project' };
        if (project.consecutiveFailures >= 2) {
            return { needed: true, reason: 'consecutive_failures_drift_guard' };
        }
        if (project.completedPhasesSinceAudit >= this.auditIntervalPhases) {
            return { needed: true, reason: 'periodic_cadence_audit' };
        }
        const activeM = (project.milestones || []).find(m => m.status === 'in_progress');
        if (activeM && (activeM.phases || []).length > 0 && activeM.phases.every(p => p.status === 'completed')) {
            return { needed: true, reason: 'milestone_closeout_audit' };
        }
        return { needed: false, reason: 'on_track' };
    }

    async _runShell(command, cwd) {
        if (!command || !this.tools) return { skipped: true, ok: true };
        const res = await this.tools.execute('shell', 'run', { command, cwd });
        const exitCode = res?.exitCode ?? res?.code ?? (res?.success ? 0 : 1);
        const ok = res?.success === true && exitCode === 0;
        return {
            skipped: false,
            ok,
            exitCode,
            stdout: String(res?.stdout || '').slice(0, 1200),
            stderr: String(res?.stderr || res?.error || '').slice(0, 1200),
            diagnostic: ok ? null : (res?.diagnostic || parseFailureDiagnostic({
                command,
                exitCode,
                stdout: res?.stdout || '',
                stderr: res?.stderr || res?.error || ''
            }))
        };
    }

    /**
     * Step-Back Reality Audit: compare physical disk state (RepoMap, tests,
     * optional visual/runtime check) against the ProjectLedger and replan.
     */
    async runRealityAudit(projectId, {
        reason = 'manual_audit',
        verifyRuntime = null
    } = {}) {
        const project = this.ledger.get(projectId);
        if (!project) throw new Error(`Project not found: ${projectId}`);

        // 1. Gather physical reality on disk
        let repoSnapshot = '';
        try {
            repoSnapshot = new RepoMap({ rootDir: project.repoRoot }).buildForTask(
                `${project.name} ${project.vision}`,
                { maxFiles: 10, maxChars: 1400 }
            );
        } catch {}

        const testAudit = await this._runShell(project.testCommand, project.repoRoot);
        let runtimeAudit = { skipped: true, ok: true };
        if (project.visualUrl && typeof verifyRuntime === 'function') {
            try {
                const v = await verifyRuntime(project.visualUrl);
                runtimeAudit = { skipped: false, ok: v?.ok !== false, ...v };
            } catch (err) {
                runtimeAudit = { skipped: false, ok: false, error: err.message };
            }
        }

        // 2. Identify concrete regressions/bugs from physical evidence
        const discoveredBugs = [];
        if (!testAudit.skipped && !testAudit.ok) {
            const diag = testAudit.diagnostic;
            discoveredBugs.push(
                diag
                    ? `Test failure [${diag.errorType}]: ${diag.message}${diag.locations?.length ? ` @ ${diag.locations.join(', ')}` : ''}`
                    : `Test command failed (exit ${testAudit.exitCode}): ${project.testCommand}`
            );
        }
        if (!runtimeAudit.skipped && !runtimeAudit.ok) {
            discoveredBugs.push(`Runtime/Visual failure on ${project.visualUrl}: ${runtimeAudit.error || `${runtimeAudit.consoleErrors || 1} console error(s)`}`);
        }

        // 3. Consult optional LLM critic (or deterministic replanner when offline)
        let criticVerdict = null;
        if (typeof this.criticThink === 'function') {
            const auditPrompt = [
                'You are MAX stepping back to audit a long-running project against physical reality.',
                this.ledger.formatCompactBrief(project),
                repoSnapshot,
                `Audit Trigger: ${reason}`,
                `Test Suite: ${testAudit.skipped ? 'none' : (testAudit.ok ? 'PASSED' : `FAILED — ${discoveredBugs[0]}`)}`,
                `Runtime/Visual Check: ${runtimeAudit.skipped ? 'none' : (runtimeAudit.ok ? 'PASSED' : `FAILED — ${runtimeAudit.error || 'console errors'}`)}`,
                'Return strict JSON: {"status":"on_track|drifting|milestone_complete|blocked","summary":"...","injectPhase":{"title":"...","prompt":"...","targetFile":"..."}|null}'
            ].filter(Boolean).join('\n\n');
            try {
                const raw = await this.criticThink(auditPrompt);
                const match = String(raw || '').match(/\{[\s\S]*\}/);
                if (match) criticVerdict = JSON.parse(match[0]);
            } catch {}
        }

        // Deterministic fallback verdict when critic LLM is absent or unparseable
        if (!criticVerdict) {
            const hasFailure = discoveredBugs.length > 0 || project.consecutiveFailures >= 2;
            const activeM = (project.milestones || []).find(m => m.status === 'in_progress');
            const allPhasesDone = activeM && activeM.phases?.length > 0 && activeM.phases.every(p => p.status === 'completed');

            if (hasFailure) {
                criticVerdict = {
                    status: 'drifting',
                    summary: `Detected ${discoveredBugs.length || project.consecutiveFailures} issue(s) — injecting targeted repair phase before continuing.`,
                    injectPhase: {
                        title: `Repair: ${(discoveredBugs[0] || 'Resolve recent phase failures').slice(0, 70)}`,
                        prompt: `Fix the verified regression discovered during Reality Audit: ${discoveredBugs.join('; ') || 'Resolve prior failed phase cleanly.'}`,
                        targetFile: null,
                        verifyCommand: project.testCommand || null
                    }
                };
            } else if (allPhasesDone) {
                criticVerdict = {
                    status: 'milestone_complete',
                    summary: `Milestone ${activeM.id} (${activeM.title}) verified complete on disk.`,
                    injectPhase: null
                };
            } else {
                criticVerdict = {
                    status: 'on_track',
                    summary: 'Project is on track; continue next planned phase.',
                    injectPhase: null
                };
            }
        }

        // 4. Apply critic updates to ProjectLedger
        project.knownBugs = [...new Set([...discoveredBugs])];
        project.completedPhasesSinceAudit = 0;
        project.consecutiveFailures = 0;
        project.lastAuditAt = new Date().toISOString();

        const activeM = (project.milestones || []).find(m => m.status !== 'completed');
        if (criticVerdict.status === 'milestone_complete' && activeM && discoveredBugs.length === 0) {
            activeM.status = 'completed';
            const nextM = (project.milestones || []).find(m => m.status === 'pending');
            if (nextM) nextM.status = 'in_progress';
        } else if (criticVerdict.injectPhase && activeM) {
            const inj = criticVerdict.injectPhase;
            const repairId = `${activeM.id}_FIX_${Date.now().toString(36).slice(-4)}`;
            // Insert repair phase right at the front of remaining work
            const firstIncompleteIdx = activeM.phases.findIndex(p => p.status !== 'completed');
            const newPhase = {
                id: repairId,
                title: String(inj.title || 'Repair regression'),
                prompt: String(inj.prompt || inj.title || 'Fix regression'),
                targetFile: inj.targetFile || null,
                verifyCommand: inj.verifyCommand || project.testCommand || null,
                status: 'pending',
                attempts: 0,
                lastError: null
            };
            if (firstIncompleteIdx === -1) activeM.phases.push(newPhase);
            else activeM.phases.splice(firstIncompleteIdx, 0, newPhase);
        }

        const auditReceipt = {
            at: project.lastAuditAt,
            reason,
            status: criticVerdict.status,
            summary: criticVerdict.summary,
            testsOk: testAudit.ok,
            runtimeOk: runtimeAudit.ok,
            bugsFound: discoveredBugs.length
        };
        project.auditHistory = [...(project.auditHistory || []).slice(-19), auditReceipt];
        this.ledger.save(project);

        return { project, auditReceipt, criticVerdict, testAudit, runtimeAudit };
    }

    /**
     * Run a bounded autonomous work session (up to `maxPhasesPerSession` phases),
     * stepping back to audit & replan automatically whenever needed.
     */
    async runSession(projectId, {
        maxPhasesPerSession = 3,
        verifyRuntime = null,
        commitVerified = false,
        onProgress = null,
        signal = null
    } = {}) {
        const runner = this.codingLoop;
        if (!runner) throw new Error('LongHorizonDirector requires a ReactiveCodingLoop');

        let project = this.ledger.get(projectId);
        if (!project) throw new Error(`Project not found: ${projectId}`);

        const executedPhases = [];
        const auditsRun = [];

        for (let step = 0; step < maxPhasesPerSession; step++) {
            // Check if we should step back and audit BEFORE starting the next phase
            const reorient = this.needsReorientation(project);
            if (reorient.needed) {
                const audit = await this.runRealityAudit(projectId, { reason: reorient.reason, verifyRuntime });
                auditsRun.push(audit.auditReceipt);
                project = audit.project;
                if (audit.criticVerdict?.status === 'blocked') break;
            }

            const next = this.ledger.getNextActionablePhase(project);
            this.ledger.save(project);
            if (!next) {
                return {
                    success: true,
                    status: 'project_complete',
                    projectId,
                    executedPhases,
                    auditsRun,
                    brief: this.ledger.formatCompactBrief(project)
                };
            }

            const { milestone, phase } = next;
            phase.status = 'in_progress';
            phase.attempts = (phase.attempts || 0) + 1;
            this.ledger.save(project);

            const brief = this.ledger.formatCompactBrief(project);
            const phasePrompt = `${brief}\n\nCURRENT MILESTONE (${milestone.id}): ${milestone.title}\nCURRENT PHASE (${phase.id}): ${phase.title}\n${phase.prompt}`;

            const res = await runner.run(phasePrompt, {
                cwd: project.repoRoot,
                verifyCommand: phase.verifyCommand || project.testCommand || null,
                requiresEdit: true,
                onProgress,
                signal
            });

            if (res.success) {
                phase.status = 'completed';
                phase.lastError = null;
                project.completedPhasesTotal += 1;
                project.completedPhasesSinceAudit += 1;
                project.consecutiveFailures = 0;

                if (commitVerified && res.modifiedFiles?.length > 0) {
                    try {
                        const dm = new DevinDeliveryManager({ repoRoot: project.repoRoot });
                        const deliv = dm.deliverVerifiedChanges({
                            files: res.modifiedFiles,
                            taskTitle: `${milestone.id} ${phase.title}`,
                            createBranch: false,
                            commitChanges: true
                        });
                        if (deliv.delivered && deliv.commitHash) {
                            project.lastVerifiedCommit = deliv.commitHash;
                        }
                    } catch {}
                }
            } else {
                phase.status = 'failed';
                phase.lastError = res.error || res.reason || 'Phase failed';
                project.consecutiveFailures += 1;
            }

            executedPhases.push({
                milestoneId: milestone.id,
                phaseId: phase.id,
                title: phase.title,
                success: res.success,
                reason: res.reason,
                modifiedFiles: res.modifiedFiles || []
            });
            this.ledger.save(project);

            // Check if a step-back audit should trigger immediately after this phase
            const postCheck = this.needsReorientation(project);
            if (postCheck.needed) {
                const audit = await this.runRealityAudit(projectId, { reason: postCheck.reason, verifyRuntime });
                auditsRun.push(audit.auditReceipt);
                project = audit.project;
            }
        }

        return {
            success: executedPhases.some(p => p.success) || auditsRun.length > 0,
            status: 'session_checkpointed',
            projectId,
            executedPhases,
            auditsRun,
            brief: this.ledger.formatCompactBrief(project)
        };
    }
}
