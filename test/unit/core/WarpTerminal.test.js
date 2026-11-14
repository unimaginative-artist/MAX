import os from 'os';
import path from 'path';
import fs from 'fs';
import { WarpTerminal } from '../../../core/WarpTerminal.js';
import { WarpWorkflowTool } from '../../../tools/WarpWorkflowTool.js';

describe('WarpTerminal & WarpDrive Workflows Suite', () => {
    let tempDir;
    let terminal;

    beforeEach(() => {
        tempDir = path.join(os.tmpdir(), `warp_test_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
        fs.mkdirSync(tempDir, { recursive: true });
        terminal = new WarpTerminal(null, { workflowsDir: tempDir });
    });

    afterEach(() => {
        try {
            fs.rmSync(tempDir, { recursive: true, force: true });
        } catch {}
    });

    test('initializes and seeds built-in workflows', () => {
        const workflows = terminal.listWorkflows();
        expect(workflows.length).toBeGreaterThanOrEqual(3);
        const names = workflows.map(w => w.name);
        expect(names).toContain('git-status-clean');
        expect(names).toContain('test-fast-gate');
        expect(names).toContain('cluster-health-audit');
    });

    test('diagnoses missing module errors and generates npm install fix', () => {
        const diagnosis = terminal.diagnoseError({
            command: 'node server.js',
            exitCode: 1,
            stderr: "Error: Cannot find module 'lodash'\nRequire stack:\n- /app/server.js"
        });

        expect(diagnosis.type).toBe('missing_module');
        expect(diagnosis.fixCommand).toBe('npm install lodash');
        expect(diagnosis.confidence).toBeGreaterThan(0.9);
    });

    test('diagnoses JavaScript syntax errors with target line reference', () => {
        const diagnosis = terminal.diagnoseError({
            command: 'node index.js',
            exitCode: 1,
            stderr: '/workspace/core/Agent.js:45\nconst a = ;\n          ^\nSyntaxError: Unexpected token ;'
        });

        expect(diagnosis.type).toBe('syntax_error');
        expect(diagnosis.fixCommand).toContain('node --check /workspace/core/Agent.js');
    });

    test('diagnoses port conflict errors (EADDRINUSE)', () => {
        const diagnosis = terminal.diagnoseError({
            command: 'node server.js --port 3100',
            exitCode: 1,
            stderr: 'Error: listen EADDRINUSE: address already in use :::3100'
        });

        expect(diagnosis.type).toBe('port_in_use');
        expect(diagnosis.diagnosis).toContain('3100');
    });

    test('saves and executes parameterized workflows with template interpolation', async () => {
        terminal.saveWorkflow({
            name: 'custom-build-push',
            description: 'Build docker container and tag with version',
            parameters: { tag: 'latest', registry: 'local' },
            steps: [
                'echo building for {{registry}}',
                'echo tagging as {{tag}}'
            ]
        });

        const executedCmds = [];
        const mockShell = async (cmd) => {
            executedCmds.push(cmd);
            return { success: true, stdout: `Executed: ${cmd}` };
        };

        const result = await terminal.executeWorkflow('custom-build-push', {
            tag: 'v2.1.0',
            registry: 'ghcr.io/undeca'
        }, mockShell);

        expect(result.success).toBe(true);
        expect(result.stepsCompleted).toBe(2);
        expect(executedCmds).toEqual([
            'echo building for ghcr.io/undeca',
            'echo tagging as v2.1.0'
        ]);
    });

    test('WarpWorkflowTool actions interface operates correctly', async () => {
        const mockMax = {
            tools: {
                execute: async (tool, action, params) => ({ success: true, stdout: `Ran ${params.command}` })
            }
        };

        const diagResult = await WarpWorkflowTool.actions.diagnose({
            stderr: "Error: Cannot find module 'axios'"
        }, mockMax);

        expect(diagResult.success).toBe(true);
        expect(diagResult.diagnosis.fixCommand).toBe('npm install axios');
    });

    test('diagnoses Python missing package and generates pip install fix', () => {
        const diag = terminal.diagnoseError({
            command: 'python train.py',
            exitCode: 1,
            stderr: "Traceback (most recent call last):\n  File 'train.py', line 3\nModuleNotFoundError: No module named 'scipy'"
        });

        expect(diag.type).toBe('missing_python_module');
        expect(diag.fixCommand).toBe('pip install scipy');
        expect(diag.confidence).toBeGreaterThan(0.9);
    });

    test('diagnoses missing directory path (ENOENT) and generates mkdir fix', () => {
        const diag = terminal.diagnoseError({
            command: 'node export.js',
            exitCode: 1,
            stderr: "Error: ENOENT: no such file or directory, open 'dist/output/results.json'"
        });

        expect(diag.type).toBe('enoent_directory');
        expect(diag.fixCommand).toContain('dist/output');
        expect(diag.confidence).toBeGreaterThan(0.85);
    });

    test('diagnoses Node.js heap memory exhaustion and generates max-old-space-size fix', () => {
        const diag = terminal.diagnoseError({
            command: 'node compile.js',
            exitCode: 1,
            stderr: '<--- Last few GCs --->\nFATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory'
        });

        expect(diag.type).toBe('heap_out_of_memory');
        expect(diag.fixCommand).toContain('--max-old-space-size=8192');
        expect(diag.fixCommand).toContain('compile.js');
    });

    test('executeWithAutoRepair autonomously executes fix and heals command on retry', async () => {
        const commandHistory = [];
        let attempt = 0;

        const mockShell = async (cmd) => {
            commandHistory.push(cmd);
            if (cmd === 'node app.js') {
                attempt++;
                if (attempt === 1) {
                    return {
                        success: false,
                        exitCode: 1,
                        stdout: '',
                        stderr: "Error: Cannot find module 'chalk'\nRequire stack:\n- /app/index.js"
                    };
                }
                return {
                    success: true,
                    exitCode: 0,
                    stdout: 'App started cleanly',
                    stderr: ''
                };
            }
            if (cmd === 'npm install chalk') {
                return {
                    success: true,
                    exitCode: 0,
                    stdout: '+ chalk@5.0.0 installed',
                    stderr: ''
                };
            }
            return { success: true, exitCode: 0, stdout: '', stderr: '' };
        };

        const result = await terminal.executeWithAutoRepair('node app.js', {
            shellExecutor: mockShell,
            maxRetries: 1
        });

        expect(result.success).toBe(true);
        expect(result.healed).toBe(true);
        expect(result.attempts).toBe(2);
        expect(commandHistory).toEqual([
            'node app.js',
            'npm install chalk',
            'node app.js'
        ]);

        const stats = terminal.getStats();
        expect(stats.totalExecuted).toBeGreaterThanOrEqual(2);
        expect(stats.healed).toBe(1);
        expect(stats.healRate).toBe(0.5);

        const history = terminal.getHistory(5);
        expect(history.length).toBeGreaterThanOrEqual(2);
        expect(history.some(b => b.healed)).toBe(true);
    });

    test('WarpWorkflowTool actions interface supports repair, history, and stats', async () => {
        let calls = [];
        const mockMax = {
            tools: {
                execute: async (tool, action, params) => {
                    calls.push(params.command);
                    return { success: true, stdout: `Executed ${params.command}`, exitCode: 0 };
                }
            }
        };

        const repairRes = await WarpWorkflowTool.actions.repair({ command: 'node test.js' }, mockMax);
        expect(repairRes.success).toBe(true);
        expect(repairRes.report.healed).toBe(false);

        const statsRes = await WarpWorkflowTool.actions.stats({}, mockMax);
        expect(statsRes.success).toBe(true);
        expect(statsRes.stats.totalExecuted).toBeGreaterThanOrEqual(1);

        const historyRes = await WarpWorkflowTool.actions.history({ limit: 5 }, mockMax);
        expect(historyRes.success).toBe(true);
        expect(historyRes.history.length).toBeGreaterThanOrEqual(1);
    });
});
