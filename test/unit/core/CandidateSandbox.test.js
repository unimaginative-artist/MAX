import fs from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { CandidateSandbox, assertContainedPath } from '../../../core/CandidateSandbox.js';

describe('assertContainedPath', () => {
    const root = path.resolve('/sandbox/root');
    test('allows nested relative paths', () => {
        expect(assertContainedPath(root, 'core/X.js')).toBe(path.join(root, 'core', 'X.js'));
    });
    test.each(['../escape.js', 'core/../../escape.js', path.resolve('/abs.js'), ''])('rejects %p', (p) => {
        expect(() => assertContainedPath(root, p)).toThrow();
    });
});

describe('CandidateSandbox (real git)', () => {
    let repo; let sbRoot; let sandbox;
    const git = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true }).toString();

    beforeAll(async () => {
        repo = await fs.mkdtemp(path.join(os.tmpdir(), 'sbrepo-'));
        sbRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'sbroot-'));
        git('init', '-q');
        git('config', 'user.email', 't@t');
        git('config', 'user.name', 't');
        git('config', 'core.autocrlf', 'false');
        await fs.writeFile(path.join(repo, '.gitignore'), 'node_modules/\nignored.txt\n');
        await fs.writeFile(path.join(repo, 'a.js'), 'export const a = 1;\n');
        await fs.mkdir(path.join(repo, 'node_modules', 'pkg'), { recursive: true });
        await fs.writeFile(path.join(repo, 'node_modules', 'pkg', 'index.js'), 'module.exports = 42;\n');
        git('add', '.');
        git('commit', '-qm', 'init');
        // Dirty working tree: modified tracked, new untracked, ignored.
        await fs.writeFile(path.join(repo, 'a.js'), 'export const a = 2;\n');
        await fs.writeFile(path.join(repo, 'new.js'), 'export const n = 1;\n');
        await fs.writeFile(path.join(repo, 'ignored.txt'), 'secret');
        sandbox = new CandidateSandbox({ repoRoot: repo, root: sbRoot });
    });

    afterAll(async () => {
        await sandbox?.destroyAll();
        await fs.rm(repo, { recursive: true, force: true });
        await fs.rm(sbRoot, { recursive: true, force: true });
    });

    test('mirrors dirty files, links node_modules, applies candidates and cleans up safely', async () => {
        const sb = await sandbox.create('t1');
        expect(await fs.readFile(path.join(sb.dir, 'a.js'), 'utf8')).toBe('export const a = 2;\n');
        expect(existsSync(path.join(sb.dir, 'new.js'))).toBe(true);
        expect(existsSync(path.join(sb.dir, 'ignored.txt'))).toBe(false);
        expect(await fs.readFile(path.join(sb.dir, 'node_modules', 'pkg', 'index.js'), 'utf8')).toMatch(/42/);

        await sandbox.applyFiles(sb, { 'a.js': 'export const a = 3;\n', 'deep/x.js': 'x' });
        expect(await fs.readFile(path.join(sb.dir, 'a.js'), 'utf8')).toBe('export const a = 3;\n');
        // Live tree untouched.
        expect(await fs.readFile(path.join(repo, 'a.js'), 'utf8')).toBe('export const a = 2;\n');

        await expect(sandbox.applyFiles(sb, { '../evil.js': 'x' })).rejects.toThrow(/escapes/);
        await expect(sandbox.applyFiles(sb, { 'node_modules/pkg/index.js': 'x' })).rejects.toThrow(/node_modules/);

        await sandbox.destroy(sb);
        expect(existsSync(sb.dir)).toBe(false);
        // The real node_modules must survive sandbox removal.
        expect(await fs.readFile(path.join(repo, 'node_modules', 'pkg', 'index.js'), 'utf8')).toMatch(/42/);
        expect(git('worktree', 'list')).not.toContain('t1-');
    }, 30_000);

    test('fingerprint changes when the working tree or candidate changes', async () => {
        const f1 = await sandbox.stateFingerprint();
        const f2 = await sandbox.stateFingerprint({ 'a.js': 'other' });
        await fs.writeFile(path.join(repo, 'new.js'), 'export const n = 2;\n');
        const f3 = await sandbox.stateFingerprint();
        expect(f1.fingerprint).not.toBe(f2.fingerprint);
        expect(f1.fingerprint).not.toBe(f3.fingerprint);
        expect(f1.head).toBe(f3.head);
    });
});
