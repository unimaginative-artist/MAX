// ═══════════════════════════════════════════════════════════════════════════
// SandboxTool.js — Unified 3-Backend Isolated Execution & App Preview Sandbox
//
// Backends:
//   1. worktree         — Zero-idle-RAM local isolation on Machine B via
//                         CandidateSandbox (git worktree + junctioned node_modules)
//                         or isolated os.tmpdir() scratch directory.
//   2. remote_machine_a — Offloads isolated temp-dir execution over LAN to
//                         Machine A (32 cores / 34 GB RAM) via authenticated
//                         /api/command or ClusterTaskRuntime verify receipts.
//   3. container        — Real rootless Podman / Docker Linux container runner
//                         (--rm --memory --cpus --pids-limit --security-opt
//                         no-new-privileges --network=none|bridge), gated behind
//                         MAX_SANDBOX_CONTAINER=auto|true|false so moving MAX to
//                         a larger server activates container sandboxes instantly.
// ═══════════════════════════════════════════════════════════════════════════

import { spawn, execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import fetch from 'node-fetch';
import { CandidateSandbox, assertContainedPath } from '../core/CandidateSandbox.js';
import { BrowserTool } from './BrowserTool.js';

const execFileAsync = promisify(execFile);

const MAX_FILES_COUNT = 32;
const MAX_TOTAL_FILE_BYTES = 2 * 1024 * 1024; // 2 MB cap
const MAX_OUTPUT_CHARS = 32_000;

const SECRET_ENV_NAME_RE = /(?:_KEY|_TOKEN|_SECRET|_PASSWORD|_WEBHOOK|_CREDENTIAL|DATABASE_URL|PRIVATE_KEY|COOKIE|SESSION_SECRET)$/i;
const EXPLICIT_SECRET_ENVS = new Set([
    'DEEPSEEK_API_KEY',
    'OPENAI_API_KEY',
    'ANTHROPIC_API_KEY',
    'GEMINI_API_KEY',
    'DISCORD_BOT_TOKEN',
    'MAX_PRIME_API_KEY',
    'MAX_API_KEY',
    'MAX_CLUSTER_SECRET',
    'MAX_CLUSTER_SECRET_PREVIOUS',
    'SOMA_API_KEY',
    'BRAVE_SEARCH_API_KEY',
    'GITHUB_TOKEN',
    'GH_TOKEN',
    'NPM_TOKEN'
]);

const CATASTROPHIC_CMD_RE = /(?:\b(?:shutdown(?:\.exe)?|restart-computer|stop-computer|diskpart|bcdedit|vssadmin\s+delete|cipher\s+\/w|reg\s+delete\s+hklm)\b|\bformat(?:\.com)?\s+[a-z]:|:\(\)\s*\{\s*:\|:&\s*\};:)/i;

const MIME_TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.mjs': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.svg': 'image/svg+xml',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.txt': 'text/plain; charset=utf-8'
};

export function buildScrubbedEnv(baseEnv = process.env, extraEnv = {}) {
    const clean = {};
    for (const [key, value] of Object.entries(baseEnv || {})) {
        if (value === undefined || value === null) continue;
        if (EXPLICIT_SECRET_ENVS.has(key.toUpperCase()) || SECRET_ENV_NAME_RE.test(key)) continue;
        clean[key] = String(value);
    }
    const nodeBinDir = path.dirname(process.execPath);
    const pathKey = Object.keys(clean).find(k => k.toUpperCase() === 'PATH') || 'PATH';
    clean[pathKey] = clean[pathKey] ? `${nodeBinDir}${path.delimiter}${clean[pathKey]}` : nodeBinDir;
    clean.CI = 'true';
    clean.FORCE_COLOR = '0';
    clean.MAX_SANDBOX = '1';
    for (const [key, value] of Object.entries(extraEnv || {})) {
        if (value === undefined || value === null) continue;
        if (EXPLICIT_SECRET_ENVS.has(key.toUpperCase()) || SECRET_ENV_NAME_RE.test(key)) continue;
        clean[key] = String(value);
    }
    return clean;
}

export function validateSandboxFiles(files = {}) {
    if (!files || typeof files !== 'object' || Array.isArray(files)) {
        throw new Error('files must be a plain object mapping relative paths to string contents');
    }
    const entries = Object.entries(files);
    if (entries.length > MAX_FILES_COUNT) {
        throw new Error(`Sandbox files count (${entries.length}) exceeds maximum (${MAX_FILES_COUNT})`);
    }
    let totalBytes = 0;
    const normalized = {};
    for (const [rawRel, rawContent] of entries) {
        if (typeof rawRel !== 'string' || !rawRel.trim() || rawRel.includes('\0')) {
            throw new Error(`Invalid sandbox file path: ${String(rawRel)}`);
        }
        const cleanRel = rawRel.replace(/\\/g, '/').replace(/^\.\//, '');
        if (path.isAbsolute(cleanRel) || /^[a-zA-Z]:/.test(cleanRel) || cleanRel.startsWith('/')) {
            throw new Error(`Sandbox file path must be relative: ${rawRel}`);
        }
        const segments = cleanRel.split('/');
        if (segments.some(seg => !seg || seg === '.' || seg === '..')) {
            throw new Error(`Sandbox file path cannot traverse parent directories: ${rawRel}`);
        }
        if (segments[0] === '.git' || segments[0] === 'node_modules') {
            throw new Error(`Refusing to write directly into ${segments[0]}: ${rawRel}`);
        }
        const content = String(rawContent ?? '');
        totalBytes += Buffer.byteLength(content, 'utf8');
        if (totalBytes > MAX_TOTAL_FILE_BYTES) {
            throw new Error(`Sandbox files payload exceeds ${MAX_TOTAL_FILE_BYTES} bytes cap`);
        }
        normalized[cleanRel] = content;
    }
    return normalized;
}

export function assertSafeSandboxCommand(command) {
    const text = String(command || '').trim();
    if (!text) {
        throw new Error('Sandbox command must be a non-empty string');
    }
    if (CATASTROPHIC_CMD_RE.test(text)) {
        throw new Error('Command rejected by sandbox catastrophic-command guard');
    }
    return text;
}

async function killProcessTree(child) {
    if (!child?.pid) return;
    if (process.platform === 'win32') {
        await execFileAsync('taskkill', ['/PID', String(child.pid), '/T', '/F'], {
            windowsHide: true,
            timeout: 5000
        }).catch(() => {
            try { child.kill('SIGKILL'); } catch {}
        });
    } else {
        try { process.kill(-child.pid, 'SIGKILL'); } catch {}
        try { child.kill('SIGKILL'); } catch {}
    }
}

function runLocalProcess(command, { cwd, env, timeoutMs = 60_000 }) {
    return new Promise((resolve) => {
        const startedAt = Date.now();
        const child = spawn(command, [], {
            shell: true,
            cwd,
            env,
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe']
        });

        let stdout = '';
        let stderr = '';
        let timedOut = false;

        const timer = setTimeout(() => {
            timedOut = true;
            killProcessTree(child).catch(() => {});
        }, Math.max(1000, Number(timeoutMs) || 60_000));
        timer.unref?.();

        child.stdout?.on('data', (chunk) => {
            if (stdout.length < MAX_OUTPUT_CHARS) stdout += chunk.toString('utf8');
        });
        child.stderr?.on('data', (chunk) => {
            if (stderr.length < MAX_OUTPUT_CHARS) stderr += chunk.toString('utf8');
        });

        child.on('error', (err) => {
            clearTimeout(timer);
            resolve({
                success: false,
                exitCode: -1,
                code: -1,
                stdout: stdout.slice(0, MAX_OUTPUT_CHARS),
                stderr: (stderr + '\n' + err.message).trim().slice(0, MAX_OUTPUT_CHARS),
                timedOut,
                durationMs: Date.now() - startedAt
            });
        });

        child.on('close', (code) => {
            clearTimeout(timer);
            const exitCode = timedOut ? 124 : (code ?? -1);
            resolve({
                success: !timedOut && exitCode === 0,
                exitCode,
                code: exitCode,
                stdout: stdout.slice(0, MAX_OUTPUT_CHARS),
                stderr: timedOut
                    ? `${stderr}\nSandbox command timed out after ${timeoutMs}ms`.trim().slice(0, MAX_OUTPUT_CHARS)
                    : stderr.slice(0, MAX_OUTPUT_CHARS),
                timedOut,
                durationMs: Date.now() - startedAt
            });
        });
    });
}

function readDotEnvKey(name) {
    if (process.env[name]) return process.env[name];
    try {
        const envFile = path.join(process.cwd(), '.env');
        if (!existsSync(envFile)) return '';
        for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
            const match = line.match(/^\s*([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.*?)\s*$/);
            if (match && match[1] === name) {
                return match[2].replace(/^(["'])(.*)\1$/, '$2');
            }
        }
    } catch {}
    return '';
}

function getFreeLocalPort() {
    return new Promise((resolve, reject) => {
        const srv = net.createServer();
        srv.unref();
        srv.on('error', reject);
        srv.listen(0, '127.0.0.1', () => {
            const addr = srv.address();
            const port = typeof addr === 'object' && addr ? addr.port : 0;
            srv.close(() => resolve(port));
        });
    });
}

async function waitForHttpReady(url, waitReadyMs = 8000) {
    const deadline = Date.now() + Math.max(500, Number(waitReadyMs) || 8000);
    let lastErr = 'Server did not respond';
    while (Date.now() < deadline) {
        try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 1200);
            t.unref?.();
            const res = await fetch(url, { signal: ctrl.signal });
            clearTimeout(t);
            if (res.status < 500) {
                const body = await res.text();
                return { ready: true, status: res.status, body };
            }
            lastErr = `HTTP ${res.status}`;
        } catch (err) {
            lastErr = err.message;
        }
        await new Promise(r => setTimeout(r, 200));
    }
    return { ready: false, status: 0, error: lastErr };
}

function prepareEntryCommand({ command, code, language = 'js', files = {} }) {
    const mergedFiles = { ...files };
    let resolvedCommand = String(command || '').trim();
    if (!resolvedCommand && typeof code === 'string' && code.trim()) {
        const lang = String(language || 'js').toLowerCase();
        if (['python', 'py'].includes(lang)) {
            const entry = '__sandbox_entry.py';
            mergedFiles[entry] = code;
            resolvedCommand = `python ${entry}`;
        } else if (['mjs', 'esm', 'js', 'javascript', 'node'].includes(lang)) {
            const entry = '__sandbox_entry.mjs';
            mergedFiles[entry] = code;
            resolvedCommand = `node ${entry}`;
        } else {
            throw new Error(`Unsupported inline code language "${language}". Supply files + command instead.`);
        }
    }
    return {
        command: assertSafeSandboxCommand(resolvedCommand),
        files: validateSandboxFiles(mergedFiles)
    };
}

export class SandboxManager {
    constructor(max = null, options = {}) {
        this.max = max;
        this.repoRoot = path.resolve(options.repoRoot || process.cwd());
        this.containerMode = String(options.containerMode ?? process.env.MAX_SANDBOX_CONTAINER ?? 'auto').toLowerCase();
        this.remoteContainerMode = String(options.remoteContainerMode ?? process.env.MAX_SANDBOX_REMOTE_CONTAINER ?? 'auto').toLowerCase();
        this.defaultImage = options.defaultImage || process.env.MAX_SANDBOX_IMAGE || 'node:22-bookworm-slim';
        this.preferRemote = options.preferRemote ?? process.env.MAX_SANDBOX_PREFER_REMOTE === 'true';
        this.primeUrl = (options.primeUrl || readDotEnvKey('MAX_PRIME_URL') || 'http://192.168.1.254:3100').replace(/\/$/, '');
        this.primeApiKey = options.primeApiKey ?? readDotEnvKey('MAX_PRIME_API_KEY');
        this.somaRemoteRoot = options.somaRemoteRoot || null;
        this.fetchImpl = options.fetchImpl || fetch;
        this.execRunner = options.execRunner || ((cmd, args, opts) =>
            execFileAsync(cmd, args, { windowsHide: true, maxBuffer: 16 * 1024 * 1024, ...opts }));
        this.candidateSandboxFactory = options.candidateSandboxFactory || ((opts) => new CandidateSandbox({
            repoRoot: this.repoRoot,
            autoPrune: false,
            ...opts
        }));
        this.browserRenderFn = options.browserRenderFn || ((params) => BrowserTool.actions.renderPage(params));

        this._containerCache = { checkedAt: 0, runtime: null, version: null };
        this._remoteContainerCache = { checkedAt: 0, available: false, version: null };
    }

    async detectContainerRuntime(forceRefresh = false) {
        if (this.containerMode === 'false' || this.containerMode === 'off' || this.containerMode === 'disabled') {
            return { enabled: false, available: false, runtime: null, version: null, mode: this.containerMode };
        }
        const now = Date.now();
        if (!forceRefresh && this._containerCache.checkedAt && (now - this._containerCache.checkedAt < 60_000)) {
            return {
                enabled: true,
                available: Boolean(this._containerCache.runtime),
                runtime: this._containerCache.runtime,
                version: this._containerCache.version,
                mode: this.containerMode
            };
        }

        const candidates = [
            { bin: 'podman', args: ['--version'] },
            { bin: 'docker', args: ['info', '--format', '{{.ServerVersion}}'] }
        ];
        for (const cand of candidates) {
            try {
                const { stdout } = await this.execRunner(cand.bin, cand.args, { timeout: 3000 });
                const ver = String(stdout || '').trim();
                if (ver) {
                    this._containerCache = { checkedAt: now, runtime: cand.bin, version: ver.slice(0, 80) };
                    return { enabled: true, available: true, runtime: cand.bin, version: ver.slice(0, 80), mode: this.containerMode };
                }
            } catch {}
        }

        this._containerCache = { checkedAt: now, runtime: null, version: null };
        return { enabled: true, available: false, runtime: null, version: null, mode: this.containerMode };
    }

    async probeMachineA() {
        if (!this.primeUrl) {
            return { available: false, configured: false, url: null, reason: 'no_prime_url' };
        }
        try {
            const ctrl = new AbortController();
            const t = setTimeout(() => ctrl.abort(), 3000);
            t.unref?.();
            const res = await this.fetchImpl(`${this.primeUrl}/health`, { signal: ctrl.signal });
            clearTimeout(t);
            if (!res.ok) {
                return { available: false, configured: Boolean(this.primeApiKey), url: this.primeUrl, reason: `http_${res.status}` };
            }
            const data = await res.json().catch(() => ({}));
            return {
                available: data.status === 'healthy' || data.ready === true,
                configured: Boolean(this.primeApiKey),
                url: this.primeUrl,
                status: data.status || 'unknown'
            };
        } catch (err) {
            return { available: false, configured: Boolean(this.primeApiKey), url: this.primeUrl, reason: err.message };
        }
    }

    async probeRemoteContainer(forceRefresh = false) {
        if (['false', 'off', 'disabled'].includes(this.remoteContainerMode)) {
            return { enabled: false, available: false, runtime: null, version: null, url: this.primeUrl || null };
        }
        if (!this.primeUrl || !this.primeApiKey) {
            return { enabled: true, available: false, runtime: null, version: null, url: this.primeUrl || null, reason: 'unconfigured' };
        }
        const now = Date.now();
        if (!forceRefresh && this._remoteContainerCache.checkedAt && (now - this._remoteContainerCache.checkedAt < 60_000)) {
            return {
                enabled: true,
                available: this._remoteContainerCache.available,
                runtime: this._remoteContainerCache.available ? 'docker' : null,
                version: this._remoteContainerCache.version,
                defaultImage: this.defaultImage,
                url: this.primeUrl
            };
        }

        const marker = `__MAX_REMOTE_SBX_${crypto.randomBytes(6).toString('hex')}__`;
        const code = [
            `import { execFileSync } from 'node:child_process';`,
            `let ver = null;`,
            `try { ver = execFileSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', windowsHide: true, timeout: 4000 }).trim(); } catch {}`,
            `console.log(${JSON.stringify(marker)} + JSON.stringify({ available: Boolean(ver), version: ver || null }));`
        ].join('\n');

        const dispatched = await this._dispatchRemoteCode(code, marker, 10_000);
        const available = Boolean(dispatched.ok && dispatched.data?.available);
        const version = dispatched.data?.version || null;
        this._remoteContainerCache = { checkedAt: now, available, version };
        return {
            enabled: true,
            available,
            runtime: available ? 'docker' : null,
            version,
            defaultImage: this.defaultImage,
            url: this.primeUrl
        };
    }

    async getStatus({ refresh = false, probeRemoteDocker = false } = {}) {
        const [container, machineA] = await Promise.all([
            this.detectContainerRuntime(refresh),
            this.probeMachineA()
        ]);
        let remoteContainer = {
            enabled: !['false', 'off', 'disabled'].includes(this.remoteContainerMode),
            available: this._remoteContainerCache.available,
            runtime: this._remoteContainerCache.available ? 'docker' : null,
            version: this._remoteContainerCache.version,
            defaultImage: this.defaultImage,
            url: this.primeUrl || null
        };
        if ((refresh || probeRemoteDocker) && machineA.available && machineA.configured && remoteContainer.enabled) {
            remoteContainer = await this.probeRemoteContainer(true);
        }

        let recommendedBackend = 'worktree';
        if (container.available) recommendedBackend = 'container';
        else if (remoteContainer.available && this.preferRemote) recommendedBackend = 'remote_container';
        else if (this.preferRemote && machineA.available && machineA.configured) recommendedBackend = 'remote_machine_a';

        return {
            success: true,
            recommendedBackend,
            backends: {
                worktree: {
                    available: true,
                    idleRamMb: 0,
                    repoRoot: this.repoRoot
                },
                remote_machine_a: machineA,
                remote_container: remoteContainer,
                container: {
                    ...container,
                    defaultImage: this.defaultImage
                }
            }
        };
    }

    async resolveBackend(requested = 'auto', { useRepoWorktree = false } = {}) {
        const normalized = String(requested || 'auto').toLowerCase().trim();
        if (['worktree', 'local'].includes(normalized)) return 'worktree';
        if (['remote_machine_a', 'machine_a', 'remote'].includes(normalized)) return 'remote_machine_a';
        if (['remote_container', 'remote_docker', 'machine_a_container', 'machine_a_docker'].includes(normalized)) return 'remote_container';
        if (['container', 'docker', 'podman'].includes(normalized)) return 'container';

        // 'auto' selection
        const container = await this.detectContainerRuntime(false);
        if (container.available && !useRepoWorktree) return 'container';
        if (useRepoWorktree) return 'worktree';
        if (this.preferRemote) {
            const machineA = await this.probeMachineA();
            if (machineA.available && machineA.configured) {
                if (this.remoteContainerMode === 'true') return 'remote_container';
                return 'remote_machine_a';
            }
        }
        return 'worktree';
    }

    async _runWorktree({ command, files, useRepoWorktree = false, timeoutMs = 60_000 }) {
        const env = buildScrubbedEnv(process.env);
        if (useRepoWorktree) {
            const manager = this.candidateSandboxFactory();
            const sbx = await manager.create('sbx');
            try {
                const written = await manager.applyFiles(sbx, files);
                const execRes = await runLocalProcess(command, { cwd: sbx.dir, env, timeoutMs });
                let diffStat = '';
                try {
                    diffStat = (await manager._git(['diff', '--stat'], sbx.dir)).trim();
                } catch {}
                return {
                    ...execRes,
                    backend: 'worktree',
                    isolation: 'git_worktree',
                    filesWritten: written,
                    diffStat,
                    command,
                    cleanedUp: true
                };
            } finally {
                await manager.destroy(sbx).catch(() => {});
            }
        }

        const scratchDir = await fs.mkdtemp(path.join(os.tmpdir(), 'max-local-sbx-'));
        try {
            const written = [];
            for (const [rel, content] of Object.entries(files)) {
                const dest = assertContainedPath(scratchDir, rel);
                await fs.mkdir(path.dirname(dest), { recursive: true });
                await fs.writeFile(dest, content, 'utf8');
                written.push(rel);
            }
            const execRes = await runLocalProcess(command, { cwd: scratchDir, env, timeoutMs });
            return {
                ...execRes,
                backend: 'worktree',
                isolation: 'temp_dir',
                filesWritten: written,
                command,
                cleanedUp: true
            };
        } finally {
            await fs.rm(scratchDir, { recursive: true, force: true }).catch(() => {});
        }
    }

    async _runContainer({ command, files, image, allowNetwork = false, memoryLimit = '4g', cpus = '2', timeoutMs = 60_000 }) {
        const runtimeInfo = await this.detectContainerRuntime(false);
        if (!runtimeInfo.available || !runtimeInfo.runtime) {
            return {
                success: false,
                exitCode: -1,
                code: -1,
                backend: 'container',
                available: false,
                command,
                error: runtimeInfo.enabled === false
                    ? 'Container backend is disabled (MAX_SANDBOX_CONTAINER=false). Set MAX_SANDBOX_CONTAINER=auto or true on a Docker/Podman host.'
                    : 'No Linux container runtime (podman or docker) detected on this host. Use backend="worktree" or backend="remote_machine_a", or install Podman/Docker.'
            };
        }

        const hostDir = await fs.mkdtemp(path.join(os.tmpdir(), 'max-container-sbx-'));
        const containerName = `max-sbx-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
        const chosenImage = String(image || this.defaultImage).trim();
        const memFlag = /^\d+[mg]$/i.test(String(memoryLimit || '')) ? String(memoryLimit) : '4g';
        const cpuFlag = /^\d+(?:\.\d+)?$/.test(String(cpus || '')) ? String(cpus) : '2';

        try {
            const written = [];
            for (const [rel, content] of Object.entries(files)) {
                const dest = assertContainedPath(hostDir, rel);
                await fs.mkdir(path.dirname(dest), { recursive: true });
                await fs.writeFile(dest, content, 'utf8');
                written.push(rel);
            }

            const mountPath = hostDir.replace(/\\/g, '/');
            const args = [
                'run',
                '--rm',
                '--name', containerName,
                '--memory', memFlag,
                '--cpus', cpuFlag,
                '--pids-limit', '256',
                '--security-opt', 'no-new-privileges',
                '--network', allowNetwork ? 'bridge' : 'none',
                '-v', `${mountPath}:/workspace:rw`,
                '-w', '/workspace',
                chosenImage,
                'sh', '-lc', command
            ];

            const startedAt = Date.now();
            try {
                const { stdout = '', stderr = '' } = await this.execRunner(runtimeInfo.runtime, args, {
                    timeout: Math.max(2000, Number(timeoutMs) || 60_000),
                    env: buildScrubbedEnv(process.env)
                });
                return {
                    success: true,
                    exitCode: 0,
                    code: 0,
                    backend: 'container',
                    runtime: runtimeInfo.runtime,
                    image: chosenImage,
                    network: allowNetwork ? 'bridge' : 'none',
                    filesWritten: written,
                    stdout: String(stdout).slice(0, MAX_OUTPUT_CHARS),
                    stderr: String(stderr).slice(0, MAX_OUTPUT_CHARS),
                    durationMs: Date.now() - startedAt,
                    command,
                    cleanedUp: true
                };
            } catch (err) {
                // Ensure container is killed if timeout triggered
                if (err.killed || /timed out|ETIMEDOUT/i.test(err.message || '')) {
                    await this.execRunner(runtimeInfo.runtime, ['kill', containerName], { timeout: 4000 }).catch(() => {});
                }
                const exitCode = typeof err.code === 'number' ? err.code : 1;
                return {
                    success: false,
                    exitCode,
                    code: exitCode,
                    backend: 'container',
                    runtime: runtimeInfo.runtime,
                    image: chosenImage,
                    network: allowNetwork ? 'bridge' : 'none',
                    filesWritten: written,
                    stdout: String(err.stdout || '').slice(0, MAX_OUTPUT_CHARS),
                    stderr: String(err.stderr || err.message || '').slice(0, MAX_OUTPUT_CHARS),
                    error: String(err.stderr || err.message || 'Container command failed').trim().slice(0, 2000),
                    durationMs: Date.now() - startedAt,
                    command,
                    cleanedUp: true
                };
            }
        } finally {
            await fs.rm(hostDir, { recursive: true, force: true }).catch(() => {});
        }
    }

    async _runRemoteMachineA({ command, files, timeoutMs = 60_000 }) {
        if (!this.primeUrl || !this.primeApiKey) {
            return {
                success: false,
                exitCode: -1,
                code: -1,
                backend: 'remote_machine_a',
                command,
                error: 'Machine A credentials missing (MAX_PRIME_URL / MAX_PRIME_API_KEY not configured)'
            };
        }

        const marker = `__MAX_REMOTE_SBX_${crypto.randomBytes(6).toString('hex')}__`;
        const payloadJson = JSON.stringify({
            command,
            files,
            timeoutMs: Math.max(2000, Math.min(300_000, Number(timeoutMs) || 60_000)),
            marker
        });

        // Self-cleaning isolated temp-dir harness executed on Machine A via ESM coderunner
        const remoteHarnessCode = [
            `import fs from 'node:fs';`,
            `import path from 'node:path';`,
            `import os from 'node:os';`,
            `import { spawn, execFileSync } from 'node:child_process';`,
            `const cfg = ${payloadJson};`,
            `const secretRe = /(?:_KEY|_TOKEN|_SECRET|_PASSWORD|_WEBHOOK|_CREDENTIAL|DATABASE_URL|PRIVATE_KEY|COOKIE|SESSION_SECRET)$/i;`,
            `const explicit = new Set(['DEEPSEEK_API_KEY','OPENAI_API_KEY','ANTHROPIC_API_KEY','GEMINI_API_KEY','DISCORD_BOT_TOKEN','MAX_PRIME_API_KEY','MAX_API_KEY','MAX_CLUSTER_SECRET','SOMA_API_KEY','BRAVE_SEARCH_API_KEY','GITHUB_TOKEN']);`,
            `const cleanEnv = {};`,
            `for (const [k, v] of Object.entries(process.env)) { if (v != null && !explicit.has(k.toUpperCase()) && !secretRe.test(k)) cleanEnv[k] = String(v); }`,
            `const nodeBin = path.dirname(process.execPath); const pk = Object.keys(cleanEnv).find(k => k.toUpperCase() === 'PATH') || 'PATH'; cleanEnv[pk] = cleanEnv[pk] ? (nodeBin + path.delimiter + cleanEnv[pk]) : nodeBin;`,
            `cleanEnv.CI = 'true'; cleanEnv.FORCE_COLOR = '0'; cleanEnv.MAX_SANDBOX = '1';`,
            `const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-remote-sbx-'));`,
            `const startedAt = Date.now();`,
            `try {`,
            `  for (const [rel, content] of Object.entries(cfg.files || {})) {`,
            `    const dest = path.resolve(dir, rel);`,
            `    const checkRel = path.relative(dir, dest);`,
            `    if (checkRel.startsWith('..') || path.isAbsolute(checkRel)) throw new Error('Path escape blocked');`,
            `    fs.mkdirSync(path.dirname(dest), { recursive: true });`,
            `    fs.writeFileSync(dest, String(content), 'utf8');`,
            `  }`,
            `  const isWin = process.platform === 'win32';`,
            `  const out = await new Promise((resolve) => {`,
            `    const child = spawn(cfg.command, [], { shell: true, cwd: dir, env: cleanEnv, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });`,
            `    let stdout = ''; let stderr = ''; let timedOut = false;`,
            `    const timer = setTimeout(() => { timedOut = true; try { if (isWin) execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); else child.kill('SIGKILL'); } catch {} }, cfg.timeoutMs);`,
            `    child.stdout.on('data', d => { if (stdout.length < 32000) stdout += d.toString('utf8'); });`,
            `    child.stderr.on('data', d => { if (stderr.length < 32000) stderr += d.toString('utf8'); });`,
            `    child.on('close', code => { clearTimeout(timer); resolve({ exitCode: timedOut ? 124 : (code ?? -1), stdout, stderr, timedOut }); });`,
            `    child.on('error', err => { clearTimeout(timer); resolve({ exitCode: -1, stdout, stderr: stderr + '\\n' + err.message, timedOut }); });`,
            `  });`,
            `  const clip = (s, n) => s.length <= n ? s : (s.slice(0, Math.floor(n / 2)) + '\\n...[truncated]...\\n' + s.slice(-Math.floor(n / 2)));`,
            `  out.stdout = clip(out.stdout, 3200); out.stderr = clip(out.stderr, 2000);`,
            `  console.log(cfg.marker + JSON.stringify({ ...out, host: os.hostname(), cpuCores: os.cpus().length, totalMemoryGb: Math.round(os.totalmem() / 1073741824), durationMs: Date.now() - startedAt, cleanedUp: true }));`,
            `} finally {`,
            `  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}`,
            `}`
        ].join('\n');

        const dispatched = await this._dispatchRemoteCode(remoteHarnessCode, marker, timeoutMs);
        if (!dispatched.ok) {
            return {
                success: false,
                exitCode: dispatched.exitCode ?? -1,
                code: dispatched.exitCode ?? -1,
                backend: 'remote_machine_a',
                command,
                ...(dispatched.stdout ? { stdout: dispatched.stdout } : {}),
                ...(dispatched.stderr ? { stderr: dispatched.stderr } : {}),
                error: dispatched.error
            };
        }

        const parsed = dispatched.data;
        const ok = !parsed.timedOut && parsed.exitCode === 0;
        return {
            success: ok,
            exitCode: parsed.exitCode,
            code: parsed.exitCode,
            backend: 'remote_machine_a',
            host: parsed.host,
            cpuCores: parsed.cpuCores,
            totalMemoryGb: parsed.totalMemoryGb,
            filesWritten: Object.keys(files),
            stdout: String(parsed.stdout || '').slice(0, MAX_OUTPUT_CHARS),
            stderr: String(parsed.stderr || '').slice(0, MAX_OUTPUT_CHARS),
            ...(ok ? {} : { error: String(parsed.stderr || `Exited with code ${parsed.exitCode}`).trim().slice(0, 2000) }),
            timedOut: Boolean(parsed.timedOut),
            durationMs: parsed.durationMs,
            command,
            cleanedUp: Boolean(parsed.cleanedUp)
        };
    }

    async _dispatchRemoteCode(remoteCode, marker, timeoutMs = 60_000) {
        if (!this.primeUrl || !this.primeApiKey) {
            return {
                ok: false,
                exitCode: -1,
                error: 'Machine A credentials missing (MAX_PRIME_URL / MAX_PRIME_API_KEY not configured)'
            };
        }
        try {
            const ctrl = new AbortController();
            const httpTimeout = setTimeout(() => ctrl.abort(), Math.max(10_000, Number(timeoutMs || 60_000) + 12_000));
            httpTimeout.unref?.();
            const res = await this.fetchImpl(`${this.primeUrl}/api/command`, {
                method: 'POST',
                headers: {
                    'Authorization': `Bearer ${this.primeApiKey}`,
                    'Content-Type': 'application/json',
                    'X-Max-Node-Id': this.max?.nodeId || 'machine_b'
                },
                body: JSON.stringify({
                    tool: 'coderunner',
                    action_name: 'run',
                    params: {
                        language: 'js',
                        code: remoteCode,
                        timeoutMs: Math.max(5000, Number(timeoutMs || 60_000) + 8000)
                    }
                }),
                signal: ctrl.signal
            });
            clearTimeout(httpTimeout);

            if (!res.ok) {
                return { ok: false, exitCode: -1, error: `Machine A HTTP ${res.status}` };
            }

            const body = await res.json();
            const rawStdout = String(body.stdout || body.output || '');
            const markerIdx = rawStdout.lastIndexOf(marker);
            if (markerIdx === -1) {
                return {
                    ok: false,
                    exitCode: body.code ?? -1,
                    stdout: rawStdout.slice(0, MAX_OUTPUT_CHARS),
                    stderr: String(body.stderr || body.error || '').slice(0, MAX_OUTPUT_CHARS),
                    error: body.error || body.stderr || 'Machine A sandbox did not return structured receipt'
                };
            }

            const data = JSON.parse(rawStdout.slice(markerIdx + marker.length).trim());
            return { ok: true, data };
        } catch (err) {
            return { ok: false, exitCode: -1, error: `Machine A dispatch failed: ${err.message}` };
        }
    }

    async _runRemoteContainer({ command, files, image, allowNetwork = false, memoryLimit = '4g', cpus = '4', timeoutMs = 90_000 }) {
        if (['false', 'off', 'disabled'].includes(this.remoteContainerMode)) {
            return {
                success: false,
                exitCode: -1,
                code: -1,
                backend: 'remote_container',
                available: false,
                command,
                error: 'Remote container backend is disabled (MAX_SANDBOX_REMOTE_CONTAINER=false).'
            };
        }

        const marker = `__MAX_REMOTE_SBX_${crypto.randomBytes(6).toString('hex')}__`;
        const chosenImage = String(image || this.defaultImage).trim();
        const memFlag = /^\d+[mg]$/i.test(String(memoryLimit || '')) ? String(memoryLimit) : '4g';
        const cpuFlag = /^\d+(?:\.\d+)?$/.test(String(cpus || '')) ? String(cpus) : '4';
        const containerName = `max-rsbx-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;

        const payloadJson = JSON.stringify({
            command,
            files,
            chosenImage,
            memFlag,
            cpuFlag,
            allowNetwork: Boolean(allowNetwork),
            containerName,
            timeoutMs: Math.max(3000, Math.min(300_000, Number(timeoutMs) || 90_000)),
            marker
        });

        const remoteDockerCode = [
            `import fs from 'node:fs';`,
            `import path from 'node:path';`,
            `import os from 'node:os';`,
            `import { spawn, execFileSync } from 'node:child_process';`,
            `const cfg = ${payloadJson};`,
            `const checkDocker = () => { try { return execFileSync('docker', ['info', '--format', '{{.ServerVersion}}'], { encoding: 'utf8', windowsHide: true, timeout: 4000 }).trim(); } catch { return ''; } };`,
            `let dockerVer = checkDocker();`,
            `if (!dockerVer && fs.existsSync('C:/Program Files/Docker/Docker/Docker Desktop.exe')) {`,
            `  try { const dd = spawn('C:/Program Files/Docker/Docker/Docker Desktop.exe', [], { detached: true, stdio: 'ignore', windowsHide: true }); dd.unref(); } catch {}`,
            `  const deadline = Date.now() + 25000;`,
            `  while (Date.now() < deadline && !dockerVer) { await new Promise(r => setTimeout(r, 1500)); dockerVer = checkDocker(); }`,
            `}`,
            `if (!dockerVer) {`,
            `  console.log(cfg.marker + JSON.stringify({ available: false, exitCode: -1, stderr: 'Docker daemon unavailable on Machine A', host: os.hostname(), cleanedUp: true }));`,
            `  process.exit(0);`,
            `}`,
            `const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-rcontainer-'));`,
            `const startedAt = Date.now();`,
            `try {`,
            `  for (const [rel, content] of Object.entries(cfg.files || {})) {`,
            `    const dest = path.resolve(dir, rel);`,
            `    const checkRel = path.relative(dir, dest);`,
            `    if (checkRel.startsWith('..') || path.isAbsolute(checkRel)) throw new Error('Path escape blocked');`,
            `    fs.mkdirSync(path.dirname(dest), { recursive: true });`,
            `    fs.writeFileSync(dest, String(content), 'utf8');`,
            `  }`,
            `  const mountArg = dir.replace(/\\\\/g, '/') + ':/workspace:rw';`,
            `  const dockerArgs = ['run', '--rm', '--name', cfg.containerName, '--memory', cfg.memFlag, '--cpus', cfg.cpuFlag, '--pids-limit', '256', '--security-opt', 'no-new-privileges', '--network', cfg.allowNetwork ? 'bridge' : 'none', '-v', mountArg, '-w', '/workspace', cfg.chosenImage, 'sh', '-lc', cfg.command];`,
            `  const out = await new Promise((resolve) => {`,
            `    const child = spawn('docker', dockerArgs, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });`,
            `    let stdout = ''; let stderr = ''; let timedOut = false;`,
            `    const timer = setTimeout(() => { timedOut = true; try { execFileSync('docker', ['kill', cfg.containerName], { windowsHide: true, timeout: 4000 }); } catch {} try { child.kill('SIGKILL'); } catch {} }, cfg.timeoutMs);`,
            `    child.stdout.on('data', d => { if (stdout.length < 32000) stdout += d.toString('utf8'); });`,
            `    child.stderr.on('data', d => { if (stderr.length < 32000) stderr += d.toString('utf8'); });`,
            `    child.on('close', code => { clearTimeout(timer); resolve({ exitCode: timedOut ? 124 : (code ?? -1), stdout, stderr, timedOut }); });`,
            `    child.on('error', err => { clearTimeout(timer); resolve({ exitCode: -1, stdout, stderr: stderr + '\\n' + err.message, timedOut }); });`,
            `  });`,
            `  const clip = (s, n) => s.length <= n ? s : (s.slice(0, Math.floor(n / 2)) + '\\n...[truncated]...\\n' + s.slice(-Math.floor(n / 2)));`,
            `  out.stdout = clip(out.stdout, 3200); out.stderr = clip(out.stderr, 2000);`,
            `  console.log(cfg.marker + JSON.stringify({ available: true, dockerVersion: dockerVer, ...out, host: os.hostname(), cpuCores: os.cpus().length, durationMs: Date.now() - startedAt, cleanedUp: true }));`,
            `} finally {`,
            `  try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}`,
            `}`
        ].join('\n');

        const dispatched = await this._dispatchRemoteCode(remoteDockerCode, marker, Number(timeoutMs || 90_000) + 25_000);
        if (!dispatched.ok) {
            return {
                success: false,
                exitCode: dispatched.exitCode ?? -1,
                code: dispatched.exitCode ?? -1,
                backend: 'remote_container',
                command,
                error: dispatched.error
            };
        }

        const parsed = dispatched.data;
        if (parsed.available === false) {
            return {
                success: false,
                exitCode: -1,
                code: -1,
                backend: 'remote_container',
                available: false,
                host: parsed.host || null,
                command,
                error: parsed.stderr || 'Docker daemon is not available on Machine A'
            };
        }

        this._remoteContainerCache = {
            checkedAt: Date.now(),
            available: true,
            version: parsed.dockerVersion || null
        };

        const ok = !parsed.timedOut && parsed.exitCode === 0;
        return {
            success: ok,
            exitCode: parsed.exitCode,
            code: parsed.exitCode,
            backend: 'remote_container',
            runtime: 'docker',
            dockerVersion: parsed.dockerVersion || null,
            image: chosenImage,
            network: allowNetwork ? 'bridge' : 'none',
            host: parsed.host,
            cpuCores: parsed.cpuCores,
            filesWritten: Object.keys(files),
            stdout: String(parsed.stdout || '').slice(0, MAX_OUTPUT_CHARS),
            stderr: String(parsed.stderr || '').slice(0, MAX_OUTPUT_CHARS),
            ...(ok ? {} : { error: String(parsed.stderr || `Container exited with code ${parsed.exitCode}`).trim().slice(0, 2000) }),
            timedOut: Boolean(parsed.timedOut),
            durationMs: parsed.durationMs,
            command,
            cleanedUp: Boolean(parsed.cleanedUp)
        };
    }

    async run(params = {}) {
        try {
            const { command, files } = prepareEntryCommand(params);
            const useRepoWorktree = Boolean(params.useRepoWorktree);
            const backend = await this.resolveBackend(params.backend || 'auto', { useRepoWorktree });
            const timeoutMs = Math.max(1000, Math.min(300_000, Number(params.timeoutMs) || 60_000));

            if (backend === 'container') {
                return await this._runContainer({
                    command,
                    files,
                    image: params.image,
                    allowNetwork: Boolean(params.allowNetwork),
                    memoryLimit: params.memoryLimit,
                    cpus: params.cpus,
                    timeoutMs
                });
            }
            if (backend === 'remote_container') {
                return await this._runRemoteContainer({
                    command,
                    files,
                    image: params.image,
                    allowNetwork: Boolean(params.allowNetwork),
                    memoryLimit: params.memoryLimit,
                    cpus: params.cpus,
                    timeoutMs
                });
            }
            if (backend === 'remote_machine_a') {
                return await this._runRemoteMachineA({ command, files, timeoutMs });
            }
            return await this._runWorktree({ command, files, useRepoWorktree, timeoutMs });
        } catch (err) {
            return { success: false, exitCode: -1, code: -1, error: err.message };
        }
    }

    async verifyRepo(params = {}) {
        try {
            const files = validateSandboxFiles(params.files || {});
            const command = assertSafeSandboxCommand(params.command || 'node --check core/MAX.js');
            const timeoutMs = Math.max(2000, Math.min(300_000, Number(params.timeoutMs) || 120_000));
            return await this._runWorktree({
                command,
                files,
                useRepoWorktree: true,
                timeoutMs
            });
        } catch (err) {
            return { success: false, exitCode: -1, code: -1, error: err.message };
        }
    }

    async inspectSoma(params = {}) {
        try {
            const relFile = params.filePath ? String(params.filePath).replace(/\\/g, '/').replace(/^\.\//, '') : null;
            if (relFile) {
                if (path.isAbsolute(relFile) || /^[a-zA-Z]:/.test(relFile) || relFile.split('/').some(s => !s || s === '..' || s === '.')) {
                    return { success: false, error: `Invalid SOMA relative path: ${params.filePath}` };
                }
                const base = path.basename(relFile);
                if (/^(?:\.env|.*(?:api[-_]?key|secret|credential|private[-_]?key|token).*)/i.test(base) && !/\.(?:js|mjs|cjs|ts|md)$/i.test(base)) {
                    return { success: false, error: `Refusing to read sensitive SOMA config/secret file: ${relFile}` };
                }
            }

            if (relFile) {
                const reqStart = Math.max(1, Number(params.startLine) || 1);
                const reqEnd = Math.max(reqStart, Math.min(reqStart + 799, Number(params.endLine) || (reqStart + 199)));
                const pageLines = 70;
                const chunks = [];
                let totalLines = 0;
                let curStart = reqStart;

                while (curStart <= reqEnd) {
                    const curEnd = Math.min(reqEnd, curStart + pageLines - 1);
                    const marker = `__MAX_REMOTE_SBX_${crypto.randomBytes(6).toString('hex')}__`;
                    const cfgJson = JSON.stringify({
                        somaRootOverride: this.somaRemoteRoot,
                        filePath: relFile,
                        startLine: curStart,
                        endLine: curEnd,
                        marker
                    });
                    const readCode = [
                        `import fs from 'node:fs';`,
                        `import path from 'node:path';`,
                        `const cfg = ${cfgJson};`,
                        `const somaRoot = path.resolve(cfg.somaRootOverride || path.resolve(process.cwd(), '..', 'SOMA'));`,
                        `if (!fs.existsSync(somaRoot)) { console.log(cfg.marker + JSON.stringify({ ok: false, error: 'SOMA root not found at ' + somaRoot })); process.exit(0); }`,
                        `const full = path.resolve(somaRoot, cfg.filePath);`,
                        `const r = path.relative(somaRoot, full);`,
                        `if (r.startsWith('..') || path.isAbsolute(r)) { console.log(cfg.marker + JSON.stringify({ ok: false, error: 'Path escape blocked' })); process.exit(0); }`,
                        `if (!fs.existsSync(full) || !fs.statSync(full).isFile()) { console.log(cfg.marker + JSON.stringify({ ok: false, error: 'File not found: ' + cfg.filePath })); process.exit(0); }`,
                        `const lines = fs.readFileSync(full, 'utf8').split(/\\r?\\n/);`,
                        `const slice = lines.slice(cfg.startLine - 1, cfg.endLine).join('\\n').slice(0, 5200);`,
                        `console.log(cfg.marker + JSON.stringify({ ok: true, mode: 'read', filePath: cfg.filePath, totalLines: lines.length, startLine: cfg.startLine, endLine: Math.min(lines.length, cfg.endLine), content: slice }));`
                    ].join('\n');

                    const dispatched = await this._dispatchRemoteCode(readCode, marker, 15_000);
                    if (!dispatched.ok) return { success: false, error: dispatched.error };
                    if (!dispatched.data?.ok) return { success: false, error: dispatched.data?.error || 'inspect_soma read failed' };
                    totalLines = dispatched.data.totalLines;
                    chunks.push(dispatched.data.content || '');
                    if (curEnd >= totalLines) break;
                    curStart = curEnd + 1;
                }

                return {
                    success: true,
                    backend: 'remote_machine_a',
                    ok: true,
                    mode: 'read',
                    filePath: relFile,
                    totalLines,
                    startLine: reqStart,
                    endLine: Math.min(totalLines, reqEnd),
                    content: chunks.join('\n')
                };
            }

            const marker = `__MAX_REMOTE_SBX_${crypto.randomBytes(6).toString('hex')}__`;
            const cfgJson = JSON.stringify({
                somaRootOverride: this.somaRemoteRoot,
                pattern: params.pattern ? String(params.pattern).slice(0, 200) : null,
                dir: String(params.dir || 'arbiters').replace(/\\/g, '/').replace(/^\.\//, ''),
                marker
            });

            const code = [
                `import fs from 'node:fs';`,
                `import path from 'node:path';`,
                `const cfg = ${cfgJson};`,
                `const somaRoot = path.resolve(cfg.somaRootOverride || path.resolve(process.cwd(), '..', 'SOMA'));`,
                `if (!fs.existsSync(somaRoot)) { console.log(cfg.marker + JSON.stringify({ ok: false, error: 'SOMA root not found at ' + somaRoot })); process.exit(0); }`,
                `const targetDir = path.resolve(somaRoot, cfg.dir);`,
                `const r = path.relative(somaRoot, targetDir);`,
                `if (r.startsWith('..') || path.isAbsolute(r)) { console.log(cfg.marker + JSON.stringify({ ok: false, error: 'Path escape blocked' })); process.exit(0); }`,
                `if (!fs.existsSync(targetDir)) { console.log(cfg.marker + JSON.stringify({ ok: false, error: 'Directory not found: ' + cfg.dir })); process.exit(0); }`,
                `const matches = []; const filesListed = [];`,
                `const walk = (d) => {`,
                `  for (const ent of fs.readdirSync(d, { withFileTypes: true })) {`,
                `    if (['node_modules', '.git', 'graphify-out', 'dist', 'build', 'coverage'].includes(ent.name) || ent.name.startsWith('.env')) continue;`,
                `    const fp = path.join(d, ent.name);`,
                `    const rel = path.relative(somaRoot, fp).replace(/\\\\/g, '/');`,
                `    if (ent.isDirectory()) { if (filesListed.length < 400) walk(fp); }`,
                `    else if (/\\.(?:js|mjs|cjs|ts|json)$/i.test(ent.name)) {`,
                `      filesListed.push(rel);`,
                `      if (cfg.pattern && matches.length < 20) {`,
                `        const txt = fs.readFileSync(fp, 'utf8');`,
                `        const needle = cfg.pattern.toLowerCase();`,
                `        txt.split(/\\r?\\n/).forEach((ln, idx) => { if (matches.length < 20 && ln.toLowerCase().includes(needle)) matches.push({ file: rel, line: idx + 1, text: ln.trim().slice(0, 100) }); });`,
                `      }`,
                `    }`,
                `  }`,
                `};`,
                `walk(targetDir);`,
                `const filteredFiles = cfg.pattern ? [...new Set(matches.map(m => m.file))] : filesListed.slice(0, 35);`,
                `console.log(cfg.marker + JSON.stringify({ ok: true, mode: cfg.pattern ? 'grep' : 'list', dir: cfg.dir, totalFiles: filesListed.length, files: filteredFiles, matches }));`
            ].join('\n');

            const dispatched = await this._dispatchRemoteCode(code, marker, 20_000);
            if (!dispatched.ok) {
                return { success: false, error: dispatched.error };
            }
            if (!dispatched.data?.ok) {
                return { success: false, error: dispatched.data?.error || 'inspect_soma failed' };
            }
            return { success: true, backend: 'remote_machine_a', ...dispatched.data };
        } catch (err) {
            return { success: false, error: err.message };
        }
    }

    async verifySoma(params = {}) {
        try {
            const files = validateSandboxFiles(params.files || {});
            if (Object.keys(files).length === 0) {
                return { success: false, exitCode: -1, code: -1, error: 'verify_soma requires at least one candidate file in files' };
            }
            const extraCommand = params.command ? assertSafeSandboxCommand(params.command) : '';
            const timeoutMs = Math.max(3000, Math.min(300_000, Number(params.timeoutMs) || 90_000));
            const includeDirs = Array.isArray(params.includeDirs)
                ? params.includeDirs.map(d => String(d).replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')).filter(Boolean).slice(0, 8)
                : ['core'];

            const marker = `__MAX_REMOTE_SBX_${crypto.randomBytes(6).toString('hex')}__`;
            const cfgJson = JSON.stringify({
                somaRootOverride: this.somaRemoteRoot,
                files,
                includeDirs,
                extraCommand,
                timeoutMs,
                marker
            });

            const code = [
                `import fs from 'node:fs';`,
                `import path from 'node:path';`,
                `import os from 'node:os';`,
                `import { spawn, execFileSync } from 'node:child_process';`,
                `const cfg = ${cfgJson};`,
                `const somaRoot = path.resolve(cfg.somaRootOverride || path.resolve(process.cwd(), '..', 'SOMA'));`,
                `if (!fs.existsSync(somaRoot)) { console.log(cfg.marker + JSON.stringify({ ok: false, error: 'SOMA root not found at ' + somaRoot })); process.exit(0); }`,
                `const sbxDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-soma-sbx-'));`,
                `const createdLinks = [];`,
                `const startedAt = Date.now();`,
                `const copyDirSafe = (srcDir, destDir) => {`,
                `  if (!fs.existsSync(srcDir)) return;`,
                `  fs.mkdirSync(destDir, { recursive: true });`,
                `  for (const ent of fs.readdirSync(srcDir, { withFileTypes: true })) {`,
                `    if (['node_modules', '.git', '.soma', 'logs', 'data', 'graphify-out', 'dist', 'build', 'coverage', 'backup-unused'].includes(ent.name) || ent.name.endsWith('.db')) continue;`,
                `    const s = path.join(srcDir, ent.name); const d = path.join(destDir, ent.name);`,
                `    try {`,
                `      if (ent.isDirectory()) copyDirSafe(s, d);`,
                `      else { const st = fs.statSync(s); if (st.isFile() && st.size < 2 * 1024 * 1024) fs.writeFileSync(d, fs.readFileSync(s)); }`,
                `    } catch {}`,
                `  }`,
                `};`,
                `try {`,
                `  if (fs.existsSync(path.join(somaRoot, 'package.json'))) fs.copyFileSync(path.join(somaRoot, 'package.json'), path.join(sbxDir, 'package.json'));`,
                `  const dirsToCopy = new Set();`,
                `  for (const rel of Object.keys(cfg.files)) { const top = rel.split('/')[0]; if (top && top !== rel) dirsToCopy.add(top); }`,
                `  for (const d of dirsToCopy) {`,
                `    const clean = d.replace(/\\.\\./g, '');`,
                `    if (clean && clean !== 'node_modules') copyDirSafe(path.join(somaRoot, clean), path.join(sbxDir, clean));`,
                `  }`,
                `  for (const ent of fs.readdirSync(somaRoot, { withFileTypes: true })) {`,
                `    if (!ent.isDirectory() && !ent.isSymbolicLink()) continue;`,
                `    if (['.git', '.soma', 'logs', 'data'].includes(ent.name) || dirsToCopy.has(ent.name)) continue;`,
                `    const srcSub = path.join(somaRoot, ent.name);`,
                `    const linkTarget = path.join(sbxDir, ent.name);`,
                `    try { if (fs.statSync(srcSub).isDirectory() && !fs.existsSync(linkTarget)) { fs.symlinkSync(srcSub, linkTarget, process.platform === 'win32' ? 'junction' : 'dir'); createdLinks.push(linkTarget); } } catch {}`,
                `  }`,
                `  const lineDeltas = []; const syntaxChecks = [];`,
                `  for (const [rel, content] of Object.entries(cfg.files)) {`,
                `    const origPath = path.resolve(somaRoot, rel);`,
                `    const origLines = fs.existsSync(origPath) ? fs.readFileSync(origPath, 'utf8').split(/\\r?\\n/).filter(l => l.trim()).length : 0;`,
                `    const candLines = String(content).split(/\\r?\\n/).filter(l => l.trim()).length;`,
                `    const dropPct = origLines > 0 ? Number((((origLines - candLines) / origLines) * 100).toFixed(2)) : 0;`,
                `    lineDeltas.push({ file: rel, origNonEmptyLines: origLines, candNonEmptyLines: candLines, dropPct, truncationSuspected: origLines >= 20 && dropPct > 15 });`,
                `    const dest = path.resolve(sbxDir, rel);`,
                `    fs.mkdirSync(path.dirname(dest), { recursive: true });`,
                `    fs.writeFileSync(dest, String(content), 'utf8');`,
                `    if (/\\.(?:js|mjs|cjs)$/i.test(rel)) {`,
                `      try { execFileSync(process.execPath, ['--check', dest], { encoding: 'utf8', windowsHide: true, timeout: 10000 }); syntaxChecks.push({ file: rel, passed: true }); }`,
                `      catch (e) { syntaxChecks.push({ file: rel, passed: false, error: (e.stderr || e.message).toString().trim().slice(0, 600) }); }`,
                `    }`,
                `  }`,
                `  const syntaxFailed = syntaxChecks.find(c => !c.passed);`,
                `  const truncated = lineDeltas.find(d => d.truncationSuspected);`,
                `  if (syntaxFailed || truncated) {`,
                `    console.log(cfg.marker + JSON.stringify({ ok: true, passed: false, exitCode: 1, syntaxChecks, lineDeltas, stdout: '', stderr: syntaxFailed ? ('Syntax error in ' + syntaxFailed.file + ': ' + syntaxFailed.error) : ('Anti-truncation guard triggered on ' + truncated.file + ' (' + truncated.dropPct + '% drop)'), durationMs: Date.now() - startedAt, cleanedUp: true }));`,
                `    process.exit(0);`,
                `  }`,
                `  let cmdOut = { exitCode: 0, stdout: 'Syntax & anti-truncation checks passed', stderr: '', timedOut: false };`,
                `  if (cfg.extraCommand) {`,
                `    const secretRe = /(?:_KEY|_TOKEN|_SECRET|_PASSWORD|_WEBHOOK|_CREDENTIAL|DATABASE_URL|PRIVATE_KEY|COOKIE|SESSION_SECRET)$/i;`,
                `    const cleanEnv = {};`,
                `    for (const [k, v] of Object.entries(process.env)) { if (v != null && !secretRe.test(k)) cleanEnv[k] = String(v); }`,
                `    const nodeBin = path.dirname(process.execPath); const pk = Object.keys(cleanEnv).find(k => k.toUpperCase() === 'PATH') || 'PATH'; cleanEnv[pk] = cleanEnv[pk] ? (nodeBin + path.delimiter + cleanEnv[pk]) : nodeBin;`,
                `    cleanEnv.CI = 'true'; cleanEnv.MAX_SANDBOX = '1';`,
                `    cmdOut = await new Promise((resolve) => {`,
                `      const child = spawn(cfg.extraCommand, [], { shell: true, cwd: sbxDir, env: cleanEnv, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });`,
                `      let stdout = ''; let stderr = ''; let timedOut = false;`,
                `      const timer = setTimeout(() => { timedOut = true; try { if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true }); else child.kill('SIGKILL'); } catch {} }, cfg.timeoutMs);`,
                `      child.stdout.on('data', d => { if (stdout.length < 32000) stdout += d.toString('utf8'); });`,
                `      child.stderr.on('data', d => { if (stderr.length < 32000) stderr += d.toString('utf8'); });`,
                `      child.on('close', c => { clearTimeout(timer); resolve({ exitCode: timedOut ? 124 : (c ?? -1), stdout, stderr, timedOut }); });`,
                `      child.on('error', err => { clearTimeout(timer); resolve({ exitCode: -1, stdout, stderr: stderr + '\\n' + err.message, timedOut }); });`,
                `    });`,
                `  }`,
                `  const clip = (s, n) => s.length <= n ? s : (s.slice(0, Math.floor(n / 2)) + '\\n...[truncated]...\\n' + s.slice(-Math.floor(n / 2)));`,
                `  cmdOut.stdout = clip(cmdOut.stdout || '', 2800); cmdOut.stderr = clip(cmdOut.stderr || '', 1600);`,
                `  console.log(cfg.marker + JSON.stringify({ ok: true, passed: !cmdOut.timedOut && cmdOut.exitCode === 0, ...cmdOut, syntaxChecks, lineDeltas, host: os.hostname(), durationMs: Date.now() - startedAt, cleanedUp: true }));`,
                `} finally {`,
                `  for (const lnk of createdLinks) { try { if (fs.existsSync(lnk) && fs.lstatSync(lnk).isSymbolicLink()) fs.unlinkSync(lnk); } catch {} }`,
                `  try { fs.rmSync(sbxDir, { recursive: true, force: true }); } catch {}`,
                `}`
            ].join('\n');

            const dispatched = await this._dispatchRemoteCode(code, marker, timeoutMs + 15_000);
            if (!dispatched.ok) {
                return { success: false, exitCode: -1, code: -1, error: dispatched.error };
            }
            const parsed = dispatched.data;
            if (!parsed.ok) {
                return { success: false, exitCode: -1, code: -1, error: parsed.error || 'verify_soma failed' };
            }
            const ok = Boolean(parsed.passed);
            return {
                success: ok,
                exitCode: parsed.exitCode ?? (ok ? 0 : 1),
                code: parsed.exitCode ?? (ok ? 0 : 1),
                backend: 'remote_machine_a',
                isolation: 'soma_staging_sandbox',
                host: parsed.host || null,
                filesWritten: Object.keys(files),
                syntaxChecks: parsed.syntaxChecks || [],
                lineDeltas: parsed.lineDeltas || [],
                stdout: String(parsed.stdout || '').slice(0, MAX_OUTPUT_CHARS),
                stderr: String(parsed.stderr || '').slice(0, MAX_OUTPUT_CHARS),
                ...(ok ? {} : { error: String(parsed.stderr || 'SOMA verification failed').trim().slice(0, 2000) }),
                command: extraCommand || `node --check ${Object.keys(files).join(' ')}`,
                durationMs: parsed.durationMs,
                cleanedUp: Boolean(parsed.cleanedUp)
            };
        } catch (err) {
            return { success: false, exitCode: -1, code: -1, error: err.message };
        }
    }

    async applySomaVerified(params = {}) {
        try {
            const rawRel = String(params.filePath || '').replace(/\\/g, '/').replace(/^\.\//, '');
            const validated = validateSandboxFiles({ [rawRel]: String(params.newCode ?? '') });
            const relFile = Object.keys(validated)[0];
            const newCode = validated[relFile];
            const expectedSha256 = String(params.expectedSha256 || '').trim().toLowerCase();
            const proposalId = String(params.proposalId || `soma_rsi_${Date.now()}`).replace(/[^a-zA-Z0-9_-]/g, '_');

            if (!expectedSha256 || !/^[a-f0-9]{64}$/.test(expectedSha256)) {
                return { success: false, error: 'apply_soma_verified requires a valid 64-hex expectedSha256 concurrency lock' };
            }

            const immutableSomaRe = /(?:^|\/)(?:launcher|SomaBootstrap|ASIKernel|SomaAgenticExecutor|SelfModificationArbiter|SelfModificationPipeline|GoalPlannerArbiter|AutonomousHeartbeat|RiskGateway|PromotionLadder|soma-server|package(?:-lock)?\.json|\.env|FinanceAgentArbiter|TradeLearningEngine|MachineBSignalBridge|PaperExecutionSimulator|PositionGuardian|EconomicCalendar)/i;
            if (immutableSomaRe.test(relFile)) {
                return { success: false, blocked: true, error: `Protected SOMA constitutional/trading file cannot be modified: ${relFile}` };
            }

            const marker = `__MAX_REMOTE_SBX_${crypto.randomBytes(6).toString('hex')}__`;
            const cfgJson = JSON.stringify({
                somaRootOverride: this.somaRemoteRoot,
                relFile,
                newCode,
                expectedSha256,
                proposalId,
                checkHealth: params.checkHealth !== false,
                marker
            });

            const code = [
                `import fs from 'node:fs';`,
                `import path from 'node:path';`,
                `import crypto from 'node:crypto';`,
                `import { execFileSync } from 'node:child_process';`,
                `const cfg = ${cfgJson};`,
                `const somaRoot = path.resolve(cfg.somaRootOverride || path.resolve(process.cwd(), '..', 'SOMA'));`,
                `const targetPath = path.resolve(somaRoot, cfg.relFile);`,
                `const relCheck = path.relative(somaRoot, targetPath);`,
                `if (relCheck.startsWith('..') || path.isAbsolute(relCheck) || !fs.existsSync(targetPath)) {`,
                `  console.log(cfg.marker + JSON.stringify({ ok: false, error: 'Target SOMA file missing or outside root: ' + cfg.relFile }));`,
                `  process.exit(0);`,
                `}`,
                `const rawOrig = fs.readFileSync(targetPath, 'utf8');`,
                `const normSha = (s) => crypto.createHash('sha256').update(String(s).replace(/\\r\\n/g, '\\n')).digest('hex');`,
                `const actualSha = normSha(rawOrig);`,
                `if (actualSha !== cfg.expectedSha256) {`,
                `  console.log(cfg.marker + JSON.stringify({ ok: false, reason: 'source_hash_drift', actualSha256: actualSha, expectedSha256: cfg.expectedSha256, error: 'SOMA file changed since audit (SHA-256 mismatch); aborting apply' }));`,
                `  process.exit(0);`,
                `}`,
                `const usesCrlf = rawOrig.includes('\\r\\n');`,
                `const normalizedNew = String(cfg.newCode).replace(/\\r\\n/g, '\\n');`,
                `const finalContent = usesCrlf ? normalizedNew.replace(/\\n/g, '\\r\\n') : normalizedNew;`,
                `const backupDir = path.join(somaRoot, '.soma', 'max-rsi-backups');`,
                `fs.mkdirSync(backupDir, { recursive: true });`,
                `const flatName = cfg.relFile.replace(/[\\\\/]/g, '__');`,
                `const backupPath = path.join(backupDir, cfg.proposalId + '__' + flatName + '.bak');`,
                `fs.writeFileSync(backupPath, rawOrig, 'utf8');`,
                `const tmpPath = targetPath + '.maxtmp.' + process.pid;`,
                `try {`,
                `  fs.writeFileSync(tmpPath, finalContent, 'utf8');`,
                `  fs.renameSync(tmpPath, targetPath);`,
                `  if (/\\.(?:js|mjs|cjs)$/i.test(cfg.relFile)) {`,
                `    execFileSync(process.execPath, ['--check', targetPath], { encoding: 'utf8', windowsHide: true, timeout: 10000 });`,
                `  }`,
                `  if (cfg.checkHealth) {`,
                `    const hRes = await fetch('http://127.0.0.1:3001/health');`,
                `    const hJson = await hRes.json();`,
                `    if (!hRes.ok || (hJson.status !== 'healthy' && hJson.ok !== true)) throw new Error('SOMA postflight health degraded');`,
                `  }`,
                `  const appliedSha = normSha(fs.readFileSync(targetPath, 'utf8'));`,
                `  console.log(cfg.marker + JSON.stringify({ ok: true, applied: true, filePath: cfg.relFile, backupPath: backupPath.replace(/\\\\/g, '/'), beforeSha256: actualSha, afterSha256: appliedSha }));`,
                `} catch (err) {`,
                `  try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}`,
                `  try { fs.writeFileSync(targetPath, rawOrig, 'utf8'); } catch {}`,
                `  console.log(cfg.marker + JSON.stringify({ ok: false, rolledBack: true, error: 'Postflight failed and backup restored: ' + err.message }));`,
                `}`
            ].join('\n');

            const dispatched = await this._dispatchRemoteCode(code, marker, 25_000);
            if (!dispatched.ok) {
                return { success: false, error: dispatched.error };
            }
            if (!dispatched.data?.ok) {
                return { success: false, ...dispatched.data };
            }
            return { success: true, backend: 'remote_machine_a', ...dispatched.data };
        } catch (err) {
            return { success: false, error: err.message };
        }
    }

    async rollbackSoma(params = {}) {
        try {
            const rawRel = String(params.filePath || '').replace(/\\/g, '/').replace(/^\.\//, '');
            const backupPath = String(params.backupPath || '').trim();
            if (!rawRel || !backupPath) {
                return { success: false, error: 'rollback_soma requires filePath and backupPath' };
            }
            validateSandboxFiles({ [rawRel]: 'x' });

            const marker = `__MAX_REMOTE_SBX_${crypto.randomBytes(6).toString('hex')}__`;
            const cfgJson = JSON.stringify({
                somaRootOverride: this.somaRemoteRoot,
                relFile: rawRel,
                backupPath,
                marker
            });

            const code = [
                `import fs from 'node:fs';`,
                `import path from 'node:path';`,
                `import crypto from 'node:crypto';`,
                `import { execFileSync } from 'node:child_process';`,
                `const cfg = ${cfgJson};`,
                `const somaRoot = path.resolve(cfg.somaRootOverride || path.resolve(process.cwd(), '..', 'SOMA'));`,
                `const targetPath = path.resolve(somaRoot, cfg.relFile);`,
                `const resolvedBackup = path.resolve(cfg.backupPath);`,
                `const expectedBackupRoot = path.resolve(somaRoot, '.soma', 'max-rsi-backups');`,
                `if (path.relative(somaRoot, targetPath).startsWith('..') || path.relative(expectedBackupRoot, resolvedBackup).startsWith('..')) {`,
                `  console.log(cfg.marker + JSON.stringify({ ok: false, error: 'Rollback path containment violation' }));`,
                `  process.exit(0);`,
                `}`,
                `if (!fs.existsSync(resolvedBackup)) {`,
                `  console.log(cfg.marker + JSON.stringify({ ok: false, error: 'Backup file not found: ' + cfg.backupPath }));`,
                `  process.exit(0);`,
                `}`,
                `const orig = fs.readFileSync(resolvedBackup, 'utf8');`,
                `fs.writeFileSync(targetPath, orig, 'utf8');`,
                `if (/\\.(?:js|mjs|cjs)$/i.test(cfg.relFile)) {`,
                `  execFileSync(process.execPath, ['--check', targetPath], { encoding: 'utf8', windowsHide: true, timeout: 10000 });`,
                `}`,
                `const restoredSha = crypto.createHash('sha256').update(orig.replace(/\\r\\n/g, '\\n')).digest('hex');`,
                `console.log(cfg.marker + JSON.stringify({ ok: true, restored: true, filePath: cfg.relFile, restoredSha256: restoredSha }));`
            ].join('\n');

            const dispatched = await this._dispatchRemoteCode(code, marker, 20_000);
            if (!dispatched.ok) return { success: false, error: dispatched.error };
            if (!dispatched.data?.ok) return { success: false, ...dispatched.data };
            return { success: true, backend: 'remote_machine_a', ...dispatched.data };
        } catch (err) {
            return { success: false, error: err.message };
        }
    }

    async previewWeb(params = {}) {
        let scratchDir = null;
        let staticServer = null;
        let childServer = null;

        try {
            const files = validateSandboxFiles(params.files || {});
            if (Object.keys(files).length === 0 && !params.startCommand) {
                return { success: false, error: 'preview_web requires either files (e.g. {"index.html":"..."}) or startCommand' };
            }

            scratchDir = await fs.mkdtemp(path.join(os.tmpdir(), 'max-web-preview-'));
            for (const [rel, content] of Object.entries(files)) {
                const dest = assertContainedPath(scratchDir, rel);
                await fs.mkdir(path.dirname(dest), { recursive: true });
                await fs.writeFile(dest, content, 'utf8');
            }

            const port = Number(params.port) > 0 ? Number(params.port) : await getFreeLocalPort();
            const urlPath = String(params.urlPath || '/').startsWith('/') ? String(params.urlPath || '/') : `/${params.urlPath}`;
            const targetUrl = `http://127.0.0.1:${port}${urlPath}`;

            if (params.startCommand) {
                const safeCmd = assertSafeSandboxCommand(String(params.startCommand).replace(/\$PORT|\{\{PORT\}\}/g, String(port)));
                childServer = spawn(safeCmd, [], {
                    shell: true,
                    cwd: scratchDir,
                    env: buildScrubbedEnv(process.env, { PORT: String(port) }),
                    windowsHide: true,
                    stdio: ['ignore', 'pipe', 'pipe']
                });
            } else {
                staticServer = http.createServer(async (req, res) => {
                    try {
                        const reqPath = decodeURIComponent((req.url || '/').split('?')[0]);
                        const relPath = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
                        const filePath = assertContainedPath(scratchDir, relPath);
                        const data = await fs.readFile(filePath);
                        const ext = path.extname(filePath).toLowerCase();
                        res.writeHead(200, { 'Content-Type': MIME_TYPES[ext] || 'application/octet-stream' });
                        res.end(data);
                    } catch {
                        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
                        res.end('Not found');
                    }
                });
                await new Promise((resolve, reject) => {
                    staticServer.once('error', reject);
                    staticServer.listen(port, '127.0.0.1', resolve);
                });
            }

            const readiness = await waitForHttpReady(targetUrl, params.waitReadyMs || 8000);
            if (!readiness.ready) {
                return {
                    success: false,
                    exitCode: 1,
                    code: 1,
                    url: targetUrl,
                    error: `Preview server failed readiness check: ${readiness.error}`
                };
            }

            let rendered = null;
            if (params.useBrowser !== false) {
                try {
                    rendered = await this.browserRenderFn({
                        url: targetUrl,
                        allowLocal: true,
                        waitAfterLoadMs: Number(params.waitAfterLoadMs) || 350
                    });
                } catch {}
            }

            const htmlText = readiness.body || '';
            const titleMatch = htmlText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
            const fallbackText = htmlText.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<style[\s\S]*?<\/style>/gi, ' ').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

            return {
                success: true,
                exitCode: 0,
                code: 0,
                backend: 'worktree',
                url: targetUrl,
                httpStatus: readiness.status,
                browserRendered: Boolean(rendered?.success),
                title: rendered?.title || (titleMatch ? titleMatch[1].trim() : ''),
                renderedText: (rendered?.content || fallbackText).slice(0, 8000),
                cleanedUp: true
            };
        } catch (err) {
            return { success: false, exitCode: -1, code: -1, error: err.message };
        } finally {
            if (childServer) {
                await killProcessTree(childServer).catch(() => {});
            }
            if (staticServer) {
                await new Promise((resolve) => staticServer.close(() => resolve())).catch(() => {});
            }
            if (scratchDir) {
                await fs.rm(scratchDir, { recursive: true, force: true }).catch(() => {});
            }
        }
    }
}

export function createSandboxTool(max = null, options = {}) {
    const manager = new SandboxManager(max, options);
    return {
        name: 'sandbox',
        manager,
        description: `Execute untrusted or candidate code, run Linux Docker containers remotely on Machine A (Docker 29.8.1 / 32 cores / 34GB RAM), verify MAX or SOMA RSI candidate patches safely, or launch ephemeral web app previews without touching live workspaces.
Actions:
  - status: { refresh } -> inspect worktree, remote_machine_a, remote_container (Machine A Docker), and local container availability
  - run: { command, code, language, files, backend: "auto"|"worktree"|"remote_machine_a"|"remote_container"|"container", useRepoWorktree, allowNetwork, memoryLimit, cpus, timeoutMs }
  - verify_repo: { files: {"path/to/file.js":"..."}, command: "node --check ...", timeoutMs } -> test MAX candidate edits in an isolated git worktree
  - inspect_soma: { filePath, pattern, dir, startLine, endLine } -> read or grep SOMA source files on Machine A safely
  - verify_soma: { files: {"arbiters/Foo.js":"..."}, command, includeDirs, timeoutMs } -> stage & test candidate SOMA RSI upgrades in an isolated Machine A sandbox with syntax + anti-truncation guards
  - preview_web: { files: {"index.html":"..."}, startCommand, urlPath, waitReadyMs } -> boot an ephemeral localhost server, render via Playwright/HTTP, and auto-clean`,
        actions: {
            status: (args = {}) => manager.getStatus(args),
            run: (args = {}) => manager.run(args),
            verify_repo: (args = {}) => manager.verifyRepo(args),
            inspect_soma: (args = {}) => manager.inspectSoma(args),
            verify_soma: (args = {}) => manager.verifySoma(args),
            apply_soma_verified: (args = {}) => manager.applySomaVerified(args),
            rollback_soma: (args = {}) => manager.rollbackSoma(args),
            preview_web: (args = {}) => manager.previewWeb(args)
        }
    };
}

export const SandboxTool = createSandboxTool();
export default SandboxTool;
