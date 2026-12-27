// ═══════════════════════════════════════════════════════════════════════════
// ShellTool.js — MAX's full shell access
//
// Designed like Claude Code: commands print live to the terminal so you see
// exactly what's happening. Supports long-running processes, background
// daemons, and persistent working directory across calls.
//
// Actions:
//   run    — run a command, stream output live, wait for exit
//   start  — spawn a background process (server, watcher, etc.)
//   stop   — kill a named background process
//   ps     — list running background processes
//   cd     — change persistent working directory
//   which  — check if a program is installed
// ═══════════════════════════════════════════════════════════════════════════

import { exec, spawn }  from 'child_process';
import { promisify }    from 'util';
import fs               from 'fs/promises';
import path             from 'path';
import { VirtualShell } from '../core/VirtualShell.js';
import { shellCwd, setShellCwd, resolveShellCwd } from '../core/ShellCwd.js';
import { classifyCommandSafety, buildWarpExecutionBlock } from '../core/WarpExecutionBlock.js';

const execAsync = promisify(exec);

// ── Persistent state ──
let _procs = new Map();              // name → { pid, proc, command, started, log }

// The true persistent shell
const vShell = new VirtualShell();
vShell.start();

// ── Stream output to terminal for live viewing ──
vShell.on('data', (data) => {
    const lines = data.split(/\r?\n/);
    for (const l of lines) {
        if (!l) continue;
        if (/^Microsoft Windows \[Version /i.test(l)) continue;
        if (/^\(c\) Microsoft Corporation\./i.test(l)) continue;
        if (l.includes('__EXIT_CODE_') || l.includes('__MAX_SHELL_DONE_')) continue;
        // Filter cmd.exe prompt echoes like "C:\Users\...>"
        if (/^[A-Za-z]:[\\\/].*>/.test(l.trim())) continue;
        printShellLine(l);
    }
});

vShell.on('data_err', (data) => {
    const lines = data.split(/\r?\n/);
    for (const l of lines) {
        if (l) printShellLine(l, true);
    }
});

const PID_FILE = path.join(process.env.USERPROFILE || process.env.HOME || '.', '.max', 'pids.json');

async function _savePids() {
    try {
        await fs.mkdir(path.dirname(PID_FILE), { recursive: true });
        const data = {};
        for (const [name, p] of _procs) data[name] = { pid: p.pid, command: p.command, started: p.started };
        await fs.writeFile(PID_FILE, JSON.stringify(data, null, 2));
    } catch {}
}

async function _killByPid(pid) {
    if (process.platform === 'win32') {
        try { await execAsync(`taskkill /F /T /PID ${pid}`, { windowsHide: true }); } catch {}
    } else {
        try { process.kill(-pid, 'SIGKILL'); } catch {}
        try { process.kill(pid,  'SIGKILL'); } catch {}
    }
}

// ── Blocked patterns ──
const BLOCKED_PATTERNS = [
    /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+[\/~]/i,
    /\brm\s+-[a-z]*f[a-z]*r[a-z]*\s+[\/~]/i,
    /\bformat\s+[a-z]:(?:\s|$)/i,
    /\bdel\s+\/[fqs]\s+\/[fqs]\s+\/[fqs]\b/i,
    /\bmkfs\b/i,
    /:\(\)\s*\{.*:\|.*&.*\}/,
    /\bdd\s+if=\/dev\/zero\b/i,
    /\bshutdown\b/i,
    /\bhalt\b/i,
    /\breboot\b/i,
    /\bpoweroff\b/i,
    />\s*\/dev\/sd[a-z]/i,
    /\bcurl\b.*\|\s*(ba)?sh\b/i,
    /\bwget\b.*\|\s*(ba)?sh\b/i,
];

function isBlocked(cmd) {
    for (const p of BLOCKED_PATTERNS) {
        if (p.test(cmd)) return `Blocked: matches pattern ${p}`;
    }
    return null;
}

function printShellHeader(command) {
    process.stdout.write(`\n  \x1b[36m▶\x1b[0m  \x1b[1m${command}\x1b[0m\n`);
}
function printShellLine(line, isErr = false) {
    const prefix = isErr ? '  \x1b[31m│\x1b[0m  ' : '  \x1b[90m│\x1b[0m  ';
    process.stdout.write(prefix + line + '\n');
}
function printShellFooter(code, ms) {
    const color = code === 0 ? '\x1b[32m' : '\x1b[31m';
    process.stdout.write(`  ${color}└─ exit ${code}\x1b[0m  \x1b[90m(${ms}ms)\x1b[0m\n\n`);
}

export function getRunningProcesses() {
    return [..._procs.entries()].map(([name, p]) => ({
        name, pid: p.pid, command: p.command, started: p.started, cwd: p.cwd,
        recentLog: p.log.slice(-20)
    }));
}

export function getProcessLog(name) {
    return _procs.get(name)?.log || [];
}

// External broadcast hook — called when a background process emits a line
// Set by server.js so SSE clients see live process output
let _logBroadcast = null;
export function setProcessLogBroadcast(fn) { _logBroadcast = fn; }
export function shutdownShellTool() { vShell.stop(); }

// Error explain hook — called when any shell command exits non-zero
// server.js wires this to brain.think() + WebSocket broadcast
let _errorExplainHandler = null;
export function setErrorExplainHandler(fn) { _errorExplainHandler = fn; }

export const ShellTool = {
    name: 'shell',
    description: 'Run shell commands with a stateful Virtual Shell. Keeps working directory and environment variables persistent. Can start/stop background daemons.',

    actionDocs: {
        run: {
            description: "Execute a command in the persistent Virtual Shell and wait for exit.",
            params: {
                command: { type: "string", required: true, description: "The command string to execute." },
                cwd: { type: "string", required: false, description: "Working directory for this command only. Does not change the persistent shell directory." },
                timeoutMs: { type: "number", required: false, default: 120000, description: "Maximum execution time in milliseconds." }
            }
        },
        start: {
            description: "Spawn a long-running background process (server, daemon, watcher, etc.).",
            params: {
                command: { type: "string", required: true, description: "The command string to run in the background." },
                name: { type: "string", required: false, description: "Custom label/name to identify this process." },
                cwd: { type: "string", required: false, description: "Working directory for the process." }
            }
        },
        stop: {
            description: "Kill a named running background process.",
            params: {
                name: { type: "string", required: true, description: "The label/name of the process to kill." }
            }
        },
        ps: {
            description: "List all currently active background processes started by MAX.",
            params: {}
        },
        cd: {
            description: "Change the persistent working directory for the Virtual Shell.",
            params: {
                path: { type: "string", required: true, description: "Target directory path." }
            }
        },
        which: {
            description: "Check if a program/CLI tool is installed in the system.",
            params: {
                program: { type: "string", required: true, description: "Name of the CLI tool/executable (e.g. git, node)." }
            }
        }
    },

    actions: {
        async run({ command, cwd = null, timeoutMs = 120_000, signal = null, confirmed = false }) {
            const blocked = isBlocked(command);
            if (blocked) return { success: false, error: blocked };

            // Always run in an explicit directory: the given cwd, or the persistent
            // shell directory (shell.cd). The policy check resolves scripts against
            // the same directory (core/ShellCwd.js), and a shell restarted after a
            // timeout no longer silently falls back to process.cwd().
            const resolvedCwd = resolveShellCwd(cwd);
            if (resolvedCwd.includes('"') || /[\r\n]/.test(resolvedCwd)) {
                return { success: false, error: 'Invalid working directory path.' };
            }

            // Warp Command Safety Classifier: auto-run read-only/safe_verify; gate destructive/mutating commands
            const safety = classifyCommandSafety(command, { cwd: resolvedCwd, workspaceRoot: process.cwd() });
            if (safety.safetyClass === 'blocked') {
                return { success: false, error: `Blocked by command safety classifier (${safety.reason})`, safetyClass: safety.safetyClass };
            }
            if (safety.requiresConfirmation && !confirmed) {
                return {
                    success: false,
                    requiresConfirmation: true,
                    safetyClass: safety.safetyClass,
                    reason: safety.reason,
                    command,
                    error: `Operator confirmation required before running mutating/destructive command (${safety.reason}): ${command}`
                };
            }

            try {
                const stat = await fs.stat(resolvedCwd);
                if (!stat.isDirectory()) return { success: false, error: `Working directory is not a directory: ${resolvedCwd}` };
            } catch {
                return { success: false, error: `Working directory does not exist: ${resolvedCwd}` };
            }

            printShellHeader(command);
            const start = Date.now();

            try {
                const res = await vShell.run(command, timeoutMs, signal, false, resolvedCwd);
                const ms = Date.now() - start;
                printShellFooter(res.code, ms);

                const block = buildWarpExecutionBlock({
                    command,
                    cwd: resolvedCwd,
                    exitCode: res.code,
                    stdout: res.stdout,
                    stderr: res.stderr,
                    durationMs: ms,
                    safetyClass: safety.safetyClass
                });

                if (!res.success && _errorExplainHandler) {
                    _errorExplainHandler({
                        command,
                        code: res.code,
                        stdout: res.stdout.slice(0, 1000),
                        stderr: res.stderr.slice(0, 1000),
                        diagnostic: block.diagnostic
                    }).catch(() => {});
                }

                return {
                    success: res.success,
                    command,
                    code: res.code,
                    stdout: res.stdout.slice(0, 8000),
                    stderr: res.stderr.slice(0, 2000),
                    ms,
                    safetyClass: safety.safetyClass,
                    block,
                    ...(block.diagnostic ? { diagnostic: block.diagnostic } : {})
                };
            } catch (err) {
                printShellLine(`Error: ${err.message}`, true);
                printShellFooter(-1, Date.now() - start);
                return { success: false, command, error: err.message };
            }
        },

        async start({ command, name, cwd }) {
            const blocked = isBlocked(command);
            if (blocked) return { success: false, error: blocked };

            const label   = name || command.split(' ')[0];
            const runCwd  = resolveShellCwd(cwd);

            if (_procs.has(label)) {
                const existing = _procs.get(label);
                try { existing.proc.kill(); } catch {}
                _procs.delete(label);
            }

            const isWin = process.platform === 'win32';
            const proc  = spawn(
                isWin ? 'cmd.exe' : 'bash',
                isWin ? ['/c', command] : ['-c', command],
                { cwd: runCwd, env: process.env, detached: false, stdio: 'pipe', windowsHide: true }
            );

            const log     = [];
            const started = new Date().toISOString();

            proc.stdout.on('data', (d) => {
                const lines = d.toString().split(/\r?\n/).filter(Boolean);
                log.push(...lines);
                if (log.length > 200) log.splice(0, log.length - 200);
                for (const l of lines) {
                    process.stdout.write(`  \x1b[35m[${label}]\x1b[0m ${l}\n`);
                    _logBroadcast?.({ process: label, line: l, stream: 'stdout', ts: Date.now() });
                }
            });
            proc.stderr.on('data', (d) => {
                const lines = d.toString().split(/\r?\n/).filter(Boolean);
                log.push(...lines);
                if (log.length > 200) log.splice(0, log.length - 200);
                for (const l of lines) {
                    process.stdout.write(`  \x1b[31m[${label}]\x1b[0m ${l}\n`);
                    _logBroadcast?.({ process: label, line: l, stream: 'stderr', ts: Date.now() });
                }
            });
            proc.on('exit', (code) => {
                process.stdout.write(`  \x1b[35m[${label}]\x1b[0m process exited (${code})\n`);
                _logBroadcast?.({ process: label, line: `process exited (${code})`, stream: 'system', exitCode: code, ts: Date.now() });
                _procs.delete(label);
                _savePids();
            });
            proc.on('error', (err) => {
                process.stdout.write(`  \x1b[31m[${label}]\x1b[0m error: ${err.message}\n`);
                _procs.delete(label);
                _savePids();
            });

            _procs.set(label, { pid: proc.pid, proc, command, started, cwd: runCwd, log });
            _savePids();

            process.stdout.write(`\n  \x1b[35m▶\x1b[0m  \x1b[1m${label}\x1b[0m started (pid ${proc.pid})\n\n`);
            return { success: true, name: label, pid: proc.pid, command, cwd: runCwd };
        },

        async stop({ name }) {
            let pid = null;

            if (_procs.has(name)) {
                const entry = _procs.get(name);
                pid = entry.pid;
                try { entry.proc.kill('SIGTERM'); } catch {}
                _procs.delete(name);
            } else {
                try {
                    const saved = JSON.parse(await fs.readFile(PID_FILE, 'utf8'));
                    if (saved[name]) pid = saved[name].pid;
                } catch {}
                if (!pid) {
                    const running = [..._procs.keys()];
                    return { success: false, error: `No process named "${name}". Running: ${running.join(', ') || 'none'}` };
                }
            }

            await _killByPid(pid);
            _savePids();
            process.stdout.write(`  \x1b[35m[${name}]\x1b[0m stopped (pid ${pid})\n\n`);
            return { success: true, stopped: name, pid };
        },

        async ps() {
            if (_procs.size === 0) return { success: true, processes: [], count: 0 };
            const list = [..._procs.entries()].map(([name, p]) => ({
                name, pid: p.pid, command: p.command, started: p.started, cwd: p.cwd, lastLog: p.log.slice(-3).join(' | ')
            }));
            return { success: true, processes: list, count: list.length };
        },

        async cd({ path: targetPath }) {
            // Track directory safely in core/ShellCwd.js instead of interpolating unescaped
            // quotes into `cd "<path>"` in the shell.
            if (!targetPath || typeof targetPath !== 'string' || /[\0\r\n"]/.test(targetPath)) {
                return { success: false, error: 'Invalid directory path.' };
            }
            const target = path.resolve(shellCwd(), targetPath);
            try {
                const stat = await fs.stat(target);
                if (!stat.isDirectory()) return { success: false, error: `Not a directory: ${target}` };
            } catch {
                return { success: false, error: `Directory does not exist: ${target}` };
            }
            setShellCwd(target);
            return { success: true, cwd: target };
        },

        async which({ program }) {
            const cmd = process.platform === 'win32' ? `where ${program}` : `which ${program}`;
            const res = await vShell.run(cmd, 5000);
            return { success: true, found: res.success, path: res.stdout.trim() };
        }
    }
};
