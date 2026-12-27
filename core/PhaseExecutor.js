// ═══════════════════════════════════════════════════════════════════════════
// PhaseExecutor.js — Automatic 3-tier execution strategy gate & phase-by-phase
// builder for MAX (fresh 4096 context per phase + fail-closed syntax/test gate).
//
// Modes chosen deterministically in <1ms (0 LLM calls):
//   - 'direct'      -> 1 file, straightforward fix/patch (zero planning tax)
//   - 'single_plan' -> 1 file feature/refactor (or 2 files on >=8192 ctx)
//   - 'phased'      -> 2+ files on <=4096 ctx (or 3+ files / greenfield builds)
//
// Each phase runs its own clean ReactiveCodingLoop with automatic `node --check`
// and targeted Jest verification. If Phase N fails, Phase N+1 NEVER runs; state
// is saved durably to ExecutionCadenceStore so "resume" restarts at Phase N.
// ═══════════════════════════════════════════════════════════════════════════

import path from 'node:path';

const FILE_PATH_RE = /\b(?:core|tools|server|memory|scripts|src|test|tests)\/[a-zA-Z0-9_./-]+\.[a-zA-Z0-9]{1,6}\b/g;
const TEST_FILE_RE = /(?:^|\/)(?:test|tests)\/|\.(?:test|spec)\.[mc]?[jt]sx?$/i;
const MULTI_BUILD_RE = /\b(?:build\s+(?:a|an|the)\s+(?:full|complete|new)|create\s+(?:a|an)\s+(?:full|complete|multi-?file)|refactor\s+across|in\s+phases|phase\s+1|--phased|and\s+wire\s+it|and\s+add\s+(?:a\s+)?(?:unit\s+|jest\s+)?tests?)\b/i;
const SINGLE_PLAN_RE = /\b(?:implement|refactor|redesign|add\s+(?:a\s+|an\s+)?(?:helper|function|method|feature|class|endpoint|option))\b/i;

/**
 * Deterministic <1ms execution strategy classifier (0 LLM tokens).
 */
export function classifyExecutionStrategy(taskPrompt, { numCtx = Number(process.env.MAX_OLLAMA_NUM_CTX || 4096) } = {}) {
    const text = String(taskPrompt || '');
    const mentionedFiles = [...new Set((text.match(FILE_PATH_RE) || []).map(f => f.replace(/\\/g, '/')))];
    const testFiles = mentionedFiles.filter(f => TEST_FILE_RE.test(f));
    const sourceFiles = mentionedFiles.filter(f => !TEST_FILE_RE.test(f));
    const compactGpu = Number(numCtx) <= 4096;
    const phasedFileThreshold = compactGpu ? 2 : 3;

    if (mentionedFiles.length >= phasedFileThreshold) {
        return {
            strategy: 'phased',
            reason: `multi_file_${mentionedFiles.length}_on_${numCtx}_ctx`,
            mentionedFiles,
            sourceFiles,
            testFiles
        };
    }

    if (MULTI_BUILD_RE.test(text)) {
        return {
            strategy: 'phased',
            reason: 'multi_stage_build_intent',
            mentionedFiles,
            sourceFiles,
            testFiles
        };
    }

    if (SINGLE_PLAN_RE.test(text)) {
        return {
            strategy: 'single_plan',
            reason: 'single_file_feature_or_refactor',
            mentionedFiles,
            sourceFiles,
            testFiles
        };
    }

    return {
        strategy: 'direct',
        reason: 'direct_surgical_fix',
        mentionedFiles,
        sourceFiles,
        testFiles
    };
}

/**
 * Deterministically split a multi-file or multi-stage task into 1-file phases:
 *   - Source files first (with automatic `node --check`)
 *   - Test files second (with targeted Jest `verifyCommand`)
 */
export function buildDeterministicPhases(taskPrompt, strategyInfo = null) {
    const info = strategyInfo || classifyExecutionStrategy(taskPrompt);
    const phases = [];

    if (info.sourceFiles.length > 0 || info.testFiles.length > 0) {
        for (const srcFile of info.sourceFiles) {
            phases.push({
                id: `phase_${phases.length + 1}`,
                title: `Update ${srcFile}`,
                targetFile: srcFile,
                kind: 'source',
                verifyCommand: null, // ReactiveCodingLoop auto-runs `node --check` on every modified JS file
                prompt: `PHASE FOCUS — ONLY modify ${srcFile} in this phase (do NOT edit test files yet).\n\nFull goal context: ${taskPrompt}\n\nImplement the required change in ${srcFile} cleanly and ensure syntax passes.`
            });
        }
        for (const testFile of info.testFiles) {
            const isJestTest = /(?:^|\/)test\/unit\/.+\.(?:test|spec)\.[mc]?js$/i.test(testFile);
            const verifyCmd = isJestTest
                ? `node --experimental-vm-modules node_modules/jest/bin/jest.js "${testFile}" --runInBand --forceExit`
                : `node --test "${testFile}"`;
            phases.push({
                id: `phase_${phases.length + 1}`,
                title: `Add & verify tests in ${testFile}`,
                targetFile: testFile,
                kind: 'test',
                verifyCommand: verifyCmd,
                prompt: `PHASE FOCUS — ONLY update/create ${testFile} and verify tests pass.\n\nFull goal context: ${taskPrompt}\n\nAdd the required unit test(s) in ${testFile} and verify with \`${verifyCmd}\`.`
            });
        }
        return phases;
    }

    // Greenfield / unnamed-file fallback: split cleanly into implementation + verification phases
    return [
        {
            id: 'phase_1',
            title: 'Implement core module',
            targetFile: null,
            kind: 'source',
            verifyCommand: null,
            prompt: `PHASE 1 (Core Implementation): ${taskPrompt}\n\nCreate or update the core implementation file(s) cleanly and pass syntax checks.`
        },
        {
            id: 'phase_2',
            title: 'Add unit tests & verify',
            targetFile: null,
            kind: 'test',
            verifyCommand: null,
            prompt: `PHASE 2 (Verification & Tests): ${taskPrompt}\n\nAdd targeted unit test coverage for the Phase 1 changes and run the tests to prove they pass.`
        }
    ];
}

export class PhaseExecutor {
    constructor({
        codingLoop = null,
        cadence = null,
        numCtx = Number(process.env.MAX_OLLAMA_NUM_CTX || 4096)
    } = {}) {
        this.codingLoop = codingLoop;
        this.cadence = cadence;
        this.numCtx = numCtx;
    }

    /**
     * Execute a task phase-by-phase with fresh context per phase and strict
     * fail-closed syntax/test gates between phases.
     */
    async run(taskPrompt, {
        cwd = process.cwd(),
        channelId = null,
        cadenceTaskId = null,
        startPhaseIndex = 0,
        priorSummaries = [],
        onProgress = null,
        onPhaseComplete = null,
        signal = null
    } = {}) {
        if (!this.codingLoop) {
            throw new Error('PhaseExecutor requires a ReactiveCodingLoop instance');
        }

        const strategyInfo = classifyExecutionStrategy(taskPrompt, { numCtx: this.numCtx });
        const phases = buildDeterministicPhases(taskPrompt, strategyInfo);
        const allModifiedFiles = new Set();
        const allReceipts = [];
        const phaseResults = [];
        const completedSummaries = [...priorSummaries];

        for (let i = Math.max(0, startPhaseIndex); i < phases.length; i++) {
            const phase = phases[i];
            const phaseLabel = `Phase ${i + 1}/${phases.length}: ${phase.title}`;

            if (typeof onProgress === 'function') {
                try {
                    onProgress({
                        iteration: i + 1,
                        maxIterations: phases.length,
                        tool: 'phase',
                        action: 'start',
                        target: phase.targetFile || phase.title,
                        modifiedFiles: [...allModifiedFiles],
                        summary: `${phaseLabel} (fresh ${this.numCtx}-token context)`
                    });
                } catch {}
            }

            const priorNote = completedSummaries.length > 0
                ? `\n\n[Completed earlier phases (already verified on disk):]\n${completedSummaries.map(s => `- ${s}`).join('\n')}`
                : '';

            // Fresh ReactiveCodingLoop call = brand-new 4096 context per phase!
            const rcl = await this.codingLoop.run(`${phase.prompt}${priorNote}`, {
                cwd,
                verifyCommand: phase.verifyCommand || null,
                requiresEdit: true,
                onProgress: (p) => {
                    if (typeof onProgress === 'function' && p?.summary) {
                        onProgress({
                            ...p,
                            summary: `[${phaseLabel}] ${p.summary}`
                        });
                    }
                },
                signal
            });

            for (const f of (rcl.modifiedFiles || [])) allModifiedFiles.add(f);
            allReceipts.push(...(rcl.receipts || []));

            const phaseEntry = {
                phaseId: phase.id,
                phaseIndex: i,
                title: phase.title,
                targetFile: phase.targetFile,
                success: rcl.success === true,
                reason: rcl.reason,
                modifiedFiles: rcl.modifiedFiles || [],
                iterations: rcl.iterations
            };
            phaseResults.push(phaseEntry);

            // Fail-closed gate: NEVER advance to Phase N+1 if Phase N failed syntax/tests!
            if (!rcl.success) {
                if (this.cadence && cadenceTaskId) {
                    try {
                        this.cadence.transition(cadenceTaskId, 'resumable', {
                            lastCompletedAction: completedSummaries.slice(-1)[0] || `Stopped at ${phaseLabel}`,
                            nextAction: `Resume ${phaseLabel}: ${phase.title}`,
                            artifacts: [...allModifiedFiles],
                            blockers: [`${phaseLabel} failed: ${rcl.error || rcl.reason}`],
                            verificationStatus: 'failed'
                        });
                    } catch {}
                }
                return {
                    success: false,
                    reason: `phase_${i + 1}_failed:${rcl.reason || 'unknown'}`,
                    strategy: strategyInfo.strategy,
                    failedPhaseIndex: i,
                    totalPhases: phases.length,
                    phaseResults,
                    modifiedFiles: [...allModifiedFiles],
                    receipts: allReceipts,
                    finalResponse: `Stopped at ${phaseLabel} (${rcl.reason || 'failed'}). Prior verified phases remain intact.`
                };
            }

            const doneSummary = `${phaseLabel} — modified ${(rcl.modifiedFiles || []).join(', ') || 'none'} (verified)`;
            completedSummaries.push(doneSummary);

            if (this.cadence && cadenceTaskId) {
                try {
                    const nextPhase = phases[i + 1];
                    this.cadence.transition(cadenceTaskId, 'progress_update', {
                        lastCompletedAction: doneSummary,
                        nextAction: nextPhase ? `Phase ${i + 2}/${phases.length}: ${nextPhase.title}` : 'Finalize report',
                        artifacts: [...allModifiedFiles],
                        verificationStatus: nextPhase ? 'in_progress' : 'passed'
                    });
                } catch {}
            }

            if (typeof onPhaseComplete === 'function') {
                try { await onPhaseComplete(phaseEntry, { index: i, total: phases.length }); } catch {}
            }
        }

        return {
            success: true,
            reason: 'all_phases_verified_complete',
            strategy: strategyInfo.strategy,
            totalPhases: phases.length,
            phaseResults,
            modifiedFiles: [...allModifiedFiles],
            receipts: allReceipts,
            finalResponse: `Completed all ${phases.length} phase(s) cleanly:\n${completedSummaries.map(s => `• ${s}`).join('\n')}`
        };
    }
}
