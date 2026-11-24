import { jest } from '@jest/globals';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import fetch from 'node-fetch';
import {
    createSandboxTool,
    buildScrubbedEnv,
    validateSandboxFiles,
    assertSafeSandboxCommand
} from '../../../tools/SandboxTool.js';
import { codingVerification } from '../../../core/CodingVerification.js';

describe('SandboxTool — 3-Backend Zero-Theatre Execution & Preview', () => {
    describe('1. Security & containment guards', () => {
        test('buildScrubbedEnv strips API keys, tokens, and secrets while keeping PATH', () => {
            const raw = {
                PATH: process.env.PATH || '/usr/bin',
                DEEPSEEK_API_KEY: 'sk-live-secret',
                DISCORD_BOT_TOKEN: 'discord-secret',
                MAX_PRIME_API_KEY: 'prime-secret',
                CUSTOM_SERVICE_SECRET: 'hidden',
                DATABASE_URL: 'postgres://secret',
                SAFE_FLAG: 'visible'
            };
            const clean = buildScrubbedEnv(raw);
            expect(clean.DEEPSEEK_API_KEY).toBeUndefined();
            expect(clean.DISCORD_BOT_TOKEN).toBeUndefined();
            expect(clean.MAX_PRIME_API_KEY).toBeUndefined();
            expect(clean.CUSTOM_SERVICE_SECRET).toBeUndefined();
            expect(clean.DATABASE_URL).toBeUndefined();
            expect(clean.SAFE_FLAG).toBe('visible');
            expect(clean.MAX_SANDBOX).toBe('1');
            expect(clean.PATH).toBeTruthy();
        });

        test('validateSandboxFiles blocks traversal, absolute paths, .git, and node_modules', () => {
            expect(() => validateSandboxFiles({ '../escape.js': 'x' })).toThrow(/traverse/i);
            expect(() => validateSandboxFiles({ 'C:/Windows/win.ini': 'x' })).toThrow(/relative/i);
            expect(() => validateSandboxFiles({ '/etc/passwd': 'x' })).toThrow(/relative/i);
            expect(() => validateSandboxFiles({ '.git/config': 'x' })).toThrow(/Refusing to write/i);
            expect(() => validateSandboxFiles({ 'node_modules/pkg/index.js': 'x' })).toThrow(/Refusing to write/i);

            const ok = validateSandboxFiles({ 'src\\helper.mjs': 'export const x = 1;' });
            expect(ok).toEqual({ 'src/helper.mjs': 'export const x = 1;' });
        });

        test('assertSafeSandboxCommand blocks catastrophic host commands', () => {
            expect(() => assertSafeSandboxCommand('')).toThrow(/non-empty/i);
            expect(() => assertSafeSandboxCommand('shutdown /s /t 0')).toThrow(/catastrophic/i);
            expect(() => assertSafeSandboxCommand('format c: /q')).toThrow(/catastrophic/i);
            expect(assertSafeSandboxCommand('node --check app.js')).toBe('node --check app.js');
        });
    });

    describe('2. Local worktree / scratch backend (Machine B zero-RAM default)', () => {
        test('executes multi-file JS in isolated temp dir with secrets scrubbed and cleans up', async () => {
            const prevSecret = process.env.DEEPSEEK_API_KEY;
            process.env.DEEPSEEK_API_KEY = 'must-not-leak-into-sandbox';

            const tool = createSandboxTool(null, { containerMode: 'false' });
            try {
                const res = await tool.actions.run({
                    backend: 'worktree',
                    files: {
                        'math.mjs': 'export const add = (a, b) => a + b;',
                        'run.mjs': [
                            'import { add } from "./math.mjs";',
                            'console.log(JSON.stringify({ sum: add(19, 23), leaked: Boolean(process.env.DEEPSEEK_API_KEY), sandbox: process.env.MAX_SANDBOX }));'
                        ].join('\n')
                    },
                    command: `"${process.execPath}" run.mjs`,
                    timeoutMs: 15_000
                });

                expect(res.success).toBe(true);
                expect(res.backend).toBe('worktree');
                expect(res.isolation).toBe('temp_dir');
                expect(res.cleanedUp).toBe(true);
                const parsed = JSON.parse(res.stdout.trim());
                expect(parsed).toEqual({ sum: 42, leaked: false, sandbox: '1' });
            } finally {
                if (prevSecret === undefined) delete process.env.DEEPSEEK_API_KEY;
                else process.env.DEEPSEEK_API_KEY = prevSecret;
            }
        });

        test('verify_repo runs candidate edits inside CandidateSandbox worktree and destroys it', async () => {
            const tmpSbxDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mock-worktree-'));
            let destroyed = false;

            const fakeCandidateManager = {
                create: jest.fn(async () => ({ id: 'sbx-1', dir: tmpSbxDir })),
                applyFiles: jest.fn(async (sbx, files) => {
                    const written = [];
                    for (const [rel, content] of Object.entries(files)) {
                        const dest = path.join(sbx.dir, rel);
                        await fs.mkdir(path.dirname(dest), { recursive: true });
                        await fs.writeFile(dest, content, 'utf8');
                        written.push(rel);
                    }
                    return written;
                }),
                _git: jest.fn(async () => ' core/Sample.js | 1 +\n 1 file changed, 1 insertion(+)'),
                destroy: jest.fn(async () => {
                    destroyed = true;
                    await fs.rm(tmpSbxDir, { recursive: true, force: true });
                })
            };

            const tool = createSandboxTool(null, {
                containerMode: 'false',
                candidateSandboxFactory: () => fakeCandidateManager
            });

            const res = await tool.actions.verify_repo({
                files: { 'core/Sample.js': 'export const ok = true;\n' },
                command: `"${process.execPath}" --check core/Sample.js`
            });

            expect(res.success).toBe(true);
            expect(res.backend).toBe('worktree');
            expect(res.isolation).toBe('git_worktree');
            expect(res.filesWritten).toEqual(['core/Sample.js']);
            expect(res.diffStat).toContain('core/Sample.js');
            expect(destroyed).toBe(true);
        });
    });

    describe('3. Remote Machine A backend (LAN 32-core runner)', () => {
        test('dispatches isolated ESM harness to Machine A /api/command and parses structured receipt', async () => {
            const fetchMock = jest.fn(async (url, opts) => {
                if (url.endsWith('/health')) {
                    return { ok: true, status: 200, json: async () => ({ status: 'healthy', ready: true }) };
                }
                const body = JSON.parse(opts.body);
                expect(body.tool).toBe('coderunner');
                expect(body.action_name).toBe('run');
                const markerMatch = body.params.code.match(/"marker":"(__MAX_REMOTE_SBX_[a-f0-9]+__)"/);
                expect(markerMatch).toBeTruthy();
                const marker = markerMatch[1];
                const fakeReceipt = {
                    exitCode: 0,
                    stdout: 'All 12 remote tests green\n',
                    stderr: '',
                    timedOut: false,
                    host: 'MAX-PRIME',
                    cpuCores: 32,
                    totalMemoryGb: 32,
                    durationMs: 48,
                    cleanedUp: true
                };
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        success: true,
                        code: 0,
                        stdout: `${marker}${JSON.stringify(fakeReceipt)}\n`
                    })
                };
            });

            const tool = createSandboxTool({ nodeId: 'machine_b' }, {
                containerMode: 'false',
                preferRemote: true,
                primeUrl: 'http://192.168.1.254:3100',
                primeApiKey: 'test-prime-key',
                fetchImpl: fetchMock
            });

            const status = await tool.actions.status();
            expect(status.backends.remote_machine_a.available).toBe(true);
            expect(status.recommendedBackend).toBe('remote_machine_a');

            const res = await tool.actions.run({
                backend: 'auto',
                files: { 'suite.mjs': 'console.log("ok");' },
                command: 'node suite.mjs'
            });

            expect(res.success).toBe(true);
            expect(res.backend).toBe('remote_machine_a');
            expect(res.host).toBe('MAX-PRIME');
            expect(res.cpuCores).toBe(32);
            expect(res.stdout).toContain('All 12 remote tests green');
            expect(res.cleanedUp).toBe(true);
        });
    });

    describe('4. Real Podman / Docker container backend & auto-activation', () => {
        test('falls back honestly when no container runtime exists and activates automatically when Podman is present', async () => {
            // Case A: No podman/docker installed on current 4GB-tight host
            const noContainerTool = createSandboxTool(null, {
                containerMode: 'auto',
                primeUrl: 'http://127.0.0.1:9',
                primeApiKey: '',
                execRunner: async () => { throw new Error('ENOENT: podman not found'); }
            });

            const explicitFail = await noContainerTool.actions.run({
                backend: 'container',
                command: 'node -v'
            });
            expect(explicitFail.success).toBe(false);
            expect(explicitFail.backend).toBe('container');
            expect(explicitFail.available).toBe(false);
            expect(explicitFail.error).toMatch(/No Linux container runtime/i);

            // Case B: Moved to larger server with Podman available -> auto-activates container driver!
            const capturedCalls = [];
            const podmanTool = createSandboxTool(null, {
                containerMode: 'auto',
                defaultImage: 'node:22-alpine',
                execRunner: async (bin, args) => {
                    capturedCalls.push({ bin, args });
                    if (bin === 'podman' && args[0] === '--version') {
                        return { stdout: 'podman version 5.2.0\n', stderr: '' };
                    }
                    if (bin === 'podman' && args[0] === 'run') {
                        return { stdout: 'v22.11.0-isolated-container\n', stderr: '' };
                    }
                    throw new Error('Unexpected call');
                }
            });

            const runRes = await podmanTool.actions.run({
                backend: 'auto',
                files: { 'app.js': 'console.log(process.version);' },
                command: 'node app.js',
                memoryLimit: '4g',
                cpus: '2'
            });

            expect(runRes.success).toBe(true);
            expect(runRes.backend).toBe('container');
            expect(runRes.runtime).toBe('podman');
            expect(runRes.network).toBe('none');
            expect(runRes.stdout).toContain('v22.11.0-isolated-container');

            const runCall = capturedCalls.find(c => c.args[0] === 'run');
            expect(runCall.bin).toBe('podman');
            expect(runCall.args).toEqual(expect.arrayContaining([
                '--rm',
                '--memory', '4g',
                '--cpus', '2',
                '--security-opt', 'no-new-privileges',
                '--network', 'none',
                'node:22-alpine',
                'sh', '-lc', 'node app.js'
            ]));
        });
    });

    describe('5. Ephemeral preview_web & CodingVerification integration', () => {
        test('boots an ephemeral localhost preview server, renders content, and tears down port cleanly', async () => {
            const browserRenderMock = jest.fn(async ({ url, allowLocal }) => {
                expect(allowLocal).toBe(true);
                const r = await fetch(url);
                const html = await r.text();
                return {
                    success: true,
                    title: 'MAX Sandbox Preview',
                    content: html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()
                };
            });

            const tool = createSandboxTool(null, {
                containerMode: 'false',
                browserRenderFn: browserRenderMock
            });

            const res = await tool.actions.preview_web({
                files: {
                    'index.html': '<!doctype html><html><head><title>MAX Sandbox Preview</title></head><body><h1>Hello Autonomous Builder</h1></body></html>'
                }
            });

            expect(res.success).toBe(true);
            expect(res.httpStatus).toBe(200);
            expect(res.browserRendered).toBe(true);
            expect(res.title).toBe('MAX Sandbox Preview');
            expect(res.renderedText).toContain('Hello Autonomous Builder');
            expect(res.cleanedUp).toBe(true);

            // Confirm ephemeral server was shut down
            await expect(fetch(res.url)).rejects.toThrow();
        });

        test('CodingVerification accepts sandbox.verify_repo and sandbox.run as valid post-edit checks', () => {
            const receipts = [
                {
                    tool: 'file',
                    action: 'write',
                    params: { filePath: 'core/Feature.js' },
                    success: true,
                    result: { path: 'core/Feature.js' }
                },
                {
                    tool: 'file',
                    action: 'read',
                    params: { filePath: 'core/Feature.js' },
                    success: true,
                    result: { path: 'core/Feature.js', content: 'export const x = 1;\n', truncated: false }
                },
                {
                    tool: 'sandbox',
                    action: 'verify_repo',
                    params: { command: 'node --check core/Feature.js' },
                    success: true,
                    result: { success: true, exitCode: 0, code: 0, command: 'node --check core/Feature.js' }
                }
            ];
            const check = codingVerification(receipts);
            expect(check.passed).toBe(true);
            expect(check.checks).toEqual(['node --check core/Feature.js']);
        });
    });

    describe('6. Remote Linux Docker container (Machine A) & Cross-Machine SOMA RSI Sandbox', () => {
        test('remote_container dispatches isolated Docker run on Machine A and caches Docker 29.8.1 telemetry', async () => {
            const fetchMock = jest.fn(async (url, opts) => {
                if (url.endsWith('/health')) {
                    return { ok: true, status: 200, json: async () => ({ status: 'healthy', ready: true }) };
                }
                const body = JSON.parse(opts.body);
                const code = body.params.code;
                expect(code).toContain('no-new-privileges');
                expect(code).toContain('node:22-bookworm-slim');
                const markerMatch = code.match(/"marker":"(__MAX_REMOTE_SBX_[a-f0-9]+__)"/);
                expect(markerMatch).toBeTruthy();
                const receipt = {
                    available: true,
                    dockerVersion: '29.8.1',
                    exitCode: 0,
                    stdout: 'linux-wsl2-container-ok\n',
                    stderr: '',
                    timedOut: false,
                    host: 'SOMA',
                    cpuCores: 32,
                    durationMs: 390,
                    cleanedUp: true
                };
                return {
                    ok: true,
                    status: 200,
                    json: async () => ({
                        success: true,
                        code: 0,
                        stdout: `${markerMatch[1]}${JSON.stringify(receipt)}\n`
                    })
                };
            });

            const tool = createSandboxTool({ nodeId: 'machine_b' }, {
                containerMode: 'false',
                remoteContainerMode: 'true',
                preferRemote: true,
                primeUrl: 'http://192.168.1.254:3100',
                primeApiKey: 'test-prime-key',
                fetchImpl: fetchMock
            });

            const res = await tool.actions.run({
                backend: 'auto',
                files: { 'verify.mjs': 'console.log("linux-wsl2-container-ok");' },
                command: 'node verify.mjs'
            });

            expect(res.success).toBe(true);
            expect(res.backend).toBe('remote_container');
            expect(res.runtime).toBe('docker');
            expect(res.dockerVersion).toBe('29.8.1');
            expect(res.image).toBe('node:22-bookworm-slim');
            expect(res.network).toBe('none');
            expect(res.stdout).toContain('linux-wsl2-container-ok');

            const st = await tool.actions.status();
            expect(st.backends.remote_container.available).toBe(true);
            expect(st.backends.remote_container.version).toBe('29.8.1');
            expect(st.recommendedBackend).toBe('remote_container');
        });

        test('inspect_soma blocks secret/traversal paths and verify_soma enforces syntax & anti-truncation checks', async () => {
            const fetchMock = jest.fn(async (_url, opts) => {
                const body = JSON.parse(opts.body);
                const code = body.params.code;
                const markerMatch = code.match(/(__MAX_REMOTE_SBX_[a-f0-9]+__)/);
                const marker = markerMatch[1];

                if (code.includes('soma_staging_sandbox') || code.includes('max-soma-sbx-')) {
                    const fakeVerify = {
                        ok: true,
                        passed: true,
                        exitCode: 0,
                        stdout: 'SOMA unit test green\n',
                        stderr: '',
                        timedOut: false,
                        syntaxChecks: [{ file: 'arbiters/SampleArbiter.js', passed: true }],
                        lineDeltas: [{ file: 'arbiters/SampleArbiter.js', origNonEmptyLines: 40, candNonEmptyLines: 44, dropPct: -10, truncationSuspected: false }],
                        host: 'SOMA',
                        durationMs: 112,
                        cleanedUp: true
                    };
                    return { ok: true, status: 200, json: async () => ({ stdout: `${marker}${JSON.stringify(fakeVerify)}` }) };
                }

                const fakeRead = {
                    ok: true,
                    mode: 'read',
                    filePath: 'arbiters/SampleArbiter.js',
                    totalLines: 40,
                    startLine: 1,
                    endLine: 40,
                    content: 'export class SampleArbiter {}'
                };
                return { ok: true, status: 200, json: async () => ({ stdout: `${marker}${JSON.stringify(fakeRead)}` }) };
            });

            const tool = createSandboxTool(null, {
                containerMode: 'false',
                primeUrl: 'http://192.168.1.254:3100',
                primeApiKey: 'test-prime-key',
                fetchImpl: fetchMock
            });

            const blockedEnv = await tool.actions.inspect_soma({ filePath: '.env' });
            expect(blockedEnv.success).toBe(false);
            expect(blockedEnv.error).toMatch(/sensitive/i);

            const blockedTraverse = await tool.actions.inspect_soma({ filePath: '../MAX/.env' });
            expect(blockedTraverse.success).toBe(false);

            const readRes = await tool.actions.inspect_soma({ filePath: 'arbiters/SampleArbiter.js' });
            expect(readRes.success).toBe(true);
            expect(readRes.content).toContain('SampleArbiter');

            const verifyRes = await tool.actions.verify_soma({
                files: { 'arbiters/SampleArbiter.js': 'export class SampleArbiter { run() { return true; } }\n' },
                command: 'node --check arbiters/SampleArbiter.js'
            });
            expect(verifyRes.success).toBe(true);
            expect(verifyRes.isolation).toBe('soma_staging_sandbox');
            expect(verifyRes.syntaxChecks[0].passed).toBe(true);
            expect(verifyRes.lineDeltas[0].truncationSuspected).toBe(false);
        });
    });
});
