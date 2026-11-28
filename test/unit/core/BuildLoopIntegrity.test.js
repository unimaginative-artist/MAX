import fs from 'fs/promises';
import fsSync from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { FileTools } from '../../../tools/FileTools.js';
import { BuildLoop } from '../../../core/loops/BuildLoop.js';
import { DiagnosticsSystem } from '../../../core/Diagnostics.js';
import { SelfCodeInspector } from '../../../core/SelfCodeInspector.js';

function initTempGitRepo(prefix = 'max-buildloop-integrity-') {
    const dir = fsSync.mkdtempSync(path.join(os.tmpdir(), prefix));
    execFileSync('git', ['init'], { cwd: dir, stdio: 'ignore', windowsHide: true });
    execFileSync('git', ['config', 'core.autocrlf', 'false'], { cwd: dir, stdio: 'ignore', windowsHide: true });
    execFileSync('git', ['config', 'user.email', 'max@test.local'], { cwd: dir, stdio: 'ignore', windowsHide: true });
    execFileSync('git', ['config', 'user.name', 'MAX Test'], { cwd: dir, stdio: 'ignore', windowsHide: true });
    return dir;
}

describe('Level 99.2 — BuildLoop & FileTools Repo-Integrity Hardening', () => {
    const wsScratchRel = `.max/tmp-ft-integrity-${Date.now()}`;
    const wsScratchAbs = path.resolve(process.cwd(), wsScratchRel);
    const tempDirs = [];

    beforeAll(async () => {
        await fs.mkdir(wsScratchAbs, { recursive: true });
    });

    afterAll(async () => {
        await fs.rm(wsScratchAbs, { recursive: true, force: true }).catch(() => {});
        for (const d of tempDirs) {
            await fs.rm(d, { recursive: true, force: true }).catch(() => {});
        }
    });

    test('FileTools blocks ES6 class hollowing, >15% truncation, syntax breaks, and misplaced core/*.test.js writes', async () => {
        const classRel = `${wsScratchRel}/SampleManager.js`;
        const classAbs = path.resolve(process.cwd(), classRel);

        const bodyLines = [];
        bodyLines.push('export class SampleManager {');
        bodyLines.push('    constructor() {');
        bodyLines.push('        this.agents = new Map();');
        bodyLines.push('    }');
        for (let i = 1; i <= 8; i++) {
            bodyLines.push(`    async methodStep${i}(input) {`);
            bodyLines.push(`        const val = String(input || '') + '-${i}';`);
            bodyLines.push('        this.agents.set(val, { active: true });');
            bodyLines.push('        return val;');
            bodyLines.push('    }');
        }
        bodyLines.push('}');
        const originalCode = bodyLines.join('\n') + '\n';

        const initWrite = await FileTools.actions.write({
            filePath: classRel,
            content: originalCode
        });
        expect(initWrite.success).toBe(true);

        // Attempt to overwrite 46-line class with a tiny stub class of the same name (exact 4h AgentManager failure mode)
        const hollowedStub = [
            'export class SampleManager {',
            '    addAgent(id) { return id; }',
            '}'
        ].join('\n');

        const blockedOverwrite = await FileTools.actions.write({
            filePath: classRel,
            content: hollowedStub
        });
        expect(blockedOverwrite.success).toBe(false);
        expect(blockedOverwrite.error).toMatch(/\[POSEIDON\]|\[AEGIS\]/);
        expect(await fs.readFile(classAbs, 'utf8')).toBe(originalCode);

        // Attempt >15% line deletion via replace without override
        const bigChunk = bodyLines.slice(4, 28).join('\n');
        const blockedReplace = await FileTools.actions.replace({
            filePath: classRel,
            oldText: bigChunk,
            newText: '    // wiped'
        });
        expect(blockedReplace.success).toBe(false);
        expect(blockedReplace.error).toMatch(/\[POSEIDON\]/);
        expect(await fs.readFile(classAbs, 'utf8')).toBe(originalCode);

        // Syntax-error write reverts cleanly
        const syntaxBadRel = `${wsScratchRel}/SyntaxBroken.js`;
        const syntaxBadWrite = await FileTools.actions.write({
            filePath: syntaxBadRel,
            content: 'export function broken( { return 1; }'
        });
        expect(syntaxBadWrite.success).toBe(false);
        expect(syntaxBadWrite.error).toMatch(/Syntax error after write/);
        const existsBroken = await fs.access(path.resolve(process.cwd(), syntaxBadRel)).then(() => true).catch(() => false);
        expect(existsBroken).toBe(false);

        // Misplaced *.test.js inside core/ is hard-blocked before touching disk
        const roguePath = 'core/__never_created_rogue_probe.test.js';
        const rogueWrite = await FileTools.actions.write({
            filePath: roguePath,
            content: 'test("rogue", () => {});'
        });
        expect(rogueWrite.success).toBe(false);
        expect(rogueWrite.error).toMatch(/Misplaced test file blocked/);
        const rogueExists = await fs.access(path.resolve(process.cwd(), roguePath)).then(() => true).catch(() => false);
        expect(rogueExists).toBe(false);
    });

    test('FileTools.actions.patch supports top-level { filePath, anchor, content } single-edit shorthand', async () => {
        const targetRel = `${wsScratchRel}/ShorthandPatch.js`;
        const targetAbs = path.resolve(process.cwd(), targetRel);

        await FileTools.actions.write({
            filePath: targetRel,
            content: [
                'export function computeTotal(a, b) {',
                '    const sum = a + b;',
                '    return sum;',
                '}'
            ].join('\n')
        });

        const patchRes = await FileTools.actions.patch({
            filePath: targetRel,
            anchor: '    const sum = a + b;\n    return sum;',
            content: '    const sum = Number(a) + Number(b);\n    return sum * 2;'
        });
        expect(patchRes.success).toBe(true);
        const updated = await fs.readFile(targetAbs, 'utf8');
        expect(updated).toContain('Number(a) + Number(b)');
        expect(updated).toContain('return sum * 2;');
    });

    test('BuildLoop rolls back corrupted production files and rogue untracked files while preserving pre-existing dirty/untracked state', async () => {
        const repoDir = initTempGitRepo();
        tempDirs.push(repoDir);

        await fs.mkdir(path.join(repoDir, 'core'), { recursive: true });
        await fs.mkdir(path.join(repoDir, 'notes'), { recursive: true });

        const prodLines = ['export class SampleService {'];
        for (let i = 1; i <= 30; i++) {
            prodLines.push(`    step${i}() { return ${i}; }`);
        }
        prodLines.push('}');
        const prodOriginal = prodLines.join('\n') + '\n';

        await fs.writeFile(path.join(repoDir, 'core', 'SampleService.js'), prodOriginal, 'utf8');
        await fs.writeFile(path.join(repoDir, 'goals.md'), '# Baseline Goals\n', 'utf8');
        execFileSync('git', ['add', '.'], { cwd: repoDir, stdio: 'ignore', windowsHide: true });
        execFileSync('git', ['commit', '-m', 'Initial commit'], { cwd: repoDir, stdio: 'ignore', windowsHide: true });

        // Pre-existing dirty tracked file + pre-existing untracked file (must NOT be wiped by rollback!)
        const dirtyGoalsText = '# Baseline Goals\n- User edited goal before BuildLoop\n';
        await fs.writeFile(path.join(repoDir, 'goals.md'), dirtyGoalsText, 'utf8');
        await fs.writeFile(path.join(repoDir, 'notes', 'keep-me.txt'), 'user note', 'utf8');

        const buildLoop = new BuildLoop({ workspaceRoot: repoDir });
        const mockMax = {
            workspaceRoot: repoDir,
            brain: { think: async () => ({ text: 'Write unit test for SampleService' }) },
            tools: {
                has: () => false,
                execute: async () => ({ success: true, stdout: '', stderr: '', code: 0 })
            },
            outcomes: { record: () => {} },
            executeAgenticThink: async () => {
                // Simulate the exact rogue behavior: move/overwrite core/SampleService.js + drop rogue files
                await fs.mkdir(path.join(repoDir, 'archive', 'legacy_core'), { recursive: true });
                await fs.writeFile(path.join(repoDir, 'archive', 'legacy_core', 'SampleService.js'), prodOriginal, 'utf8');
                await fs.writeFile(path.join(repoDir, 'core', 'SampleService.js'), 'export class SampleService {}\n', 'utf8');
                await fs.writeFile(path.join(repoDir, 'core', 'SampleService.test.js'), 'test("bad", () => {});\n', 'utf8');
                return {
                    success: true,
                    text: 'DONE: Created test and simplified SampleService',
                    toolCallsMade: ['TOOL:file:write:{"filePath":"core/SampleService.test.js"}'],
                    toolResults: [{ tool: 'file', action: 'write', success: true, path: 'core/SampleService.test.js' }]
                };
            }
        };

        const res = await buildLoop.run({
            title: 'Improve test coverage: Create unit test for core/SampleService.js',
            type: 'testing',
            source: 'test_scanner'
        }, mockMax);

        expect(res.success).toBe(false);
        expect(res.rolledBack).toBe(true);
        expect(res.verification.integrityViolation).toMatch(/forbidden path/);

        // Production file restored byte-for-byte
        expect(await fs.readFile(path.join(repoDir, 'core', 'SampleService.js'), 'utf8')).toBe(prodOriginal);
        // Rogue files and empty archive directory removed
        expect(fsSync.existsSync(path.join(repoDir, 'core', 'SampleService.test.js'))).toBe(false);
        expect(fsSync.existsSync(path.join(repoDir, 'archive', 'legacy_core', 'SampleService.js'))).toBe(false);
        // Pre-existing dirty and untracked files preserved byte-for-byte
        expect(await fs.readFile(path.join(repoDir, 'goals.md'), 'utf8')).toBe(dirtyGoalsText);
        expect(await fs.readFile(path.join(repoDir, 'notes', 'keep-me.txt'), 'utf8')).toBe('user note');
    }, 25000);

    test('BuildLoop rejects lazy 0-file summaries on testing goals and rolls back failed unit tests after retries', async () => {
        const repoDir = initTempGitRepo();
        tempDirs.push(repoDir);

        await fs.mkdir(path.join(repoDir, 'core'), { recursive: true });
        await fs.writeFile(path.join(repoDir, 'core', 'Widget.js'), 'export const widget = () => 42;\n', 'utf8');
        execFileSync('git', ['add', '.'], { cwd: repoDir, stdio: 'ignore', windowsHide: true });
        execFileSync('git', ['commit', '-m', 'Init widget'], { cwd: repoDir, stdio: 'ignore', windowsHide: true });

        const buildLoop = new BuildLoop({ workspaceRoot: repoDir });

        // Case A: Lazy "No changes were made" summary must NOT verify as done
        const lazyMax = {
            workspaceRoot: repoDir,
            brain: { think: async () => ({ text: 'Plan' }) },
            tools: { has: () => false, execute: async () => ({ success: true, code: 0, stdout: '', stderr: '' }) },
            outcomes: { record: () => {} },
            executeAgenticThink: async () => ({
                success: true,
                text: 'DONE: Inspected source. No changes were made.',
                toolCallsMade: ['TOOL:file:read:{"filePath":"core/Widget.js"}'],
                toolResults: [{ tool: 'file', action: 'read', success: true, content: 'export const widget = () => 42;' }]
            })
        };

        const lazyRes = await buildLoop.run({
            title: 'Improve test coverage: Create unit test for core/Widget.js',
            type: 'testing',
            source: 'test_scanner'
        }, lazyMax);
        expect(lazyRes.success).toBe(false);

        // Case B: Valid test path created under test/unit/core/Widget.test.js, but test runner fails -> rolled back cleanly
        const failingTestRel = 'test/unit/core/Widget.test.js';
        const failingMax = {
            workspaceRoot: repoDir,
            brain: { think: async () => ({ text: 'Plan test' }) },
            tools: {
                has: () => false,
                execute: async (tool, action) => {
                    if (tool === 'shell' && action === 'run') {
                        return { success: false, code: 1, exitCode: 1, stdout: '', stderr: 'FAIL Widget.test.js' };
                    }
                    return { success: true };
                }
            },
            outcomes: { record: () => {} },
            executeAgenticThink: async () => {
                const full = path.join(repoDir, failingTestRel);
                await fs.mkdir(path.dirname(full), { recursive: true });
                await fs.writeFile(full, 'test("broken", () => { throw new Error("boom"); });\n', 'utf8');
                return {
                    success: true,
                    text: 'DONE: Wrote Widget.test.js',
                    toolCallsMade: [`TOOL:file:write:{"filePath":"${failingTestRel}"}`],
                    toolResults: [{ tool: 'file', action: 'write', success: true, params: { filePath: failingTestRel }, result: { path: failingTestRel } }]
                };
            }
        };

        const failRes = await buildLoop.run({
            title: 'Improve test coverage: Create unit test for core/Widget.js',
            type: 'testing',
            source: 'test_scanner',
            testCommand: 'npm test'
        }, failingMax);
        expect(failRes.success).toBe(false);
        expect(failRes.rolledBack).toBe(true);
        expect(fsSync.existsSync(path.join(repoDir, failingTestRel))).toBe(false);

        // Case C: Valid test path created under test/unit/core/Widget.test.js AND test runner passes -> kept!
        const passingMax = {
            ...failingMax,
            tools: {
                has: () => false,
                execute: async (tool, action) => {
                    if (tool === 'shell' && action === 'run') {
                        return { success: true, code: 0, exitCode: 0, stdout: 'PASS Widget.test.js', stderr: '' };
                    }
                    return { success: true };
                }
            }
        };
        const passRes = await buildLoop.run({
            title: 'Improve test coverage: Create unit test for core/Widget.js',
            type: 'testing',
            source: 'test_scanner',
            testCommand: 'npm test'
        }, passingMax);
        expect(passRes.success).toBe(true);
        expect(passRes.rolledBack).toBe(false);
        expect(fsSync.existsSync(path.join(repoDir, failingTestRel))).toBe(true);
    }, 25000);

    test('DiagnosticsSystem._scanTestCoverage ignores *.test.js in core/ and detects modules covered by suite imports', async () => {
        const fakeRoot = fsSync.mkdtempSync(path.join(os.tmpdir(), 'max-diag-scan-'));
        tempDirs.push(fakeRoot);

        await fs.mkdir(path.join(fakeRoot, 'core'), { recursive: true });
        await fs.mkdir(path.join(fakeRoot, 'test', 'unit', 'core'), { recursive: true });

        await fs.writeFile(path.join(fakeRoot, 'core', 'AgentManager.js'), 'export class AgentManager {}\n', 'utf8');
        await fs.writeFile(path.join(fakeRoot, 'core', 'Brain.test.js'), '// stray misplaced test\n', 'utf8');
        await fs.writeFile(path.join(fakeRoot, 'core', 'FreshOrgan.js'), 'export class FreshOrgan {}\n', 'utf8');
        await fs.writeFile(
            path.join(fakeRoot, 'test', 'unit', 'core', 'AgentFactory.test.js'),
            "import { AgentManager } from '../../../core/AgentManager.js';\ntest('covered', () => expect(AgentManager).toBeDefined());\n",
            'utf8'
        );

        const queued = [];
        const diag = new DiagnosticsSystem(
            { goals: { addGoal: (g) => queued.push(g) } },
            { workspaceRoot: fakeRoot }
        );

        await diag._scanTestCoverage();

        expect(queued.map(g => g.title)).toEqual([
            'Improve test coverage: Create unit test for core/FreshOrgan.js'
        ]);
        expect(queued[0].description).toContain('Do NOT modify core/FreshOrgan.js');
    });

    test('SelfCodeInspector recursive repo-wide scan still reports 0 lint/stub items after hardening', async () => {
        const inspector = new SelfCodeInspector(null, null, { includeBaselines: false });
        const items = await inspector.inspect();
        expect(items).toEqual([]);
    });
});
