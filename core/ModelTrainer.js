// ═══════════════════════════════════════════════════════════════════════════
// ModelTrainer.js — Autonomous Local Model Distillation & Fine-Tuning Loop
//
// Closes the recursive self-improvement loop for model weights:
//   1. Curates empirical execution trajectories (verified tool calls & DPO pairs)
//   2. Inspects local hardware & training runtime (CUDA, PyTorch, Unsloth, Ollama)
//   3. Triggers fine-tuning via `scripts/finetune_unsloth.py`
//   4. Generates Ollama Modelfiles & registers quantized GGUF weights via `ollama create`
//   5. Benchmarks candidate model against sanity & regression suites
//   6. Safely promotes candidate model in `ModelRouter`
// ═══════════════════════════════════════════════════════════════════════════

import { execFile, spawn } from 'child_process';
import { promisify } from 'util';
import fs from 'fs';
import path from 'path';
import { compileAndSaveTrajectories } from '../tools/compile_trajectory_dataset.mjs';
import { ModelDistillationBridge } from './ModelDistillationBridge.js';
import { EvolutionArchive } from './EvolutionArchive.js';
import { MaxBench } from './MaxBench.js';

const execFileAsync = promisify(execFile);

export class ModelTrainer {
    constructor(max = null, options = {}) {
        this.max = max;
        this.options = options;
        this.baseDir = options.baseDir || process.cwd();
        this.datasetDir = options.datasetDir || path.join(this.baseDir, '.max', 'dataset');
        this.outputDir = options.outputDir || path.join(this.baseDir, 'dist', 'max_model_gguf');
        this.trainingScript = options.trainingScript || path.join(this.baseDir, 'scripts', 'finetune_unsloth.py');
        this.archive = options.archive || new EvolutionArchive({
            archivePath: path.join(this.baseDir, '.max', 'eval', 'evolution_archive.json'),
            autoPersist: options.autoPersistArchive ?? true
        });
        this.maxBench = options.maxBench || new MaxBench({
            ollamaUrl: max?.brain?.ollamaUrl || process.env.MAX_DISCORD_OLLAMA_URL || 'http://127.0.0.1:11435'
        });
        this.distillationBridge = options.distillationBridge || new ModelDistillationBridge({
            baseDir: this.baseDir,
            archive: this.archive,
            maxBench: this.maxBench
        });
        this._activeTraining = null;
        this._watcherInterval = null;
    }

    /** Compile verified trajectories into training files. */
    async prepareDataset() {
        console.log('[ModelTrainer] 📦 Preparing verified execution trajectory dataset...');
        return compileAndSaveTrajectories(
            path.join(this.baseDir, '.max', 'execution-jobs.db'),
            this.datasetDir
        );
    }

    /** Inspect system environment for Python, CUDA, Unsloth, and Ollama availability. */
    async checkEnvironment() {
        const env = {
            pythonAvailable: false,
            pythonVersion: null,
            cudaAvailable: false,
            ollamaAvailable: false,
            ollamaVersion: null,
            unslothAvailable: false,
        };

        // 1. Python check
        try {
            const { stdout } = await execFileAsync('python', ['--version'], { windowsHide: true, timeout: 2500 });
            env.pythonAvailable = true;
            env.pythonVersion = stdout.trim();
        } catch {
            try {
                const { stdout } = await execFileAsync('python3', ['--version'], { windowsHide: true, timeout: 2500 });
                env.pythonAvailable = true;
                env.pythonVersion = stdout.trim();
            } catch {}
        }

        // 2. PyTorch & CUDA & Unsloth check
        if (env.pythonAvailable) {
            try {
                const checkScript = 'import torch; print(f"CUDA:{torch.cuda.is_available()}"); import unsloth; print("UNSLOTH:1")';
                const { stdout } = await execFileAsync('python', ['-c', checkScript], { windowsHide: true, timeout: 3000 });
                if (stdout.includes('CUDA:True')) env.cudaAvailable = true;
                if (stdout.includes('UNSLOTH:1')) env.unslothAvailable = true;
            } catch {
                // Unsloth or CUDA might not be installed in the default environment
            }
        }

        // 3. Ollama CLI check
        try {
            const { stdout } = await execFileAsync('ollama', ['--version'], { windowsHide: true, timeout: 2000 });
            env.ollamaAvailable = true;
            env.ollamaVersion = stdout.trim();
        } catch {}

        return env;
    }

    /** Generate Ollama Modelfile pointing to quantized GGUF weights. */
    generateModelfile({
        ggufPath = './unsloth.Q4_K_M.gguf',
        systemPrompt = 'You are MAX, a sovereign AI engineering assistant. Keep your responses concise, conversational, and direct. Output spoken words only.',
        temperature = 0.2,
        topP = 0.9,
        stopTokens = ['<|im_start|>', '<|im_end|>']
    } = {}) {
        let content = `FROM ${ggufPath}\n\n`;
        for (const stop of stopTokens) {
            content += `PARAMETER stop "${stop}"\n`;
        }
        content += `PARAMETER temperature ${temperature}\n`;
        content += `PARAMETER top_p ${topP}\n\n`;
        content += `SYSTEM """${systemPrompt}"""\n`;
        return content;
    }

    /** Register GGUF model in Ollama. */
    async registerWithOllama(modelName, modelfilePath) {
        if (!modelName || !fs.existsSync(modelfilePath)) {
            throw new Error(`Invalid modelName or missing Modelfile at: ${modelfilePath}`);
        }

        console.log(`[ModelTrainer] 🦙 Registering model "${modelName}" in Ollama via ${modelfilePath}...`);
        const { stdout, stderr } = await execFileAsync('ollama', ['create', modelName, '-f', modelfilePath], { windowsHide: true });
        return { success: true, stdout: stdout.trim(), stderr: stderr.trim() };
    }

    /**
     * Benchmark a candidate Ollama model against basic sanity invariants:
     * - Reachable via Ollama API
     * - No raw internal monologue leaks
     * - Basic functional code reasoning
     */
    async benchmarkCandidate(modelName, { host = null, timeoutMs = 20000 } = {}) {
        const resolvedHost = host || this.max?.brain?.ollamaUrl || process.env.MAX_DISCORD_OLLAMA_URL || 'http://127.0.0.1:11435';
        console.log(`[ModelTrainer] 🧪 Benchmarking candidate model "${modelName}" at ${resolvedHost}...`);
        const fetch = (await import('node-fetch')).default;

        const testPrompt = 'Write a 1-line JavaScript arrow function named double that multiplies its argument by 2.';
        const body = {
            model: modelName,
            prompt: testPrompt,
            stream: false,
            options: { temperature: 0.1, num_predict: 64 }
        };

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), timeoutMs);

        try {
            const res = await fetch(`${resolvedHost}/api/generate`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
                signal: controller.signal
            });

            if (!res.ok) {
                return { passed: false, reason: `Ollama returned status ${res.status}` };
            }

            const data = await res.json();
            const text = (data.response || '').trim();

            // Leak checks
            const hasLeakedTags = /<\/?(thinking|thought|reasoning)>/i.test(text);
            const definesDouble = /const\s+double\s*=\s*\(?[a-zA-Z0-9_]*\)?\s*=>/i.test(text) || /double\s*=\s*x\s*=>\s*x\s*\*\s*2/i.test(text);

            if (hasLeakedTags) {
                return { passed: false, reason: 'Leaked internal monologue tags', output: text };
            }

            if (!definesDouble && !text.includes('* 2')) {
                return { passed: false, reason: 'Failed simple code generation test', output: text };
            }

            return {
                passed: true,
                evalDurationNs: data.eval_duration,
                tokensGenerated: data.eval_count,
                output: text
            };
        } catch (err) {
            return { passed: false, reason: err.message };
        } finally {
            clearTimeout(timeout);
        }
    }

    /** Promote candidate model in ModelRouter and runtime settings. */
    promoteModel(modelName, { tier = 'fast' } = {}) {
        if (!this.max) {
            return { promoted: false, reason: 'MAX instance not attached' };
        }

        console.log(`[ModelTrainer] 🚀 Promoting "${modelName}" to tier "${tier}"!`);
        if (this.max.config) {
            if (tier === 'fast') this.max.config.localModel = modelName;
            if (tier === 'code') this.max.config.codeModel = modelName;
        }

        if (this.max.brain) {
            if (tier === 'fast' && this.max.brain._fast) {
                this.max.brain._fast.ollamaModel = modelName;
                this.max.brain._fast.model = modelName;
            }
            if (tier === 'code' && this.max.brain._smart) {
                this.max.brain._smart.ollamaCodeModel = modelName;
            }
            if (tier === 'smart' && this.max.brain._smart) {
                this.max.brain._smart.ollamaModel = modelName;
            }
        }

        return { promoted: true, modelName, tier };
    }

    /** Run frozen MaxBench on a model and record telemetry + lineage into EvolutionArchive. */
    async evaluateWithMaxBench(
        modelName,
        { domain = 'code', parentModel = null, queryFn = null, tasks = null, limit = null, record = true } = {}
    ) {
        const benchmark = await this.maxBench.run(modelName, {
            queryFn,
            ...(tasks ? { tasks } : {}),
            limit
        });

        let entry = {
            id: `${modelName}@${Date.now()}`,
            domain,
            label: modelName,
            parentId: parentModel,
            overallScore: benchmark.overallScore,
            nicheScores: benchmark.nicheScores,
            avgLatencyMs: benchmark.avgLatencyMs,
            passedTaskIds: benchmark.passedTaskIds,
            totalTasks: benchmark.totalTasks,
            metadata: {
                benchmarkVersion: benchmark.benchmarkVersion,
                suiteHash: benchmark.suiteHash
            }
        };

        if (record && this.archive) {
            entry = this.archive.record(entry);
        }

        const comparison = this.archive
            ? this.archive.compareAgainstChampion(entry, { domain })
            : null;

        return { benchmark, entry, comparison };
    }

    /**
     * Evaluate a candidate model with MaxBench against the incumbent champion and
     * promote only if it strictly improves (delta >= minDelta) with <= maxRegressions.
     */
    async evaluateAndPromoteGated(
        candidateModel,
        {
            baselineModel = null,
            tier = 'code',
            queryFn = null,
            tasks = null,
            limit = null,
            minBaselineScore = 0.50,
            minDelta = 0.001,
            maxRegressions = 0
        } = {}
    ) {
        if (!this.archive.getChampion(tier) && baselineModel && baselineModel !== candidateModel) {
            const baseEval = await this.evaluateWithMaxBench(baselineModel, {
                domain: tier,
                queryFn,
                tasks,
                limit,
                record: true
            });
            this.archive.setChampion(tier, baseEval.entry.id);
        }

        const incumbent = this.archive.getChampion(tier);
        const parentId = incumbent?.id || baselineModel || null;

        const candEval = await this.evaluateWithMaxBench(candidateModel, {
            domain: tier,
            parentModel: parentId,
            queryFn,
            tasks,
            limit,
            record: true
        });

        const comparison = this.archive.compareAgainstChampion(candEval.entry, {
            domain: tier,
            minDelta,
            maxRegressions
        });

        const eligible = comparison.hasChampion
            ? comparison.beatsChampion === true
            : candEval.benchmark.overallScore >= minBaselineScore;

        if (!eligible) {
            const reason = comparison.hasChampion
                ? comparison.reason
                : `below_min_baseline:${candEval.benchmark.overallScore}<${minBaselineScore}`;
            return {
                promoted: false,
                candidateModel,
                tier,
                reason,
                benchmark: candEval.benchmark,
                comparison,
                entry: candEval.entry
            };
        }

        const promo = this.max ? this.promoteModel(candidateModel, { tier }) : { promoted: true, reason: 'beats_champion' };
        if (promo.promoted) {
            this.archive.setChampion(tier, candEval.entry.id);
        }

        return {
            promoted: promo.promoted,
            reason: comparison.reason || promo.reason || 'beats_champion',
            candidateModel,
            tier,
            benchmark: candEval.benchmark,
            comparison,
            entry: candEval.entry
        };
    }

    /**
     * Run `--inspect` pre-flight check against `finetune_unsloth.py` and persist
     * a receipt under `.max/distillation/latest_inspect.json` before spawning
     * unattended training.
     */
    async runPreFlightInspect({ profile = 'machine_a', env: customEnv = null } = {}) {
        if (!fs.existsSync(this.trainingScript)) {
            return {
                ok: false,
                fitConfirmed: false,
                reason: `Training script not found at ${this.trainingScript}`
            };
        }

        const env = customEnv || this._cachedEnv || await this.checkEnvironment();
        this._cachedEnv = env;
        const pythonCmd = env.pythonAvailable ? 'python' : 'python3';

        let stdout = '';
        let stderr = '';
        try {
            if (typeof this.options.inspectRunner === 'function') {
                const res = await this.options.inspectRunner({
                    pythonCmd,
                    scriptPath: this.trainingScript,
                    profile
                });
                stdout = res?.stdout || '';
                stderr = res?.stderr || '';
            } else {
                const res = await execFileAsync(
                    pythonCmd,
                    [this.trainingScript, '--inspect', '--profile', profile],
                    { cwd: this.baseDir, timeout: 30000, windowsHide: true }
                );
                stdout = res?.stdout || '';
                stderr = res?.stderr || '';
            }
        } catch (err) {
            return {
                ok: false,
                fitConfirmed: false,
                profile,
                reason: err.message,
                stdout: err.stdout || '',
                stderr: err.stderr || ''
            };
        }

        const combined = `${stdout}\n${stderr}`;
        const recordsMatch = combined.match(/Total Records:\s*(\d+)/i);
        const vramMatch = combined.match(/Total VRAM Required:\s*~?([\d.]+)\s*GB/i);
        const fitConfirmed = /FIT CONFIRMED/i.test(combined);
        const explicitOom = /FIT FAILED|INSUFFICIENT VRAM|OOM/i.test(combined);

        const totalRecords = recordsMatch ? Number(recordsMatch[1]) : null;
        const estimatedVramGb = vramMatch ? Number(vramMatch[1]) : null;
        const ok = fitConfirmed && !explicitOom;

        const receiptDir = path.join(this.baseDir, '.max', 'distillation');
        const receiptPath = path.join(receiptDir, 'latest_inspect.json');
        const receipt = {
            timestamp: new Date().toISOString(),
            profile,
            ok,
            fitConfirmed,
            totalRecords,
            estimatedVramGb,
            rawSummary: combined.trim().slice(0, 2000)
        };

        try {
            fs.mkdirSync(receiptDir, { recursive: true });
            fs.writeFileSync(receiptPath, JSON.stringify(receipt, null, 2), 'utf8');
        } catch {
            // Non-fatal if receipt dir cannot be written
        }

        return {
            ...receipt,
            receiptPath
        };
    }

    /**
     * Inspects empirical verified trajectories and decides if conditions
     * for autonomous model distillation are met.
     * @param {Object} options
     * @param {number} [options.minSamples=50] - Threshold of verified trajectories required
     * @param {boolean} [options.force=false] - Force launch even if below threshold
     * @param {boolean} [options.dryRun=false] - Run evaluation without spawning training subprocess
     * @param {boolean} [options.skipInspect=false] - Skip `--inspect` pre-flight VRAM & dataset check
     */
    async checkAndTriggerDistillation({ minSamples = 50, force = false, dryRun = false, env: customEnv = null, profile = 'machine_a', autoPromote = true, skipInspect = false, extraArgs = [] } = {}) {
        let sampleCount = 0;
        const alpacaPath = path.join(this.datasetDir, 'trajectories_alpaca.json');
        const dbPath = path.join(this.baseDir, '.max', 'execution-jobs.db');

        // Check if dataset exists on disk, otherwise compile from db if available
        if (fs.existsSync(alpacaPath)) {
            try {
                const data = JSON.parse(fs.readFileSync(alpacaPath, 'utf8'));
                if (Array.isArray(data)) sampleCount = data.length;
            } catch {}
        } else if (fs.existsSync(dbPath)) {
            try {
                const compiled = await this.prepareDataset();
                sampleCount = compiled.alpacaCount || 0;
            } catch {}
        }

        const qualified = force || sampleCount >= minSamples;

        if (!qualified) {
            return {
                qualified: false,
                triggered: false,
                sampleCount,
                minSamples,
                reason: `Insufficient verified trajectories (${sampleCount}/${minSamples})`
            };
        }

        const env = customEnv || this._cachedEnv || await this.checkEnvironment();
        this._cachedEnv = env;

        if (dryRun) {
            return {
                qualified: true,
                triggered: false,
                sampleCount,
                minSamples,
                status: 'dry_run',
                env
            };
        }

        if (this._activeTraining && !this._activeTraining.killed) {
            return {
                qualified: true,
                triggered: false,
                sampleCount,
                minSamples,
                status: 'already_running',
                pid: this._activeTraining.pid,
                env
            };
        }

        if (!fs.existsSync(this.trainingScript)) {
            return {
                qualified: true,
                triggered: false,
                sampleCount,
                minSamples,
                error: `Training script not found at ${this.trainingScript}`,
                env
            };
        }

        try {
            const pythonCmd = env.pythonAvailable ? 'python' : 'python3';
            const profileArg = profile || process.env.MAX_TRAINING_PROFILE || 'machine_a';

            let inspect = null;
            if (!skipInspect) {
                inspect = await this.runPreFlightInspect({ profile: profileArg, env });
                if (!inspect.ok) {
                    return {
                        qualified: true,
                        triggered: false,
                        sampleCount,
                        minSamples,
                        status: 'preflight_failed',
                        profile: profileArg,
                        inspect,
                        env
                    };
                }
            }

            const scriptArgs = [this.trainingScript, '--profile', profileArg];
            if (Array.isArray(extraArgs) && extraArgs.length > 0) {
                scriptArgs.push(...extraArgs);
            }

            const child = spawn(pythonCmd, scriptArgs, {
                cwd: this.baseDir,
                detached: true,
                stdio: 'ignore',
                windowsHide: true
            });
            child.unref();
            this._activeTraining = child;

            if (autoPromote && this.distillationBridge) {
                child.on?.('exit', async (code) => {
                    if (code === 0) {
                        console.log('[ModelTrainer] 🎓 Training process completed successfully. Invoking ModelDistillationBridge benchmark & promotion...');
                        try {
                            const promotion = await this.distillationBridge.evaluateAndPromote({ targetModelName: 'max-coder:v4' });
                            console.log('[ModelTrainer] 🚀 Promotion result:', promotion);
                        } catch (pErr) {
                            console.warn('[ModelTrainer] ⚠️ Post-training promotion failed:', pErr.message);
                        }
                    }
                });
            }

            return {
                qualified: true,
                triggered: true,
                sampleCount,
                minSamples,
                status: 'started',
                pid: child.pid,
                profile: profileArg,
                env
            };
        } catch (err) {
            return {
                qualified: true,
                triggered: false,
                sampleCount,
                minSamples,
                error: err.message,
                env
            };
        }
    }

    /**
     * Start background watcher to check and trigger distillation periodically.
     * @param {Object} options
     * @param {number} [options.intervalMs=60000] - Polling interval in ms
     * @param {number} [options.minSamples=50] - Minimum samples to trigger
     * @param {string} [options.profile='machine_a'] - Hardware profile (machine_a or machine_b)
     * @param {boolean} [options.autoPromote=true] - Auto-promote passing models
     */
    startDistillationWatcher({ intervalMs = 60000, minSamples = 50, profile = 'machine_a', autoPromote = true } = {}) {
        if (this._watcherInterval) return;
        console.log(`[ModelTrainer] 👁️  Starting unattended distillation watcher (interval: ${intervalMs}ms, threshold: ${minSamples} samples)...`);
        this._watcherInterval = setInterval(async () => {
            try {
                const res = await this.checkAndTriggerDistillation({ minSamples, profile, autoPromote });
                if (res.triggered) {
                    console.log(`[ModelTrainer] 🚀 Unattended distillation triggered! PID: ${res.pid}`);
                }
            } catch (err) {
                console.warn('[ModelTrainer] Watcher cycle error:', err.message);
            }
        }, intervalMs);
    }

    /** Stop background distillation watcher */
    stopDistillationWatcher() {
        if (this._watcherInterval) {
            clearInterval(this._watcherInterval);
            this._watcherInterval = null;
            console.log('[ModelTrainer] 🛑 Unattended distillation watcher stopped.');
        }
    }
}
