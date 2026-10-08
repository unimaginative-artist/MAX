// ═══════════════════════════════════════════════════════════════════════════
// WarpTerminal.js — AI-Native Terminal Copilot & Workflow Notebook Engine
//
// The Warp Pillar: Context-aware terminal error recovery, automated fix
// synthesis, and parameterized WarpDrive workflow notebooks.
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
    recordExecution({ command, cwd, exitCode, stdout = '', stderr = '', durationMs = 0 }) {
        const block = {
            id: `exec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            command,
            cwd: cwd || process.cwd(),
            exitCode: exitCode ?? 0,
            stdout: String(stdout || ''),
            stderr: String(stderr || ''),
            durationMs,
            timestamp: Date.now()
        };

        this.history.push(block);
        if (this.history.length > this.maxHistory) {
            this.history.shift();
        }

        return block;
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

        // Fallback generic diagnosis
        return {
            type: 'generic_error',
            diagnosis: `Command exited with non-zero exit code (${exitCode}). Review error output for details.`,
            fixCommand: null,
            confidence: 0.40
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
