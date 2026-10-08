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
});
