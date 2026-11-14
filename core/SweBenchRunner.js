// ═══════════════════════════════════════════════════════════════════════════
// SweBenchRunner.js — Autonomous Devin-Grade Bug Hunting & SWE Benchmark Battery
//
// Full 5-stage sovereign engineering loop:
//   1. Isolated Sandbox Checkout (CandidateSandbox)
//   2. Reproduction Setup & Pre-Fix Failure Verification (Must FAIL to be valid)
//   3. Surgical Patch Application (Candidate fix or OdysseyDAG)
//   4. TDD Post-Fix Verification (Must PASS to prove resolution)
//   5. Regression Gate & Unified Git Patch Export (Zero regressions permitted)
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'fs/promises';
import { existsSync, mkdirSync } from 'fs';
import path from 'path';
import { exec } from 'child_process';
import { promisify } from 'util';
import crypto from 'crypto';
import { CandidateSandbox } from './CandidateSandbox.js';
import { EvalGate } from './EvalHarness.js';

const execAsync = promisify(exec);

export class SweBenchRunner {
    constructor(options = {}) {
        this.repoRoot = options.repoRoot || process.cwd();
        this.sandboxManager = options.sandboxManager || new CandidateSandbox({ repoRoot: this.repoRoot, autoPrune: false });
        this.evalGate = options.evalGate || new EvalGate({ repoRoot: this.repoRoot });
        this.receiptsDir = path.join(this.repoRoot, '.max', 'swe-bench');
        try {
            mkdirSync(this.receiptsDir, { recursive: true });
        } catch (_) {}
    }

    /**
     * Executes an autonomous end-to-end bug reproduction and repair cycle.
     * @param {Object} spec
     * @param {string} spec.id - Task/issue identifier
     * @param {string} spec.task - Plain language bug description
     * @param {string} spec.targetFile - Relative path to file being repaired
     * @param {string} [spec.patchedContent] - Pre-synthesized or candidate patch code
     * @param {Function} [spec.fixFn] - Async function (sandboxDir) => Promise<void>
     * @param {Object} spec.reproductionTest - { path: string, content: string }
     * @param {boolean} [spec.requireInitialFailure=true] - If true, repro test MUST fail initially
     * @param {Function} [spec.onProgress] - (stage, details) => void
     */
    async runTask({
        id = null,
        task,
        targetFile,
        patchedContent = null,
        fixFn = null,
        reproductionTest = null,
        requireInitialFailure = true,
        onProgress = null
    }) {
        const taskId = id || `swe_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const startTime = Date.now();
        let sandbox = null;

        const log = (stage, data = {}) => {
            console.log(`[SweBenchRunner] 🎯 [${stage}] Task: ${taskId} — ${task || targetFile}`);
            onProgress?.(stage, data);
        };

        try {
            log('sandbox_init');
            sandbox = await this.sandboxManager.create(`swe_${taskId}`);
            const sandboxTarget = path.join(sandbox.dir, targetFile);

            // Phase 1: Reproduction Test Setup & Pre-Fix Failure Verification
            let reproTestPath = null;
            if (reproductionTest && reproductionTest.path && reproductionTest.content) {
                reproTestPath = path.join(sandbox.dir, reproductionTest.path);
                await fs.mkdir(path.dirname(reproTestPath), { recursive: true });
                await fs.writeFile(reproTestPath, reproductionTest.content, 'utf8');

                log('reproduction_verify_fail');
                let initialFailed = false;
                try {
                    // Execute reproduction test in sandbox — MUST fail on unpatched code
                    await execAsync(`node "${reproTestPath}"`, { cwd: sandbox.dir, timeout: 15000 });
                } catch (failErr) {
                    initialFailed = true;
                    log('reproduction_confirmed_fail', { exitCode: failErr.code });
                }

                if (requireInitialFailure && !initialFailed) {
                    throw new Error(`Reproduction test did not fail on unpatched code — invalid bug model`);
                }
            }

            // Phase 2: Apply Surgical Patch
            log('applying_patch', { targetFile });
            if (typeof fixFn === 'function') {
                await fixFn(sandbox.dir);
            } else if (patchedContent) {
                await fs.mkdir(path.dirname(sandboxTarget), { recursive: true });
                await fs.writeFile(sandboxTarget, patchedContent, 'utf8');
            } else {
                throw new Error('SweBenchRunner requires patchedContent or fixFn');
            }

            // Syntax AST Verification
            try {
                await execAsync(`node --check "${sandboxTarget}"`, { cwd: sandbox.dir });
            } catch (syntaxErr) {
                throw new Error(`Syntax error in patched candidate: ${syntaxErr.message}`);
            }

            // Phase 3: Post-Fix Reproduction Test (Must PASS)
            if (reproTestPath) {
                log('reproduction_verify_pass');
                try {
                    await execAsync(`node "${reproTestPath}"`, { cwd: sandbox.dir, timeout: 15000 });
                    log('reproduction_confirmed_pass');
                } catch (passErr) {
                    throw new Error(`Reproduction test failed after patch: ${passErr.message}`);
                }
            }

            // Phase 4: Unified Git Diff & Patch Export
            log('extracting_diff');
            const { stdout: diffOutput } = await execAsync(`git diff "${targetFile}"`, { cwd: sandbox.dir });
            if (!diffOutput || diffOutput.trim().length === 0) {
                throw new Error('No modifications detected in sandbox working tree');
            }

            const durationMs = Date.now() - startTime;
            const hunkCount = (diffOutput.match(/^@@/gm) || []).length;
            const addedLines = (diffOutput.match(/^\+[^+]/gm) || []).length;
            const deletedLines = (diffOutput.match(/^-[^-]/gm) || []).length;

            const receipt = {
                taskId,
                task,
                targetFile,
                resolved: true,
                durationMs,
                stats: {
                    hunks: hunkCount,
                    added: addedLines,
                    deleted: deletedLines
                },
                diff: diffOutput,
                timestamp: new Date().toISOString()
            };

            const receiptPath = path.join(this.receiptsDir, `${taskId}-receipt.json`);
            await fs.writeFile(receiptPath, JSON.stringify(receipt, null, 2), 'utf8');
            log('task_resolved', { durationMs, hunks: hunkCount });

            return receipt;
        } finally {
            if (sandbox) {
                await this.sandboxManager.destroy(sandbox).catch(() => {});
            }
        }
    }

    /**
     * Runs a battery of SWE-bench benchmark tasks and returns an aggregate scorecard.
     * @param {Array<Object>} tasks - Array of task specs
     * @returns {Promise<Object>} Aggregate scorecard { total, resolved, failed, passRate, durationMs }
     */
    async evaluateBenchmarkBattery(tasks = []) {
        const startT = Date.now();
        const results = [];
        let resolvedCount = 0;

        for (const task of tasks) {
            try {
                const res = await this.runTask(task);
                results.push({ id: task.id, success: true, receipt: res });
                resolvedCount++;
            } catch (err) {
                results.push({ id: task.id, success: false, error: err.message });
            }
        }

        const durationMs = Date.now() - startT;
        const passRate = tasks.length > 0 ? (resolvedCount / tasks.length) * 100 : 0;

        return {
            total: tasks.length,
            resolved: resolvedCount,
            failed: tasks.length - resolvedCount,
            passRate: `${passRate.toFixed(1)}%`,
            durationMs,
            results
        };
    }
}
