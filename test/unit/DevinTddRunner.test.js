import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, execSync } from 'node:child_process';
import { DevinTddRunner } from '../../core/DevinTddRunner.js';
import { ReactiveCodingLoop } from '../../core/ReactiveCodingLoop.js';
import { ExecutionCadenceStore } from '../../core/ExecutionCadenceStore.js';
import { ToolRegistry } from '../../tools/ToolRegistry.js';

function initSandboxRepo() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-devin-tdd-'));
    fs.mkdirSync(path.join(dir, 'core'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'test'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'tdd-sb', type: 'module' }) + '\n');
    fs.writeFileSync(path.join(dir, 'core', 'calc.js'), 'export function add(a, b) {\n  return a - b;\n}\n');
    fs.writeFileSync(
        path.join(dir, 'test', 'calc.test.js'),
        'import assert from "node:assert/strict";\nimport { add } from "../core/calc.js";\nassert.equal(add(2, 3), 5);\nconsole.log("TDD_OK");\n'
    );
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['config', 'user.email', 'max@local'], { cwd: dir });
    execFileSync('git', ['config', 'user.name', 'MAX'], { cwd: dir });
    execFileSync('git', ['add', '.'], { cwd: dir });
    execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: dir });
    return dir;
}

function createTools(dir) {
    const reg = new ToolRegistry();
    reg.register({
        name: 'file',
        actions: {
            read: async ({ filePath }) => ({ success: true, path: filePath, content: fs.readFileSync(path.resolve(dir, filePath), 'utf8') }),
            patch: async ({ filePath, search, replace }) => {
                const p = path.resolve(dir, filePath);
                const orig = fs.readFileSync(p, 'utf8');
                if (!orig.includes(search)) return { success: false, error: 'Search text not found' };
                fs.writeFileSync(p, orig.replace(search, replace), 'utf8');
                return { success: true, path: filePath };
            }
        }
    });
    reg.register({
        name: 'shell',
        actions: {
            run: async ({ command }) => {
                try {
                    const stdout = execSync(command, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
                    return { success: true, exitCode: 0, stdout, stderr: '' };
                } catch (err) {
                    return {
                        success: false,
                        exitCode: err.status ?? 1,
                        stdout: String(err.stdout || ''),
                        stderr: String(err.stderr || err.message || ''),
                        error: `Exit ${err.status ?? 1}`
                    };
                }
            }
        }
    });
    return reg;
}

describe('DevinTddRunner — Phase 3 Repro-First TDD + Visual + Branch Delivery', () => {
    let repoDir;
    let cadenceDir;

    beforeEach(() => {
        repoDir = initSandboxRepo();
        cadenceDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-tdd-cadence-'));
    });

    afterEach(() => {
        fs.rmSync(repoDir, { recursive: true, force: true });
        fs.rmSync(cadenceDir, { recursive: true, force: true });
    });

    test('reproduces baseline failure, injects diagnostic + RepoMap, heals code, passes test, and commits on task branch', async () => {
        const tools = createTools(repoDir);
        const cadence = new ExecutionCadenceStore({ dir: cadenceDir });
        const promptsSeen = [];
        const replies = [
            'TOOL:file:patch:{"filePath":"core/calc.js","search":"return a - b;","replace":"return a + b;"}',
            'Patched core/calc.js and verified test/calc.test.js passes.'
        ];
        let turn = 0;

        const codingLoop = new ReactiveCodingLoop({
            tools,
            cwd: repoDir,
            think: async (msgs) => {
                promptsSeen.push(msgs.map(m => m.content).join('\n'));
                return replies[turn++] || 'Done.';
            }
        });

        const runner = new DevinTddRunner({
            codingLoop,
            tools,
            cadence,
            repoRoot: repoDir
        });

        const res = await runner.run({
            taskPrompt: 'Fix add(a, b) in core/calc.js so test/calc.test.js passes',
            verifyCommand: 'node test/calc.test.js',
            cwd: repoDir,
            channelId: 'ch_devin',
            requireInitialFailure: true,
            visualUrl: 'http://127.0.0.1:3100/health',
            verifyVisual: async () => ({ ok: true, consoleErrors: 0 }),
            createBranch: true,
            commitChanges: true
        });

        expect(res.success).toBe(true);
        expect(res.reason).toBe('tdd_verified_complete');
        expect(res.checklist.map(c => c.status)).toEqual(['reproduced', 'done', 'done']);
        expect(promptsSeen[0]).toContain('[BASELINE FAILURE REPRODUCED');
        expect(promptsSeen[0]).toContain('[REPO MAP');
        expect(promptsSeen[0]).toContain('add:L1');
        expect(res.delivery.delivered).toBe(true);
        expect(res.delivery.prReady).toBe(true);
        expect(res.delivery.branch).toMatch(/^max\/fix-add-a-b-/);
        expect(res.visualCheck.ok).toBe(true);

        const savedCadence = cadence.get(res.taskId);
        expect(savedCadence.phase).toBe('completed');
        expect(savedCadence.verificationStatus).toBe('passed');
    });

    test('blocks truthfully when requireInitialFailure=true and baseline already passes', async () => {
        fs.writeFileSync(path.join(repoDir, 'core', 'calc.js'), 'export function add(a, b) {\n  return a + b;\n}\n');
        const tools = createTools(repoDir);
        const cadence = new ExecutionCadenceStore({ dir: cadenceDir });
        const codingLoop = new ReactiveCodingLoop({ tools, cwd: repoDir, think: async () => 'Done' });
        const runner = new DevinTddRunner({ codingLoop, tools, cadence, repoRoot: repoDir });

        const res = await runner.run({
            taskPrompt: 'Fix add(a, b)',
            verifyCommand: 'node test/calc.test.js',
            cwd: repoDir,
            requireInitialFailure: true
        });

        expect(res.success).toBe(false);
        expect(res.reason).toBe('repro_already_passing');
    });
});
