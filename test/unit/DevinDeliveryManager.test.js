import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { DevinDeliveryManager, slugifyBranchName } from '../../core/DevinDeliveryManager.js';

function initRepo() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-devin-deliv-'));
    fs.mkdirSync(path.join(dir, 'core'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'core', 'app.js'), 'export const v = 1;\n');
    fs.writeFileSync(path.join(dir, 'core', 'unrelated.js'), 'export const u = 1;\n');
    execFileSync('git', ['init', '-q'], { cwd: dir });
    execFileSync('git', ['config', 'user.email', 'max@local'], { cwd: dir });
    execFileSync('git', ['config', 'user.name', 'MAX'], { cwd: dir });
    execFileSync('git', ['add', '.'], { cwd: dir });
    execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: dir });
    return dir;
}

describe('DevinDeliveryManager — Phase 2 safe branch, commit, and diff delivery', () => {
    let repoDir;

    beforeEach(() => {
        repoDir = initRepo();
    });

    afterEach(() => {
        fs.rmSync(repoDir, { recursive: true, force: true });
    });

    test('slugifyBranchName produces clean max/<slug>-<id> branch names', () => {
        const name = slugifyBranchName('Fix clamp bug in core/sampleMath.js!');
        expect(name).toMatch(/^max\/fix-clamp-bug-in-core-samplemath-js-[a-z0-9]{4}$/);
    });

    test('deliverVerifiedChanges creates a task branch and commits ONLY verified files while leaving unrelated dirty files untouched', () => {
        // Modify both a verified file and an unrelated dirty file (like Codex's uncommitted work)
        fs.writeFileSync(path.join(repoDir, 'core', 'app.js'), 'export const v = 2;\n');
        fs.writeFileSync(path.join(repoDir, 'core', 'unrelated.js'), 'export const u = 999;\n');

        const dm = new DevinDeliveryManager({ repoRoot: repoDir });
        const base = dm.getCurrentBranch();
        const res = dm.deliverVerifiedChanges({
            files: ['core/app.js'],
            taskTitle: 'Update app version to 2',
            createBranch: true,
            commitChanges: true
        });

        expect(res.delivered).toBe(true);
        expect(res.prReady).toBe(true);
        expect(res.branch).toMatch(/^max\/update-app-version-to-2-/);
        expect(res.branch).not.toBe(base);
        expect(res.commitHash).toMatch(/^[a-f0-9]{6,}$/i);
        expect(res.filesCommitted).toEqual(['core/app.js']);
        expect(res.diffStat).toContain('core/app.js');
        expect(res.diffStat).not.toContain('unrelated.js');

        // Unrelated dirty file must still be unstaged and untouched in working tree
        const status = execFileSync('git', ['status', '--porcelain'], { cwd: repoDir, encoding: 'utf8' });
        expect(status).toContain(' M core/unrelated.js');

        const block = dm.formatDeliveryBlock(res);
        expect(block).toContain(res.branch);
        expect(block).toContain(res.commitHash);
    });

    test('deliverVerifiedChanges refuses to commit if unrelated files are already staged', () => {
        fs.writeFileSync(path.join(repoDir, 'core', 'app.js'), 'export const v = 2;\n');
        fs.writeFileSync(path.join(repoDir, 'core', 'unrelated.js'), 'export const u = 2;\n');
        execFileSync('git', ['add', 'core/unrelated.js'], { cwd: repoDir });

        const dm = new DevinDeliveryManager({ repoRoot: repoDir });
        const res = dm.deliverVerifiedChanges({
            files: ['core/app.js'],
            taskTitle: 'Update app',
            createBranch: true
        });
        expect(res.delivered).toBe(false);
        expect(res.reason).toBe('unrelated_staged_files_present');
    });
});
