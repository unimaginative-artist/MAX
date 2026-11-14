// ═══════════════════════════════════════════════════════════════════════════
// CandidateSandbox.js — Isolated git-worktree sandboxes for candidate changes
//
// Every autonomous change (self-edit, generated tool, skill variant, model
// config) is materialised in a throwaway worktree that mirrors the CURRENT
// working tree (HEAD + uncommitted tracked edits + untracked non-ignored
// files). The live daemon's files are never touched until a candidate has
// been scored and accepted.
//
// node_modules is linked (junction on Windows, symlink elsewhere) so the
// sandbox can run tests without a reinstall. The link is always removed
// BEFORE the worktree is deleted so recursive deletes can never traverse
// into the real node_modules.
// ═══════════════════════════════════════════════════════════════════════════

import { execFile } from 'child_process';
import { promisify } from 'util';
import crypto from 'crypto';
import fs from 'fs/promises';
import { existsSync, lstatSync } from 'fs';
import path from 'path';
import os from 'os';

const execFileAsync = promisify(execFile);

const DEFAULT_ROOT = path.join(
    process.env.LOCALAPPDATA || process.env.TEMP || os.tmpdir(),
    'max-candidate-sandboxes'
);

/** Reject any relative path that would escape the sandbox root. */
export function assertContainedPath(root, relPath) {
    if (typeof relPath !== 'string' || !relPath.trim()) {
        throw new Error('Sandbox path must be a non-empty string');
    }
    if (path.isAbsolute(relPath)) {
        throw new Error(`Sandbox path must be relative: ${relPath}`);
    }
    const resolved = path.resolve(root, relPath);
    const rel = path.relative(root, resolved);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new Error(`Sandbox path escapes root: ${relPath}`);
    }
    return resolved;
}

export class CandidateSandbox {
    /**
     * @param {object} opts
     * @param {string} [opts.repoRoot]  main working tree (default: cwd)
     * @param {string} [opts.root]      directory that holds sandboxes
     * @param {boolean} [opts.mirrorWorkingTree] copy dirty + untracked files (default true)
     * @param {Function} [opts.run]     injectable execFile for tests
     */
    constructor({ repoRoot = process.cwd(), root = process.env.MAX_SANDBOX_ROOT || DEFAULT_ROOT, mirrorWorkingTree = true, run = null, autoPrune = true } = {}) {
        this.repoRoot = path.resolve(repoRoot);
        this.root = path.resolve(root);
        this.mirrorWorkingTree = mirrorWorkingTree;
        this._run = run || ((cmd, args, opts) => execFileAsync(cmd, args, { windowsHide: true, maxBuffer: 64 * 1024 * 1024, ...opts }));
        this._active = new Map(); // id -> sandbox
        if (autoPrune) {
            this.pruneStaleSandboxes().catch(() => {});
        }
    }

    async _git(args, cwd = this.repoRoot) {
        const { stdout } = await this._run('git', args, { cwd });
        return String(stdout ?? '');
    }

    /** Files that differ from HEAD in the main tree (tracked changes + untracked non-ignored). */
    async listDirtyFiles() {
        const changed = (await this._git(['diff', '--name-only', 'HEAD'])).split(/\r?\n/).filter(Boolean);
        const untracked = (await this._git(['ls-files', '--others', '--exclude-standard'])).split(/\r?\n/).filter(Boolean);
        return [...new Set([...changed, ...untracked])];
    }

    /**
     * Fingerprint of the current working tree state: HEAD + content hash of dirty files.
     * Used to cache baseline evaluations.
     */
    async stateFingerprint(extraFiles = {}) {
        const head = (await this._git(['rev-parse', 'HEAD'])).trim();
        const hash = crypto.createHash('sha256').update(head);
        const dirty = this.mirrorWorkingTree ? (await this.listDirtyFiles()).sort() : [];
        for (const rel of dirty) {
            hash.update(`\0${rel}\0`);
            try { hash.update(await fs.readFile(path.join(this.repoRoot, rel))); }
            catch { hash.update('<deleted>'); }
        }
        for (const rel of Object.keys(extraFiles).sort()) {
            hash.update(`\0extra:${rel}\0`).update(String(extraFiles[rel]));
        }
        return { head, fingerprint: hash.digest('hex').slice(0, 24) };
    }

    /** Create a sandbox worktree mirroring the current working tree. */
    async create(label = 'candidate') {
        const safeLabel = String(label).replace(/[^a-z0-9_-]/gi, '_').slice(0, 32) || 'candidate';
        const id = `${safeLabel}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
        const dir = path.join(this.root, id);
        await fs.mkdir(this.root, { recursive: true });

        await this._git(['worktree', 'add', '--detach', dir, 'HEAD']);
        const sandbox = { id, dir, createdAt: Date.now(), mirrored: [], nodeModulesLink: null };
        this._active.set(id, sandbox);

        try {
            if (this.mirrorWorkingTree) {
                for (const rel of await this.listDirtyFiles()) {
                    const src = path.join(this.repoRoot, rel);
                    const dest = assertContainedPath(dir, rel);
                    if (existsSync(src)) {
                        const st = lstatSync(src);
                        if (!st.isFile()) continue;
                        await fs.mkdir(path.dirname(dest), { recursive: true });
                        await fs.copyFile(src, dest);
                    } else {
                        await fs.rm(dest, { force: true }); // deleted in working tree
                    }
                    sandbox.mirrored.push(rel);
                }
            }

            const realModules = path.join(this.repoRoot, 'node_modules');
            const linkPath = path.join(dir, 'node_modules');
            if (existsSync(realModules) && !existsSync(linkPath)) {
                await fs.symlink(realModules, linkPath, process.platform === 'win32' ? 'junction' : 'dir');
                sandbox.nodeModulesLink = linkPath;
            }
        } catch (err) {
            await this.destroy(sandbox).catch(() => {});
            throw err;
        }
        return sandbox;
    }

    /** Write candidate file contents into the sandbox. files = { 'core/X.js': 'code' } */
    async applyFiles(sandbox, files = {}) {
        const written = [];
        for (const [rel, content] of Object.entries(files)) {
            const dest = assertContainedPath(sandbox.dir, rel);
            if (path.relative(sandbox.dir, dest).split(path.sep)[0] === 'node_modules') {
                throw new Error(`Refusing to write into node_modules: ${rel}`);
            }
            await fs.mkdir(path.dirname(dest), { recursive: true });
            await fs.writeFile(dest, content, 'utf8');
            written.push(rel);
        }
        return written;
    }

    /** Remove the sandbox. The node_modules link is unlinked first, never traversed. */
    async destroy(sandboxOrId) {
        const sandbox = typeof sandboxOrId === 'string' ? this._active.get(sandboxOrId) : sandboxOrId;
        if (!sandbox) return false;
        const linkPath = path.join(sandbox.dir, 'node_modules');
        try {
            const st = lstatSync(linkPath);
            if (st.isSymbolicLink()) {
                // Junctions report as symbolic links via lstat on Windows; unlink removes the link only.
                await fs.unlink(linkPath);
            }
        } catch { /* link absent */ }

        try {
            await this._git(['worktree', 'remove', '--force', sandbox.dir]);
        } catch {
            // Fall back to manual removal only once we're sure the link is gone.
            if (!existsSync(linkPath)) await fs.rm(sandbox.dir, { recursive: true, force: true }).catch(() => {});
            await this._git(['worktree', 'prune']).catch(() => {});
        }
        this._active.delete(sandbox.id);
        return true;
    }

    async destroyAll() {
        for (const sb of [...this._active.values()]) await this.destroy(sb).catch(() => {});
    }

    /**
     * Prune orphaned or stale sandboxes older than maxAgeMs (default: 1 hour).
     * Unlinks node_modules junctions first to prevent accidental deletion of real node_modules.
     */
    async pruneStaleSandboxes(maxAgeMs = 60 * 60 * 1000) {
        if (!existsSync(this.root)) return { pruned: 0 };
        let pruned = 0;
        const now = Date.now();
        try {
            const entries = await fs.readdir(this.root, { withFileTypes: true }).catch(() => []);
            for (const entry of entries) {
                if (!entry.isDirectory()) continue;
                const dir = path.join(this.root, entry.name);
                try {
                    const st = await fs.stat(dir).catch(() => null);
                    if (st && (now - st.mtimeMs > maxAgeMs)) {
                        const linkPath = path.join(dir, 'node_modules');
                        try {
                            const linkStat = lstatSync(linkPath);
                            if (linkStat.isSymbolicLink()) await fs.unlink(linkPath);
                        } catch {}
                        await this._git(['worktree', 'remove', '--force', dir]).catch(() => {});
                        if (!existsSync(linkPath)) await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
                        pruned++;
                    }
                } catch {}
            }
            await this._git(['worktree', 'prune']).catch(() => {});
        } catch {}
        return { pruned };
    }

    list() {
        return [...this._active.values()].map(({ id, dir, createdAt, mirrored }) => ({ id, dir, createdAt, mirrored: mirrored.length }));
    }
}
