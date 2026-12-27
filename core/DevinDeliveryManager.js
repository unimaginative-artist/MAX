// ═══════════════════════════════════════════════════════════════════════════
// DevinDeliveryManager.js — Safe Git Branch -> Commit -> Diff/PR Delivery
//
// Gives MAX real Devin-style software delivery:
//   - Creates clean task branches (max/<slug>-<id>) without clobbering dirty work
//   - Stages ONLY explicitly verified modified files (never `git add -A`)
//   - Captures exact `git diff --stat` + short commit hash
//   - Formats a crisp branch/commit/diff block for Discord & SOMA handoffs
// ═══════════════════════════════════════════════════════════════════════════

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

function git(repoRoot, args) {
    return execFileSync('git', args, {
        cwd: repoRoot,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'pipe']
    }).trim();
}

export function slugifyBranchName(taskTitle, prefix = 'max') {
    const slug = String(taskTitle || 'task')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 36) || 'task';
    const suffix = Math.random().toString(36).slice(2, 6);
    return `${prefix}/${slug}-${suffix}`;
}

export class DevinDeliveryManager {
    constructor({ repoRoot = process.cwd(), branchPrefix = 'max' } = {}) {
        this.repoRoot = path.resolve(repoRoot);
        this.branchPrefix = branchPrefix;
    }

    getCurrentBranch() {
        try {
            return git(this.repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD']);
        } catch {
            return null;
        }
    }

    /**
     * Collect a targeted diff summary for ONLY the specified files.
     */
    getDiffStat(files = []) {
        const cleanFiles = this._normalizeWorkspaceFiles(files);
        if (cleanFiles.length === 0) return '';
        try {
            const tracked = git(this.repoRoot, ['diff', '--stat', '--', ...cleanFiles]);
            const untracked = git(this.repoRoot, ['status', '--porcelain', '--', ...cleanFiles])
                .split(/\r?\n/)
                .filter(l => l.startsWith('?? '))
                .map(l => ` ${l.slice(3)} | (new file)`)
                .join('\n');
            return [tracked, untracked].filter(Boolean).join('\n').trim();
        } catch {
            return '';
        }
    }

    _normalizeWorkspaceFiles(files = []) {
        const out = [];
        for (const f of Array.isArray(files) ? files : []) {
            if (!f) continue;
            const abs = path.isAbsolute(f) ? path.resolve(f) : path.resolve(this.repoRoot, f);
            if (!abs.toLowerCase().startsWith(this.repoRoot.toLowerCase())) continue;
            if (!fs.existsSync(abs)) continue;
            const rel = path.relative(this.repoRoot, abs).replace(/\\/g, '/');
            if (rel && !rel.startsWith('..') && !out.includes(rel)) out.push(rel);
        }
        return out;
    }

    /**
     * Deliver verified file changes cleanly:
     *   - Optionally switches to a fresh `max/<slug>-<id>` branch
     *   - Stages ONLY the verified `files` (never touches unrelated uncommitted files!)
     *   - Commits with a clean message and returns branch, commitHash, and diffStat
     */
    deliverVerifiedChanges({
        files = [],
        taskTitle = 'verified change',
        summary = '',
        createBranch = true,
        commitChanges = true
    } = {}) {
        const cleanFiles = this._normalizeWorkspaceFiles(files);
        if (cleanFiles.length === 0) {
            return { delivered: false, reason: 'no_verified_files', filesCommitted: [] };
        }

        const baseBranch = this.getCurrentBranch();
        if (!baseBranch) {
            return { delivered: false, reason: 'not_a_git_repo', filesCommitted: [] };
        }

        const diffStatBefore = this.getDiffStat(cleanFiles);
        if (!commitChanges) {
            return {
                delivered: true,
                branch: baseBranch,
                baseBranch,
                commitHash: null,
                diffStat: diffStatBefore,
                filesCommitted: cleanFiles,
                prReady: false
            };
        }

        // Refuse to auto-commit if unrelated files are already staged in the index
        const alreadyStaged = git(this.repoRoot, ['diff', '--cached', '--name-only'])
            .split(/\r?\n/)
            .map(s => s.trim())
            .filter(Boolean);
        const unrelatedStaged = alreadyStaged.filter(f => !cleanFiles.includes(f.replace(/\\/g, '/')));
        if (unrelatedStaged.length > 0) {
            return {
                delivered: false,
                reason: 'unrelated_staged_files_present',
                unrelatedStaged,
                branch: baseBranch,
                baseBranch,
                diffStat: diffStatBefore,
                filesCommitted: []
            };
        }

        let targetBranch = baseBranch;
        if (createBranch) {
            targetBranch = slugifyBranchName(taskTitle, this.branchPrefix);
            git(this.repoRoot, ['checkout', '-b', targetBranch]);
        }

        git(this.repoRoot, ['add', '--', ...cleanFiles]);
        const stagedStat = git(this.repoRoot, ['diff', '--cached', '--stat']);
        if (!stagedStat) {
            return {
                delivered: false,
                reason: 'no_effective_diff',
                branch: targetBranch,
                baseBranch,
                diffStat: '',
                filesCommitted: []
            };
        }

        const cleanTitle = String(taskTitle || 'verified fix').replace(/\s+/g, ' ').trim().slice(0, 72);
        const commitMsg = summary
            ? `feat(max): ${cleanTitle}\n\n${String(summary).slice(0, 400)}`
            : `feat(max): ${cleanTitle}`;
        git(this.repoRoot, ['commit', '-m', commitMsg]);
        const commitHash = git(this.repoRoot, ['rev-parse', '--short', 'HEAD']);

        return {
            delivered: true,
            branch: targetBranch,
            baseBranch,
            commitHash,
            diffStat: stagedStat,
            filesCommitted: cleanFiles,
            prReady: createBranch && targetBranch !== baseBranch
        };
    }

    formatDeliveryBlock(delivery) {
        if (!delivery?.delivered) {
            return `Delivery: skipped (${delivery?.reason || 'no changes'})`;
        }
        const lines = [
            `Branch: \`${delivery.branch}\`${delivery.commitHash ? ` | Commit: \`${delivery.commitHash}\`` : ''}${delivery.prReady ? ` (ready to merge into \`${delivery.baseBranch}\`)` : ''}`
        ];
        if (delivery.diffStat) {
            lines.push(`Diff:\n\`\`\`\n${delivery.diffStat.slice(0, 500)}\n\`\`\``);
        }
        return lines.join('\n');
    }
}
