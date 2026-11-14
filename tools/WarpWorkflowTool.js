// ═══════════════════════════════════════════════════════════════════════════
// WarpWorkflowTool.js — Tool interface for WarpDrive workflows and terminal fixes
// ═══════════════════════════════════════════════════════════════════════════

import { WarpTerminal } from '../core/WarpTerminal.js';

let _warpTerminalInstance = null;

function getWarpTerminal(max) {
    if (!_warpTerminalInstance) {
        _warpTerminalInstance = new WarpTerminal(max);
    }
    return _warpTerminalInstance;
}

export const WarpWorkflowTool = {
    name: 'warp',
    description: `AI-native terminal assistant and parameterized workflow notebook engine.
Actions:
  list     → List all saved workflows: TOOL:warp:list:{}
  run      → Execute a workflow: TOOL:warp:run:{"name":"git-status-clean","params":{}}
  save     → Save a parameterized workflow: TOOL:warp:save:{"name":"my-flow","description":"Build and test","steps":["npm run build","npm test"]}
  diagnose → Diagnose a command error and get automated fix: TOOL:warp:diagnose:{"command":"npm start","stderr":"Error: Cannot find module 'express'"}
  repair   → Execute command with proactive error recovery & self-healing: TOOL:warp:repair:{"command":"npm test"}
  history  → Get recent execution blocks & health stats: TOOL:warp:history:{"limit":10}
  stats    → Get overall terminal healing stats: TOOL:warp:stats:{}`,

    actions: {
        async list({}, max) {
            const terminal = getWarpTerminal(max);
            const workflows = terminal.listWorkflows();
            return {
                success: true,
                count: workflows.length,
                workflows
            };
        },

        async run({ name, params = {} }, max) {
            if (!name) return { success: false, error: 'Workflow name is required' };
            const terminal = getWarpTerminal(max);

            const shellExecutor = async (cmd) => {
                if (max?.tools?.execute) {
                    const res = await max.tools.execute('shell', 'run', { command: cmd });
                    if (!res.success) throw new Error(res.error || res.stderr || 'Command failed');
                    return res;
                }
                throw new Error('MAX shell tool is not available in current environment');
            };

            try {
                const result = await terminal.executeWorkflow(name, params, shellExecutor);
                return result;
            } catch (err) {
                return { success: false, error: err.message };
            }
        },

        async save({ name, description = '', parameters = {}, steps = [] }, max) {
            if (!name || !steps || steps.length === 0) {
                return { success: false, error: 'Workflow name and at least one step command are required' };
            }
            const terminal = getWarpTerminal(max);
            try {
                const wf = terminal.saveWorkflow({ name, description, parameters, steps });
                return { success: true, workflow: wf };
            } catch (err) {
                return { success: false, error: err.message };
            }
        },

        async diagnose({ command, exitCode = 1, stdout = '', stderr = '' }, max) {
            if (!stderr && !stdout) {
                return { success: false, error: 'stdout or stderr must be provided for diagnosis' };
            }
            const terminal = getWarpTerminal(max);
            const diagnosis = terminal.diagnoseError({
                command: command || 'unknown',
                exitCode,
                stdout,
                stderr
            });

            return {
                success: true,
                diagnosis
            };
        },

        async repair({ command, cwd, maxRetries = 1, allowFixes = true }, max) {
            if (!command) return { success: false, error: 'Command is required for auto-repair execution' };
            const terminal = getWarpTerminal(max);
            const shellExecutor = async (cmd, opts = {}) => {
                if (max?.tools?.execute) {
                    const res = await max.tools.execute('shell', 'run', { command: cmd, cwd: opts.cwd || cwd });
                    if (!res.success) {
                        const err = new Error(res.error || res.stderr || 'Command failed');
                        err.stdout = res.stdout;
                        err.stderr = res.stderr;
                        err.exitCode = res.exitCode || 1;
                        throw err;
                    }
                    return res;
                }
                throw new Error('MAX shell tool is not available in current environment');
            };

            try {
                const report = await terminal.executeWithAutoRepair(command, {
                    cwd,
                    maxRetries,
                    allowFixes,
                    shellExecutor
                });
                return {
                    success: report.success,
                    report
                };
            } catch (err) {
                return { success: false, error: err.message };
            }
        },

        async history({ limit = 10, filter = null }, max) {
            const terminal = getWarpTerminal(max);
            return {
                success: true,
                stats: terminal.getStats(),
                history: terminal.getHistory(limit, filter)
            };
        },

        async stats({}, max) {
            const terminal = getWarpTerminal(max);
            return {
                success: true,
                stats: terminal.getStats()
            };
        }
    }
};
