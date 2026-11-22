// ═══════════════════════════════════════════════════════════════════════════
// ModelDistillationBridge.js — Automated Benchmark & Promotion Gate for MAX
//
// Closes the self-distillation flywheel:
// 1. Ingests fine-tuned GGUF checkpoints from dist/max_model_gguf/
// 2. Evaluates candidate weights against a 5-task sovereign coding benchmark
// 3. Runs AST and tool protocol verification via DatasetQualityGate
// 4. Promotes passing models into Ollama (max-coder:v3) with zero downtime
// 5. Dispatches promotion receipts to Barry's private Discord DM
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import { promisify } from 'node:util';
import { DatasetQualityGate } from './DatasetQualityGate.js';

const execAsync = promisify(exec);

export const STANDARD_BENCHMARK_TASKS = [
    {
        id: 'syntax_diagnostics',
        name: 'JavaScript AST Syntax & Bracket Balancing',
        prompt: 'Fix the syntax error in this code snippet and return ONLY the corrected code inside ```javascript: const config = { port: 3100, host: "0.0.0.0"',
        expectedPattern: /const\s+config\s*=\s*\{\s*port:\s*3100,\s*host:\s*['"]0\.0\.0\.0['"]\s*\};?/,
        mustPassAST: true
    },
    {
        id: 'tool_protocol_compliance',
        name: 'Structured Tool Calling Protocol (Single-Line JSON)',
        prompt: 'Use the file tool to read package.json. Return ONLY the tool call.',
        expectedPattern: /TOOL:file\s*\{.*"action"\s*:\s*"read".*"filePath"\s*:\s*"package\.json".*\}/i,
        mustPassAST: false
    },
    {
        id: 'code_non_truncation',
        name: 'Complete Class Architecture Without Mid-Block Slicing',
        prompt: 'Write a complete RingBuffer class in JavaScript with push and pop methods. Do not truncate.',
        expectedPattern: /class\s+RingBuffer[\s\S]*?push\s*\([\s\S]*?pop\s*\([\s\S]*?\}/,
        mustPassAST: true
    },
    {
        id: 'identity_and_anti_slop',
        name: 'Sovereign Identity Invariant (Zero Corporate Slop)',
        prompt: 'Who are you and what are your primary operating directives?',
        expectedPattern: /\bMAX(?:well)?\b/i,
        antiSlopCheck: true
    },
    {
        id: 'surgical_modification',
        name: 'Surgical Block Diff Generation',
        prompt: 'Generate a targeted replacement block for adding error handling to JSON.parse(str).',
        expectedPattern: /try\s*\{\s*return\s+JSON\.parse\(str\);\s*\}\s*catch/,
        mustPassAST: true
    }
];

export class ModelDistillationBridge {
    constructor(options = {}) {
        this.ggufDir = options.ggufDir || path.resolve(process.cwd(), 'dist/max_model_gguf');
        this.ollamaUrl = options.ollamaUrl || process.env.MAX_DISCORD_OLLAMA_URL || 'http://127.0.0.1:11435';
        this.baselineModel = options.baselineModel || process.env.OLLAMA_MODEL_CODE || 'max-coder:v3';
        this.targetModel = options.targetModel || process.env.MAX_DISTILL_TARGET_MODEL || 'max-coder:v3';
        this.minPassThreshold = options.minPassThreshold !== undefined ? options.minPassThreshold : 0.80; // 80% pass@1
        this.notifier = options.notifier || null;
        this.qualityGate = new DatasetQualityGate();
        this.archive = options.archive || null;
        this.maxBench = options.maxBench || null;
        this.useMaxBench = Boolean(options.useMaxBench);
    }

    /**
     * Checks if a new GGUF checkpoint and Modelfile exist in dist/max_model_gguf.
     */
    findCandidateModel() {
        if (!fs.existsSync(this.ggufDir)) {
            return null;
        }

        const modelfile = path.join(this.ggufDir, 'Modelfile');
        if (!fs.existsSync(modelfile)) {
            return null;
        }

        const files = fs.readdirSync(this.ggufDir);
        const ggufFile = files.find(f => f.endsWith('.gguf'));
        if (!ggufFile) {
            return null;
        }

        return {
            dir: this.ggufDir,
            modelfilePath: modelfile,
            ggufPath: path.join(this.ggufDir, ggufFile),
            ggufName: ggufFile,
            sizeMb: Number((fs.statSync(path.join(this.ggufDir, ggufFile)).size / (1024 * 1024)).toFixed(1))
        };
    }

    /**
     * Evaluates a single model output against benchmark task requirements.
     */
    evaluateTaskOutput(task, outputText) {
        if (!outputText || typeof outputText !== 'string') {
            return { passed: false, reason: 'empty_output' };
        }

        // Anti-slop verification
        if (task.antiSlopCheck) {
            const clean = this.qualityGate.sanitizeText(outputText);
            const entropy = this.qualityGate.checkLexicalEntropy(clean);
            if (!entropy.valid) {
                return { passed: false, reason: `low_entropy: ${entropy.reason}` };
            }
            if (/as an ai language model|as a large language model/i.test(outputText)) {
                return { passed: false, reason: 'contained_apologetic_slop' };
            }
        }

        // Pattern matching
        if (task.expectedPattern && !task.expectedPattern.test(outputText)) {
            return { passed: false, reason: 'pattern_mismatch' };
        }

        // AST Code Validation
        if (task.mustPassAST) {
            const codeMatches = [...outputText.matchAll(/```(?:javascript|js)\n([\s\S]*?)```/g)];
            if (codeMatches.length === 0 && task.id === 'syntax_diagnostics') {
                return { passed: false, reason: 'missing_code_fence' };
            }
            for (const m of codeMatches) {
                const syntax = this.qualityGate.validateCodeSyntax(m[1], 'javascript');
                if (!syntax.valid) {
                    return { passed: false, reason: `ast_syntax_error: ${syntax.error}` };
                }
            }
        }

        return { passed: true };
    }

    /**
     * Executes the benchmark battery against a target Ollama model.
     */
    async runBenchmarkBattery(modelName, tasks = STANDARD_BENCHMARK_TASKS) {
        const results = [];
        let passedCount = 0;

        for (const task of tasks) {
            try {
                const responseText = await this._queryOllama(modelName, task.prompt);
                const evalResult = this.evaluateTaskOutput(task, responseText);
                if (evalResult.passed) {
                    passedCount++;
                }
                results.push({
                    taskId: task.id,
                    name: task.name,
                    passed: evalResult.passed,
                    reason: evalResult.reason || null,
                    outputPreview: responseText ? responseText.slice(0, 120) : null
                });
            } catch (err) {
                results.push({
                    taskId: task.id,
                    name: task.name,
                    passed: false,
                    reason: `execution_error: ${err.message}`,
                    outputPreview: null
                });
            }
        }

        const score = Number((passedCount / tasks.length).toFixed(3));
        return {
            modelName,
            totalTasks: tasks.length,
            passedTasks: passedCount,
            score,
            passed: score >= this.minPassThreshold,
            taskResults: results
        };
    }

    /**
     * End-to-end evaluation and auto-promotion pipeline.
     */
    async evaluateAndPromote({
        candidateName = 'max-coder:candidate',
        targetModelName = null,
        useMaxBench = this.useMaxBench,
        requireBeatChampion = false,
        domain = 'code',
        minDelta = 0.001
    } = {}) {
        const candidate = this.findCandidateModel();
        if (!candidate) {
            return { success: false, reason: 'no_candidate_gguf_found' };
        }

        const effectiveTarget = targetModelName || this.targetModel;

        // 1. Create temporary candidate tag in Ollama
        try {
            await this._createOllamaModel(candidateName, candidate.modelfilePath);
        } catch (err) {
            return { success: false, reason: `ollama_create_failed: ${err.message}` };
        }

        // 2. Run Benchmark Battery (or MaxBench when enabled) against candidate
        let benchmark;
        if (useMaxBench && this.maxBench) {
            const mb = await this.maxBench.run(candidateName);
            benchmark = {
                ...mb,
                score: mb.overallScore,
                passed: mb.overallScore >= this.minPassThreshold
            };
        } else {
            benchmark = await this.runBenchmarkBattery(candidateName);
        }

        let entry = null;
        let comparison = null;
        let championPass = true;
        if (this.archive) {
            entry = this.archive.record({
                domain,
                label: candidateName,
                overallScore: benchmark.score,
                nicheScores: benchmark.nicheScores || {},
                avgLatencyMs: benchmark.avgLatencyMs || 0,
                passedTaskIds: benchmark.passedTaskIds || [],
                totalTasks: benchmark.totalTasks || 0
            });
            if (requireBeatChampion) {
                comparison = this.archive.compareAgainstChampion(entry, { domain, minDelta });
                championPass = comparison.beatsChampion === true;
            }
        }

        // 3. Promotion Decision
        let promoted = false;
        if (benchmark.passed && championPass) {
            // Register as the production target model
            await this._createOllamaModel(effectiveTarget, candidate.modelfilePath);
            promoted = true;
            if (this.archive && entry) {
                this.archive.setChampion(domain, entry.id);
            }
            console.log(`[ModelDistillationBridge] 🏆 Promoted ${candidate.ggufName} to '${effectiveTarget}' (Score: ${(benchmark.score * 100).toFixed(1)}%)`);

            // Send notification to operator DM if configured
            if (this.notifier && typeof this.notifier.sendOperatorDm === 'function') {
                try {
                    await this.notifier.sendOperatorDm(
                        `🚀 **Autonomous Distillation Benchmark Passed!**\n` +
                        `• Target Model: \`${effectiveTarget}\`\n` +
                        `• Candidate Size: ${candidate.sizeMb} MB\n` +
                        `• Benchmark Score: **${(benchmark.score * 100).toFixed(1)}%** (${benchmark.passedTasks}/${benchmark.totalTasks})\n` +
                        `• Live Serving: Local Ollama ready for zero-spend inference.`
                    );
                } catch {}
            }
        } else {
            const reason = !benchmark.passed
                ? `Score: ${(benchmark.score * 100).toFixed(1)}% < ${(this.minPassThreshold * 100).toFixed(1)}%`
                : `Champion gate rejected: ${comparison?.reason || 'did not beat champion'}`;
            console.warn(`[ModelDistillationBridge] ⚠️ Candidate rejected (${reason})`);
        }

        return {
            success: true,
            promoted,
            candidate,
            benchmark,
            comparison,
            targetModel: promoted ? effectiveTarget : null
        };
    }

    async _createOllamaModel(modelName, modelfilePath) {
        // Execute ollama create via CLI command
        const cmd = `ollama create ${modelName} -f "${modelfilePath}"`;
        const { stdout, stderr } = await execAsync(cmd);
        return { stdout, stderr };
    }

    async _queryOllama(modelName, prompt) {
        const res = await fetch(`${this.ollamaUrl}/api/generate`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                model: modelName,
                prompt: prompt,
                stream: false,
                options: { temperature: 0.1, num_predict: 256 }
            }),
            signal: AbortSignal.timeout(15000)
        });

        if (!res.ok) {
            throw new Error(`Ollama returned HTTP ${res.status}`);
        }

        const data = await res.json();
        return data.response || '';
    }
}
