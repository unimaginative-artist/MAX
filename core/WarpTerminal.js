// ═══════════════════════════════════════════════════════════════════════════
// WarpTerminal.js — AI-Native Terminal Copilot & Workflow Notebook Engine
//
// The Nexus Terminal Copilot Pillar: Context-aware terminal error recovery, automated fix
// synthesis, and parameterized NexusDrive workflow notebooks.
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'fs';
import path from 'path';

export class WarpTerminal {
    constructor(max = null, options = {}) {
        this.max = max;
        this.options = options;
        this.workflowsDir = options.workflowsDir || path.join(process.cwd(), '.max', 'workflows');
        this.history = []; // Rolling execution blocks (last 50)
        this.maxHistory = options.maxHistory || 50;
        this.stats = {
            totalExecuted: 0,
            successful: 0,
            failed: 0,
            healed: 0
        };
        this.repairHistory = [];

        if (!fs.existsSync(this.workflowsDir)) {
            fs.mkdirSync(this.workflowsDir, { recursive: true });
        }

        this._seedBuiltinWorkflows();
    }

    /**
     * Seeds essential out-of-the-box Warp workflows.
     */
    _seedBuiltinWorkflows() {
        const builtins = [
            {
                name: 'git-status-clean',
                description: 'Check git status, branches, and show uncommitted diff stat',
                parameters: {},
                steps: [
                    'git status -s',
                    'git diff --stat'
                ]
            },
            {
                name: 'test-fast-gate',
                description: 'Run focused unit test gate on specified suite pattern',
                parameters: { pattern: 'core' },
                steps: [
                    'npm run test:unit -- {{pattern}}'
                ]
            },
            {
                name: 'cluster-health-audit',
                description: 'Audit local Ollama, SOMA bridge, and MAX worker health',
                parameters: { port: '3100' },
                steps: [
                    'node -e "fetch(\'http://localhost:{{port}}/api/health\').then(r=>r.json()).then(d=>console.log(JSON.stringify(d,null,2)))"'
                ]
            }
        ];

        for (const wf of builtins) {
            const dest = path.join(this.workflowsDir, `${wf.name}.json`);
            if (!fs.existsSync(dest)) {
                try {
                    fs.writeFileSync(dest, JSON.stringify(wf, null, 2), 'utf8');
                } catch {}
            }
        }
    }

    /**
     * Records a terminal execution block.
     */
    recordExecution({ command, cwd, exitCode, stdout = '', stderr = '', durationMs = 0, healed = false }) {
        const block = {
            id: `exec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            command,
            cwd: cwd || process.cwd(),
            exitCode: exitCode ?? 0,
            stdout: String(stdout || ''),
            stderr: String(stderr || ''),
            durationMs,
            healed,
            timestamp: Date.now()
        };

        this.history.push(block);
        if (this.history.length > this.maxHistory) {
            this.history.shift();
        }

        return block;
    }

    /**
     * Returns terminal execution and self-healing statistics.
     */
    getStats() {
        const failureCount = this.stats.failed;
        const total = this.stats.totalExecuted;
        const healRate = (this.stats.healed + failureCount) > 0
            ? Math.round((this.stats.healed / (this.stats.healed + failureCount)) * 100) / 100
            : 1.0;

        return {
            ...this.stats,
            healRate,
            historyCount: this.history.length,
            repairCount: this.repairHistory.length
        };
    }

    /**
     * Returns recent execution blocks.
     */
    getHistory(limit = 10, filter = null) {
        let items = [...this.history];
        if (filter === 'failed') items = items.filter(b => b.exitCode !== 0);
        if (filter === 'healed') items = items.filter(b => b.healed);
        if (filter === 'successful') items = items.filter(b => b.exitCode === 0);
        return items.slice(-Math.max(1, limit)).reverse();
    }

    /**
     * Context-aware error analysis and automated fix synthesizer.
     * Evaluates compiler, linter, runtime, and shell errors.
     */
    diagnoseError({ command, exitCode, stderr = '', stdout = '' }) {
        const fullOutput = `${stdout}\n${stderr}`.trim();

        // 1. Missing npm module (Cannot find module / MODULE_NOT_FOUND)
        const missingModuleMatch = fullOutput.match(/Cannot find module ['"]([^'"]+)['"]/i)
            || fullOutput.match(/MODULE_NOT_FOUND.*?['"]([^'"]+)['"]/i);
        if (missingModuleMatch) {
            const mod = missingModuleMatch[1];
            return {
                type: 'missing_module',
                diagnosis: `Module "${mod}" is not installed in the local environment.`,
                fixCommand: `npm install ${mod}`,
                confidence: 0.95
            };
        }

        // 2. SyntaxError / unexpected token in Node.js
        const syntaxErrorMatch = fullOutput.match(/SyntaxError:\s*([^\n]+)/i);
        if (syntaxErrorMatch) {
            const fileMatch = fullOutput.match(/([a-zA-Z0-9_\-\.\/\\\:]+\.js):(\d+)/i);
            const fileLoc = fileMatch ? `${fileMatch[1]} at line ${fileMatch[2]}` : 'source file';
            return {
                type: 'syntax_error',
                diagnosis: `JavaScript syntax error detected in ${fileLoc}: ${syntaxErrorMatch[1].trim()}`,
                fixCommand: fileMatch ? `node --check ${fileMatch[1]}` : null,
                confidence: 0.90
            };
        }

        // 3. Port in use (EADDRINUSE)
        const portMatch = fullOutput.match(/EADDRINUSE.*?(\d{4,5})/i) || command.match(/(?:--port|port\s+)(\d{4,5})/i);
        if (/EADDRINUSE/i.test(fullOutput)) {
            const port = portMatch ? portMatch[1] : 'the target port';
            return {
                type: 'port_in_use',
                diagnosis: `Port ${port} is already occupied by another running process.`,
                fixCommand: process.platform === 'win32'
                    ? `Get-NetTCPConnection -LocalPort ${port} | Select-Object OwningProcess`
                    : `lsof -i :${port}`,
                confidence: 0.92
            };
        }

        // 4. Git merge conflict / working tree dirty
        if (/merge conflict/i.test(fullOutput) || /Automatic merge failed/i.test(fullOutput)) {
            return {
                type: 'git_conflict',
                diagnosis: 'Git encountered merge conflicts requiring resolution.',
                fixCommand: 'git status --short',
                confidence: 0.88
            };
        }

        // 5. Jest test failure
        const jestFailMatch = fullOutput.match(/Tests:\s*(\d+)\s*failed,\s*(\d+)\s*passed/i);
        if (jestFailMatch) {
            return {
                type: 'test_regression',
                diagnosis: `Unit test suite failed: ${jestFailMatch[1]} test(s) failed, ${jestFailMatch[2]} passed.`,
                fixCommand: `${command} --bail --verbose`,
                confidence: 0.85
            };
        }

        // 6. Python missing module (ModuleNotFoundError / ImportError)
        const pyModuleMatch = fullOutput.match(/ModuleNotFoundError:\s*No module named ['"]([^'"]+)['"]/i)
            || fullOutput.match(/ImportError:\s*cannot import name .*? from ['"]([^'"]+)['"]/i);
        if (pyModuleMatch) {
            const mod = pyModuleMatch[1];
            return {
                type: 'missing_python_module',
                diagnosis: `Python package "${mod}" is not installed in the active environment.`,
                fixCommand: `pip install ${mod}`,
                confidence: 0.94
            };
        }

        // 7. Missing directory or path (ENOENT)
        const enoentMatch = fullOutput.match(/ENOENT:\s*no such file or directory, (?:open|mkdir|scandir) ['"]([^'"]+)['"]/i);
        if (enoentMatch) {
            const rawPath = enoentMatch[1];
            const dir = path.extname(rawPath) ? path.dirname(rawPath) : rawPath;
            return {
                type: 'enoent_directory',
                diagnosis: `Target directory or path does not exist: "${rawPath}".`,
                fixCommand: process.platform === 'win32'
                    ? `powershell -Command "New-Item -ItemType Directory -Force -Path '${dir}'"`
                    : `mkdir -p "${dir}"`,
                confidence: 0.88
            };
        }

        // 8. Node.js heap memory exhaustion (OOM)
        if (/JavaScript heap out of memory/i.test(fullOutput) || /Ineffective mark-compacts near heap limit/i.test(fullOutput)) {
            const fileMatch = command.match(/(?:node|npx)\s+(?:--[a-zA-Z0-9\-=\s]+\s+)*([a-zA-Z0-9_\-\.\/\\\:]+\.(?:js|mjs|cjs))/i);
            const target = fileMatch ? fileMatch[1] : command;
            return {
                type: 'heap_out_of_memory',
                diagnosis: 'Node.js process exhausted V8 heap memory limit.',
                fixCommand: `node --max-old-space-size=8192 ${target}`,
                confidence: 0.90
            };
        }

        // 9. Command not found / unrecognized CLI
        const cmdNotFoundMatch = fullOutput.match(/['"]?([^'"]+)['"]?\s+is not recognized as an internal or external command/i)
            || fullOutput.match(/command not found:\s*([a-zA-Z0-9_\-]+)/i);
        if (cmdNotFoundMatch) {
            const missingBin = cmdNotFoundMatch[1].trim();
            return {
                type: 'command_not_found',
                diagnosis: `CLI executable or tool "${missingBin}" is not found in system PATH.`,
                fixCommand: null,
                confidence: 0.85
            };
        }

        // 10. File permission denied (EACCES)
        if (/EACCES: permission denied/i.test(fullOutput)) {
            return {
                type: 'permission_denied',
                diagnosis: 'Access denied: Target file or directory has restricted permissions.',
                fixCommand: null,
                confidence: 0.80
            };
        }

        // Fallback generic diagnosis
        return {
            type: 'generic_error',
            diagnosis: `Command exited with non-zero exit code (${exitCode}). Review error output for details.`,
            fixCommand: null,
            confidence: 0.40
        };
    }

    /**
     * Executes a command via shellExecutor with autonomous error triage and self-healing.
     * If execution fails, diagnoses the error. If a high-confidence fixCommand is available,
     * executes the fix and retries the command up to maxRetries.
     *
     * @param {string} command - The terminal command to run
     * @param {Object} options - { cwd, maxRetries = 1, shellExecutor, allowFixes = true }
     * @returns {Promise<Object>} Execution report with healed status and diagnostic trace
     */
    async executeWithAutoRepair(command, options = {}) {
        const shellExecutor = options.shellExecutor || (async (cmd) => {
            if (this.max?.tools?.execute) {
                return this.max.tools.execute('shell', 'run', { command: cmd, cwd: options.cwd });
            }
            throw new Error('No shell executor provided for WarpTerminal');
        });

        const maxRetries = options.maxRetries ?? 1;
        const allowFixes = options.allowFixes !== false;
        let attempts = 0;
        const trace = [];

        while (attempts <= maxRetries) {
            attempts++;
            const startTime = Date.now();
            let rawResult;
            let errMessage = null;

            try {
                rawResult = await shellExecutor(command, { cwd: options.cwd });
            } catch (err) {
                errMessage = err.message;
                rawResult = {
                    exitCode: 1,
                    stdout: err.stdout || '',
                    stderr: err.stderr || err.message,
                    success: false
                };
            }

            const durationMs = Date.now() - startTime;
            const isSuccess = (rawResult.exitCode === 0 || rawResult.success === true) && !errMessage;

            const block = this.recordExecution({
                command,
                cwd: options.cwd,
                exitCode: isSuccess ? 0 : (rawResult.exitCode || 1),
                stdout: rawResult.stdout,
                stderr: rawResult.stderr,
                durationMs
            });

            if (isSuccess) {
                this.stats.totalExecuted++;
                this.stats.successful++;
                if (attempts > 1) {
                    this.stats.healed++;
                    block.healed = true;
                    this.repairHistory.push({
                        command,
                        timestamp: Date.now(),
                        attempts,
                        fixesApplied: trace.map(t => t.diagnosis?.fixCommand).filter(Boolean)
                    });
                }
                return {
                    success: true,
                    command,
                    healed: attempts > 1,
                    attempts,
                    durationMs,
                    block,
                    stdout: rawResult.stdout,
                    stderr: rawResult.stderr,
                    repairTrace: trace
                };
            }

            // Failure
            this.stats.totalExecuted++;
            this.stats.failed++;
            const diagnosis = this.diagnoseError(block);
            trace.push({
                attempt: attempts,
                diagnosis,
                error: block.stderr || block.stdout
            });

            if (allowFixes && attempts <= maxRetries && diagnosis.fixCommand && diagnosis.confidence >= 0.80) {
                console.log(`[WarpTerminal] 🩺 Auto-Repair Triggered (Attempt ${attempts}): Applying fix "${diagnosis.fixCommand}"...`);
                try {
                    const fixStart = Date.now();
                    const fixResult = await shellExecutor(diagnosis.fixCommand, { cwd: options.cwd });
                    const fixDuration = Date.now() - fixStart;
                    this.recordExecution({
                        command: diagnosis.fixCommand,
                        cwd: options.cwd,
                        exitCode: fixResult.exitCode ?? (fixResult.success ? 0 : 1),
                        stdout: fixResult.stdout,
                        stderr: fixResult.stderr,
                        durationMs: fixDuration
                    });
                    trace[trace.length - 1].fixExecuted = true;
                    trace[trace.length - 1].fixSuccess = fixResult.success !== false;

                    if (fixResult.success === false) {
                        break; // Fix failed, avoid looping
                    }
                } catch (fixErr) {
                    trace[trace.length - 1].fixExecuted = true;
                    trace[trace.length - 1].fixSuccess = false;
                    trace[trace.length - 1].fixError = fixErr.message;
                    break;
                }
            } else {
                break;
            }
        }

        return {
            success: false,
            command,
            healed: false,
            attempts,
            diagnosis: trace[trace.length - 1]?.diagnosis || null,
            repairTrace: trace
        };
    }

    /**
     * WarpDrive: Save a parameterized workflow notebook.
     */
    saveWorkflow({ name, description = '', parameters = {}, steps = [] }) {
        if (!name || typeof name !== 'string') {
            throw new Error('Workflow requires a valid name');
        }
        const safeName = name.trim().replace(/[^a-zA-Z0-9_-]/g, '_');
        const wf = {
            name: safeName,
            description: description.trim(),
            parameters: parameters || {},
            steps: Array.isArray(steps) ? steps : [String(steps)],
            updatedAt: Date.now()
        };

        const dest = path.join(this.workflowsDir, `${safeName}.json`);
        fs.writeFileSync(dest, JSON.stringify(wf, null, 2), 'utf8');
        console.log(`[WarpTerminal] 💾 Saved workflow: "${safeName}" (${wf.steps.length} steps)`);
        return wf;
    }

    /**
     * WarpDrive: Get workflow by name.
     */
    getWorkflow(name) {
        const dest = path.join(this.workflowsDir, `${name}.json`);
        if (!fs.existsSync(dest)) return null;
        try {
            return JSON.parse(fs.readFileSync(dest, 'utf8'));
        } catch {
            return null;
        }
    }

    /**
     * WarpDrive: List all available workflows.
     */
    listWorkflows() {
        if (!fs.existsSync(this.workflowsDir)) return [];
        const files = fs.readdirSync(this.workflowsDir).filter(f => f.endsWith('.json'));
        const list = [];
        for (const file of files) {
            try {
                const content = JSON.parse(fs.readFileSync(path.join(this.workflowsDir, file), 'utf8'));
                list.push({
                    name: content.name,
                    description: content.description,
                    parameterKeys: Object.keys(content.parameters || {}),
                    stepsCount: content.steps?.length || 0
                });
            } catch {}
        }
        return list;
    }

    /**
     * WarpDrive: Resolve and execute a workflow with parameter values.
     */
    async executeWorkflow(name, paramValues = {}, shellExecutor) {
        const wf = this.getWorkflow(name);
        if (!wf) throw new Error(`Workflow "${name}" not found in WarpDrive.`);
        if (typeof shellExecutor !== 'function') {
            throw new Error('executeWorkflow requires a shellExecutor async callback (command) => result');
        }

        const mergedParams = { ...(wf.parameters || {}), ...(paramValues || {}) };
        const results = [];

        console.log(`[WarpTerminal] ⚡ Running workflow "${name}" (${wf.steps.length} steps)...`);
        for (let i = 0; i < wf.steps.length; i++) {
            let stepCmd = wf.steps[i];
            // Parameter interpolation {{param}}
            for (const [k, v] of Object.entries(mergedParams)) {
                stepCmd = stepCmd.replaceAll(`{{${k}}}`, String(v));
            }

            const startTime = Date.now();
            try {
                const execResult = await shellExecutor(stepCmd);
                const durationMs = Date.now() - startTime;

                const block = this.recordExecution({
                    command: stepCmd,
                    exitCode: execResult.exitCode ?? (execResult.success ? 0 : 1),
                    stdout: execResult.stdout || execResult.output,
                    stderr: execResult.stderr || execResult.error,
                    durationMs
                });

                results.push({ step: i + 1, command: stepCmd, success: true, block });
            } catch (err) {
                const durationMs = Date.now() - startTime;
                const block = this.recordExecution({
                    command: stepCmd,
                    exitCode: 1,
                    stderr: err.message,
                    durationMs
                });

                const diagnosis = this.diagnoseError(block);
                results.push({ step: i + 1, command: stepCmd, success: false, error: err.message, diagnosis });
                return {
                    success: false,
                    workflow: name,
                    failedStep: i + 1,
                    command: stepCmd,
                    diagnosis,
                    executedSteps: results
                };
            }
        }

        return {
            success: true,
            workflow: name,
            stepsCompleted: wf.steps.length,
            executedSteps: results
        };
    }
}

export { WarpTerminal as NexusTerminal };
