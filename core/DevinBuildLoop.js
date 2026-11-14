// ═══════════════════════════════════════════════════════════════════════════
// DevinBuildLoop.js — Autonomous Test-Driven Engineering & Verification Loop
//
// The Devin Pillar: Brain-DevBox separation of concerns.
// Executes end-to-end TDD cycles in throwaway worktree sandboxes:
//   1. Reproduce failure via reproduction test
//   2. Apply surgical candidate patch in isolated worktree
//   3. Run EvalHarness fitness gate to guarantee zero regressions
//   4. Promote verified patch to live workspace
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { CandidateSandbox } from './CandidateSandbox.js';
import { EvalGate } from './EvalHarness.js';

export class DevinBuildLoop {
    constructor(max = null, options = {}) {
        this.max = max;
        this.options = options;
        this.repoRoot = options.repoRoot || process.cwd();
        this.sandboxManager = new CandidateSandbox({ repoRoot: this.repoRoot });
        this.evalGate = new EvalGate({ repoRoot: this.repoRoot });
    }

    /**
     * Executes a full autonomous Devin TDD cycle.
     * @param {Object} spec
     * @param {string} spec.task - Problem or feature description
     * @param {string} spec.targetFile - Path to file being modified
     * @param {string} spec.patchedContent - Complete or chunk replacement content
     * @param {Object} [spec.reproductionTest] - Optional { path: string, content: string }
     * @param {Array} [spec.suites] - Custom evaluation test suites
     * @param {Function} [spec.onProgress] - (stage, details) => void
     */
    async executeTddCycle({
        task,
        targetFile,
        patchedContent,
        reproductionTest = null,
        suites = null,
        onProgress = null
    }) {
        if (!targetFile || !patchedContent) {
            throw new Error('DevinBuildLoop requires targetFile and patchedContent');
        }

        const logStage = (stage, details = {}) => {
            console.log(`[DevinBuildLoop] 🔄 [${stage}] ${task || targetFile}`);
            onProgress?.(stage, details);
        };

        logStage('stage_1_sandbox_creation');
        let sandbox = null;

        try {
            sandbox = await this.sandboxManager.create('devin_tdd');
            const sandboxTarget = path.join(sandbox.dir, targetFile);

            // Stage 2: Reproduction Test Setup
            if (reproductionTest && reproductionTest.path && reproductionTest.content) {
                logStage('stage_2_reproduction_setup', { testPath: reproductionTest.path });
                const sandboxTestPath = path.join(sandbox.dir, reproductionTest.path);
                await fs.mkdir(path.dirname(sandboxTestPath), { recursive: true });
                await fs.writeFile(sandboxTestPath, reproductionTest.content, 'utf8');
            }

            // Stage 3: Apply Surgical Candidate Patch in Isolated Sandbox
            logStage('stage_3_patching_candidate', { targetFile });
            await fs.mkdir(path.dirname(sandboxTarget), { recursive: true });
            await fs.writeFile(sandboxTarget, patchedContent, 'utf8');

            // Stage 4: Run EvalGate Fitness Check (Zero Regressions)
            logStage('stage_4_objective_verification');
            const extraFiles = {};
            extraFiles[targetFile] = patchedContent;
            if (reproductionTest?.path) {
                extraFiles[reproductionTest.path] = reproductionTest.content;
            }

            if (reproductionTest) {
                logStage('stage_2_reproduction_setup', { testPath: reproductionTest.path });
                const sandboxTestPath = path.join(sandbox.dir, reproductionTest.path);
                await fs.mkdir(path.dirname(sandboxTestPath), { recursive: true });
                await fs.writeFile(sandboxTestPath, reproductionTest.content, 'utf8');
            }

            const verdict = await this.evalGate.evaluateCandidate({
                label: 'devin_tdd_gate',
                files: extraFiles,
                suites: suites || undefined,
                options: { minDelta: 0, allowRegressions: 0 }
            });

            if (!verdict.accept) {
                logStage('stage_5_rejection', { reason: verdict.reason, regressions: verdict.regressions });
                await this.sandboxManager.destroy(sandbox.id);
                return {
                    success: false,
                    promoted: false,
                    reason: verdict.reason,
                    regressions: verdict.regressions || [],
                    delta: verdict.delta,
                    sandboxId: sandbox.id
                };
            }

            // Stage 5: Verified Promotion to Live Repository
            logStage('stage_5_promotion');
            const liveTargetPath = path.join(this.repoRoot, targetFile);
            await fs.mkdir(path.dirname(liveTargetPath), { recursive: true });
            await fs.writeFile(liveTargetPath, patchedContent, 'utf8');

            if (reproductionTest?.path) {
                const liveTestPath = path.join(this.repoRoot, reproductionTest.path);
                await fs.mkdir(path.dirname(liveTestPath), { recursive: true });
                await fs.writeFile(liveTestPath, reproductionTest.content, 'utf8');
            }

            await this.sandboxManager.destroy(sandbox.id);

            logStage('stage_6_completed_clean');
            return {
                success: true,
                promoted: true,
                targetFile,
                reproductionTest: reproductionTest?.path || null,
                regressions: [],
                delta: verdict.delta,
                improvements: verdict.improvements || []
            };
        } catch (err) {
            if (sandbox) {
                try { await this.sandboxManager.destroy(sandbox.id); } catch {}
            }
            console.error('[DevinBuildLoop] ❌ Fatal TDD failure:', err.message);
            throw err;
        }
    }
}

export { DevinBuildLoop as OdysseyCodingEngine };
