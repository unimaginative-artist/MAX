import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { ReactiveCodingLoop, detectUnbackedFixClaim } from '../../core/ReactiveCodingLoop.js';
import { ToolRegistry } from '../../tools/ToolRegistry.js';

function createSandboxTools(dir) {
    const reg = new ToolRegistry();
    reg.register({
        name: 'file',
        actions: {
            read: async ({ filePath }) => {
                const p = path.resolve(dir, filePath);
                if (!fs.existsSync(p)) return { success: false, error: `ENOENT: ${filePath}` };
                return { success: true, path: filePath, content: fs.readFileSync(p, 'utf8') };
            },
            patch: async ({ filePath, search, replace }) => {
                const p = path.resolve(dir, filePath);
                const orig = fs.readFileSync(p, 'utf8');
                if (!orig.includes(search)) return { success: false, error: 'Search text not found' };
                fs.writeFileSync(p, orig.replace(search, replace), 'utf8');
                return { success: true, path: filePath, patched: true };
            },
            write: async ({ filePath, content }) => {
                const p = path.resolve(dir, filePath);
                fs.writeFileSync(p, content, 'utf8');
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

describe('ReactiveCodingLoop — 4-tool Antigravity-style coding loop', () => {
    let tmpDir;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-rcl-'));
    });

    afterEach(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('detectUnbackedFixClaim catches prose claims when 0 files were modified', () => {
        expect(detectUnbackedFixClaim('I have fixed calc.js to return a + b.', { modifiedFilesCount: 0 }).unbacked).toBe(true);
        expect(detectUnbackedFixClaim('I have fixed calc.js to return a + b.', { modifiedFilesCount: 1 }).unbacked).toBe(false);
    });

    test('anti-fake-fix gate rejects prose-only fix claim and forces real TOOL:file:patch', async () => {
        fs.writeFileSync(path.join(tmpDir, 'calc.js'), 'export function add(a, b) { return a - b; }\n');
        const tools = createSandboxTools(tmpDir);

        // Simulate a 4B model that reads, then claims "I fixed it" without patching, then patches when nudged!
        const scriptedReplies = [
            'TOOL:file:read:{"filePath":"calc.js"}',
            'The bug was `return a - b;`. I have fixed it to `return a + b;`.',
            'TOOL:file:patch:{"filePath":"calc.js","search":"return a - b;","replace":"return a + b;"}',
            'Fixed calc.js and syntax verified.'
        ];
        let turn = 0;
        const loop = new ReactiveCodingLoop({
            tools,
            cwd: tmpDir,
            think: async () => scriptedReplies[turn++] || 'Done.'
        });

        const res = await loop.run('Read calc.js and fix add(a, b) to add instead of subtract.');
        expect(res.success).toBe(true);
        expect(res.modifiedFiles).toContain('calc.js');
        expect(fs.readFileSync(path.join(tmpDir, 'calc.js'), 'utf8')).toContain('return a + b;');
    });

    test('auto-verify catches failing test after bad patch and loops until model repairs it', async () => {
        fs.writeFileSync(path.join(tmpDir, 'math.mjs'), 'export function mul(a, b) { return a + b; }\n');
        fs.writeFileSync(path.join(tmpDir, 'test.mjs'), 'import assert from "node:assert"; import { mul } from "./math.mjs"; assert.strictEqual(mul(3, 4), 12); console.log("PASS_12");\n');
        const tools = createSandboxTools(tmpDir);

        // Round 1: reads; Round 2: writes wrong patch (a - b) -> auto-verify fails!; Round 3: repairs to (a * b) -> auto-verify passes!
        const scriptedReplies = [
            'TOOL:file:read:{"filePath":"math.mjs"}',
            'TOOL:file:patch:{"filePath":"math.mjs","search":"return a + b;","replace":"return a - b;"}',
            'TOOL:file:patch:{"filePath":"math.mjs","search":"return a - b;","replace":"return a * b;"}',
            'Fixed mul(a, b) to multiply and test.mjs passed.'
        ];
        let turn = 0;
        const seenPrompts = [];
        const loop = new ReactiveCodingLoop({
            tools,
            cwd: tmpDir,
            think: async (msgs) => {
                seenPrompts.push(msgs[msgs.length - 1].content);
                return scriptedReplies[turn++] || 'Done.';
            }
        });

        const res = await loop.run('Fix mul(a, b) in math.mjs so test.mjs passes.', {
            verifyCommand: 'node test.mjs'
        });
        expect(res.success).toBe(true);
        expect(res.verifyPassed).toBe(true);
        expect(seenPrompts.some(p => p.includes('AUTO_VERIFY (node test.mjs) FAILED'))).toBe(true);
        expect(fs.readFileSync(path.join(tmpDir, 'math.mjs'), 'utf8')).toContain('return a * b;');
    });

    test('auto syntax check catches broken JS edit and feeds syntax error back for repair', async () => {
        fs.writeFileSync(path.join(tmpDir, 'broken.mjs'), 'export const x = 1;\n');
        const tools = createSandboxTools(tmpDir);

        const scriptedReplies = [
            'TOOL:file:patch:{"filePath":"broken.mjs","search":"const x = 1;","replace":"const x = ;"}',
            'TOOL:file:patch:{"filePath":"broken.mjs","search":"const x = ;","replace":"const x = 2;"}',
            'Repaired syntax error.'
        ];
        let turn = 0;
        const loop = new ReactiveCodingLoop({
            tools,
            cwd: tmpDir,
            think: async () => scriptedReplies[turn++] || 'Done.'
        });

        const res = await loop.run('Update x to 2 in broken.mjs.');
        expect(res.success).toBe(true);
        expect(res.receipts.some(r => r.autoCheck && !r.success)).toBe(true);
        expect(res.receipts.some(r => r.autoCheck && r.success)).toBe(true);
        expect(fs.readFileSync(path.join(tmpDir, 'broken.mjs'), 'utf8')).toContain('const x = 2;');
    });
});
