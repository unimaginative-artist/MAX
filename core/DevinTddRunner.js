// ═══════════════════════════════════════════════════════════════════════════
// DevinTddRunner.js — Repro-First TDD Checklist & Visual Verification Runner
//
// Combines all 4 Devin-style pillars into one durable, receipt-backed flow:
//   Stage 1 (Reproduce): Run test/repro command first to capture baseline failure
//                        diagnostic (`file:line`, `errorType`, Expected/Received).
//   Stage 2 (Implement): Run 4-tool ReactiveCodingLoop with Compact RepoMap +
//                        baseline diagnostic + auto syntax/test repair until green.
//   Stage 3 (Verify & Deliver): Optional visual/browser console check +
//                        DevinDeliveryManager diffStat / task-branch commit +
//                        ExecutionCadenceStore 12-state persistence.
// ═══════════════════════════════════════════════════════════════════════════

import { parseFailureDiagnostic } from './WarpExecutionBlock.js';
import { DevinDeliveryManager } from './DevinDeliveryManager.js';

export class DevinTddRunner {
    constructor({
        codingLoop = null,
        tools = null,
        cadence = null,
        deliveryManager = null,
        repoRoot = process.cwd()
    } = {}) {
        this.codingLoop = codingLoop;
        this.tools = tools;
        this.cadence = cadence;
        this.repoRoot = repoRoot;
        this.deliveryManager = deliveryManager || new DevinDeliveryManager({ repoRoot });
    }

    async _runShell(command, cwd) {
        if (!this.tools) return { success: false, exitCode: 1, error: 'No tools registry available' };
        const res = await this.tools.execute('shell', 'run', { command, cwd });
        const exitCode = res?.exitCode ?? res?.code ?? (res?.success ? 0 : 1);
        return {
            success: res?.success === true && exitCode === 0,
            exitCode,
            stdout: String(res?.stdout || ''),
            stderr: String(res?.stderr || res?.error || ''),
            diagnostic: exitCode === 0 ? null : (res?.diagnostic || parseFailureDiagnostic({
                command,
                exitCode,
                stdout: res?.stdout || '',
                stderr: res?.stderr || res?.error || ''
            }))
        };
    }

    /**
     * Execute a full 3-stage Repro-First TDD + Delivery cycle.
     */
    async run({
        taskPrompt,
        verifyCommand,
        cwd = this.repoRoot,
        channelId = null,
        requireInitialFailure = false,
        visualUrl = null,
        verifyVisual = null,
        createBranch = false,
        commitChanges = false,
        onProgress = null,
        signal = null
    } = {}) {
        if (!this.codingLoop) {
            throw new Error('DevinTddRunner requires a ReactiveCodingLoop instance');
        }
        if (!verifyCommand) {
            throw new Error('DevinTddRunner requires a verifyCommand for reproduction & verification');
        }

        const checklist = [
            { id: 'reproduce', label: `Reproduce baseline via ${verifyCommand}`, status: 'pending' },
            { id: 'implement', label: 'Patch code via ReactiveCodingLoop until green', status: 'pending' },
            { id: 'deliver',   label: 'Verify diff/visuals and prepare delivery artifact', status: 'pending' }
        ];

        const cadenceRec = this.cadence
            ? this.cadence.create({
                channelId,
                originalTask: taskPrompt,
                currentPlan: checklist.map(c => c.label),
                nextAction: checklist[0].label,
                nextCheckInCondition: 'after baseline repro, patch verification, or delivery'
            })
            : null;
        if (cadenceRec) this.cadence.transition(cadenceRec.taskId, 'planning', { note: 'TDD checklist initialized' });

        // ── Stage 1: Reproduce Baseline Failure ───────────────────────────
        checklist[0].status = 'in_progress';
        const repro = await this._runShell(verifyCommand, cwd);
        const baselineDiagnostic = repro.diagnostic;
        checklist[0].status = repro.success ? 'passed_before_edit' : 'reproduced';

        if (repro.success && requireInitialFailure) {
            if (cadenceRec) {
                this.cadence.transition(cadenceRec.taskId, 'blocked', {
                    blockers: [`Baseline verifyCommand already passed before any edit: ${verifyCommand}`],
                    verificationStatus: 'already_passing'
                });
            }
            return {
                success: false,
                reason: 'repro_already_passing',
                taskId: cadenceRec?.taskId || null,
                checklist,
                repro,
                delivery: null
            };
        }

        if (cadenceRec) {
            this.cadence.transition(cadenceRec.taskId, 'working', {
                lastCompletedAction: repro.success
                    ? `Baseline command passed (${verifyCommand})`
                    : `Reproduced failure: ${baselineDiagnostic?.errorType || 'Error'} — ${baselineDiagnostic?.message || ''}`.slice(0, 200),
                nextAction: 'Apply targeted patch and re-verify',
                commandsRun: [verifyCommand]
            });
        }

        // ── Stage 2: Implement & Self-Heal via ReactiveCodingLoop ─────────
        checklist[1].status = 'in_progress';
        const reproContext = baselineDiagnostic
            ? `\n\n[BASELINE FAILURE REPRODUCED via \`${verifyCommand}\`]\n` +
              `Error: [${baselineDiagnostic.errorType}] ${baselineDiagnostic.message}\n` +
              (baselineDiagnostic.locations?.length ? `Locations: ${baselineDiagnostic.locations.join(', ')}\n` : '') +
              `Hint: ${baselineDiagnostic.suggestedAction}`
            : '';

        const rcl = await this.codingLoop.run(`${taskPrompt}${reproContext}`, {
            cwd,
            verifyCommand,
            requiresEdit: true,
            onProgress,
            signal
        });

        checklist[1].status = rcl.success ? 'done' : 'failed';
        if (!rcl.success) {
            const isResumable = /timeout|max_iterations|aborted/i.test(String(rcl.reason || ''));
            if (cadenceRec) {
                this.cadence.transition(cadenceRec.taskId, isResumable ? 'resumable' : 'failed', {
                    lastCompletedAction: `ReactiveCodingLoop ended: ${rcl.reason}`,
                    artifacts: rcl.modifiedFiles || [],
                    blockers: [rcl.error || rcl.reason || 'Coding loop failed'],
                    verificationStatus: 'failed'
                });
            }
            return {
                success: false,
                reason: rcl.reason || 'coding_failed',
                taskId: cadenceRec?.taskId || null,
                checklist,
                repro,
                codingResult: rcl,
                delivery: null
            };
        }

        // ── Stage 3: Optional Visual Check + Diff / Branch Delivery ───────
        checklist[2].status = 'in_progress';
        let visualCheck = null;
        if (visualUrl && typeof verifyVisual === 'function') {
            visualCheck = await verifyVisual(visualUrl).catch(err => ({ ok: false, error: err.message }));
            if (visualCheck && visualCheck.ok === false) {
                checklist[2].status = 'failed';
                if (cadenceRec) {
                    this.cadence.transition(cadenceRec.taskId, 'failed', {
                        blockers: [`Visual verification failed on ${visualUrl}: ${visualCheck.error || 'console errors'}`],
                        artifacts: rcl.modifiedFiles || [],
                        verificationStatus: 'visual_failed'
                    });
                }
                return {
                    success: false,
                    reason: 'visual_verification_failed',
                    taskId: cadenceRec?.taskId || null,
                    checklist,
                    repro,
                    codingResult: rcl,
                    visualCheck,
                    delivery: null
                };
            }
        }

        const dm = cwd === this.repoRoot ? this.deliveryManager : new DevinDeliveryManager({ repoRoot: cwd });
        const delivery = dm.deliverVerifiedChanges({
            files: rcl.modifiedFiles || [],
            taskTitle: taskPrompt,
            summary: rcl.finalResponse || '',
            createBranch,
            commitChanges
        });
        checklist[2].status = 'done';

        if (cadenceRec) {
            this.cadence.transition(cadenceRec.taskId, 'completed', {
                lastCompletedAction: `Verified & delivered (${rcl.modifiedFiles?.length || 0} file(s))`,
                nextAction: 'None',
                artifacts: rcl.modifiedFiles || [],
                commandsRun: [verifyCommand],
                verificationStatus: 'passed'
            });
        }

        return {
            success: true,
            reason: 'tdd_verified_complete',
            taskId: cadenceRec?.taskId || null,
            checklist,
            repro,
            codingResult: rcl,
            visualCheck,
            delivery,
            deliveryBlock: dm.formatDeliveryBlock(delivery)
        };
    }
}
