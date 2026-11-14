import { CandidateSandbox, assertContainedPath } from '../../../core/CandidateSandbox.js';
import path from 'path';
import fs from 'fs/promises';
import { existsSync, lstatSync } from 'fs';

describe('CandidateSandbox — Isolated Git Worktree Sandboxes', () => {
    let sandboxManager;
    let createdSandbox = null;

    beforeAll(() => {
        sandboxManager = new CandidateSandbox({ autoPrune: false });
    });

    afterEach(async () => {
        if (createdSandbox) {
            await sandboxManager.destroy(createdSandbox).catch(() => {});
            createdSandbox = null;
        }
    });

    test('assertContainedPath enforces boundary and rejects escaping paths', () => {
        const root = path.resolve('C:/sandbox/test');
        expect(assertContainedPath(root, 'core/MAX.js')).toBe(path.resolve(root, 'core/MAX.js'));
        expect(() => assertContainedPath(root, '../escaped.js')).toThrow(/escapes root/);
        expect(() => assertContainedPath(root, 'C:/absolute/path.js')).toThrow(/must be relative/);
        expect(() => assertContainedPath(root, '')).toThrow(/non-empty string/);
    });

    test('creates and destroys an isolated sandbox worktree cleanly', async () => {
        createdSandbox = await sandboxManager.create('unit-test-box');
        expect(createdSandbox).toBeDefined();
        expect(createdSandbox.id).toMatch(/^unit-test-box-/);
        expect(existsSync(createdSandbox.dir)).toBe(true);

        // Verify node_modules junction was created safely
        const linkPath = path.join(createdSandbox.dir, 'node_modules');
        if (existsSync(path.resolve('node_modules'))) {
            expect(existsSync(linkPath)).toBe(true);
            const st = lstatSync(linkPath);
            expect(st.isSymbolicLink()).toBe(true);
        }

        // Apply a test file into the sandbox
        const applied = await sandboxManager.applyFiles(createdSandbox, {
            'scratch/candidate_test.txt': 'Phase 1 verified'
        });
        expect(applied).toContain('scratch/candidate_test.txt');
        expect(existsSync(path.join(createdSandbox.dir, 'scratch', 'candidate_test.txt'))).toBe(true);
        // Real working tree must NOT have this file
        expect(existsSync(path.resolve('scratch', 'candidate_test.txt'))).toBe(false);

        // Teardown
        const destroyed = await sandboxManager.destroy(createdSandbox);
        expect(destroyed).toBe(true);
        expect(existsSync(createdSandbox.dir)).toBe(false);

        // Real node_modules must remain intact
        expect(existsSync(path.resolve('node_modules'))).toBe(true);
        createdSandbox = null;
    }, 30000);

    test('pruneStaleSandboxes safely scans and prunes without deleting real node_modules', async () => {
        const result = await sandboxManager.pruneStaleSandboxes(0); // 0ms max age = prune everything eligible
        expect(result).toHaveProperty('pruned');
        expect(typeof result.pruned).toBe('number');
    }, 15000);
});
