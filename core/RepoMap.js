// ═══════════════════════════════════════════════════════════════════════════
// RepoMap.js — Fast, zero-LLM Compact Symbol Index for Devin-style navigation
//
// Scans workspace JS/TS files with mtime caching, extracts exported classes,
// functions, and constants with exact 1-indexed line numbers, and renders a
// compact (~300-500 token) Repo Map ranked by relevance to the current task.
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';

const DEFAULT_SCAN_DIRS = ['core', 'tools', 'server', 'memory', 'scripts', 'src', 'test'];
const SKIP_DIRS = new Set(['node_modules', '.git', '.max', 'archive', 'dist', 'dist-electron', 'coverage', 'logs']);
const CODE_EXT_RE = /\.(?:[cm]?jsx?|tsx?)$/i;

const EXPORT_PATTERNS = [
    /^\s*export\s+(?:default\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/,
    /^\s*export\s+(?:default\s+)?(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)/,
    /^\s*export\s+(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*=/,
    /^\s*(?:async\s+)?function\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*\(/,
    /^\s*class\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:extends\s|\{)/
];

/**
 * Extract top-level/exported symbols with 1-indexed line numbers from source text.
 */
export function extractFileSymbols(content) {
    const lines = String(content || '').split(/\r?\n/);
    const symbols = [];
    const seen = new Set();

    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        const isExport = /^\s*export\b/.test(line);
        for (const re of EXPORT_PATTERNS) {
            const m = line.match(re);
            if (m && m[1]) {
                const name = m[1];
                const key = `${name}:${i + 1}`;
                if (!seen.has(key)) {
                    seen.add(key);
                    symbols.push({ name, line: i + 1, exported: isExport });
                }
                break;
            }
        }
    }

    // Prefer exported symbols first, then top-level declarations
    const exported = symbols.filter(s => s.exported);
    const picked = exported.length > 0 ? exported : symbols;
    return {
        lineCount: lines.length,
        symbols: picked.slice(0, 14)
    };
}

export class RepoMap {
    constructor({ rootDir = process.cwd(), scanDirs = DEFAULT_SCAN_DIRS } = {}) {
        this.rootDir = path.resolve(rootDir);
        this.scanDirs = scanDirs;
        this._cache = new Map(); // relPath -> { mtimeMs, lineCount, symbols }
    }

    _walk(dir, out = [], depth = 0) {
        if (depth > 4 || !fs.existsSync(dir)) return out;
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            return out;
        }
        for (const entry of entries) {
            if (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.')) continue;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                this._walk(full, out, depth + 1);
            } else if (entry.isFile() && CODE_EXT_RE.test(entry.name)) {
                out.push(full);
            }
        }
        return out;
    }

    /**
     * Refresh the mtime-cached symbol index across workspace directories.
     */
    refresh() {
        const files = [];
        for (const d of this.scanDirs) {
            const full = path.join(this.rootDir, d);
            if (fs.existsSync(full)) this._walk(full, files, 0);
        }
        // Also scan root-level JS files if scanDirs didn't find anything (e.g., tiny temp sandboxes)
        if (files.length === 0) {
            this._walk(this.rootDir, files, 0);
        }

        const liveRelPaths = new Set();
        for (const abs of files) {
            const rel = path.relative(this.rootDir, abs).replace(/\\/g, '/');
            liveRelPaths.add(rel);
            try {
                const stat = fs.statSync(abs);
                if (stat.size > 400_000) continue; // skip huge generated bundles
                const cached = this._cache.get(rel);
                if (cached && cached.mtimeMs === stat.mtimeMs) continue;
                const text = fs.readFileSync(abs, 'utf8');
                const { lineCount, symbols } = extractFileSymbols(text);
                this._cache.set(rel, { mtimeMs: stat.mtimeMs, lineCount, symbols });
            } catch {}
        }

        for (const key of this._cache.keys()) {
            if (!liveRelPaths.has(key)) this._cache.delete(key);
        }
        return this._cache.size;
    }

    /**
     * Query the most relevant files & symbol line numbers for a task prompt.
     * Returns a compact string (~300-500 tokens) ready for Turn 1 context.
     */
    buildForTask(taskPrompt, { maxFiles = 8, maxChars = 1400 } = {}) {
        this.refresh();
        if (this._cache.size === 0) return '';

        const text = String(taskPrompt || '');
        const lower = text.toLowerCase();
        const explicitPaths = new Set(
            (text.match(/\b(?:[a-zA-Z0-9_.-]+\/)*[a-zA-Z0-9_.-]+\.(?:[cm]?jsx?|tsx?)\b/g) || [])
                .map(p => p.replace(/\\/g, '/').toLowerCase())
        );
        const terms = [...new Set(
            lower.split(/[^a-z0-9_]+/).filter(w => w.length >= 3 && !['the', 'and', 'for', 'with', 'that', 'this', 'from', 'add', 'fix', 'run', 'test', 'file'].includes(w))
        )];

        const scored = [];
        for (const [rel, info] of this._cache.entries()) {
            const relLower = rel.toLowerCase();
            let score = 0;

            // Strong boost for explicitly named files (or their matching test/source pair)
            if (explicitPaths.has(relLower)) score += 100;
            for (const exp of explicitPaths) {
                const base = path.basename(exp).replace(/\.(test|spec)\./, '.');
                if (relLower.includes(base.replace(/\.[mc]?[jt]sx?$/, ''))) score += 25;
            }

            // Score by path & symbol token overlap
            for (const t of terms) {
                if (relLower.includes(t)) score += 10;
                for (const sym of info.symbols) {
                    if (sym.name.toLowerCase().includes(t)) score += 8;
                }
            }

            if (score > 0 || this._cache.size <= maxFiles) {
                scored.push({ rel, info, score });
            }
        }

        scored.sort((a, b) => b.score - a.score || a.rel.localeCompare(b.rel));
        const top = scored.slice(0, maxFiles);
        if (top.length === 0) return '';

        const lines = ['[REPO MAP — exact file & symbol line numbers]'];
        let total = lines[0].length;
        for (const { rel, info } of top) {
            const symStr = info.symbols.length > 0
                ? info.symbols.slice(0, 8).map(s => `${s.name}:L${s.line}`).join(', ')
                : '(no top-level exports)';
            const entry = `- ${rel} (${info.lineCount}L): ${symStr}`;
            if (total + entry.length + 1 > maxChars) break;
            lines.push(entry);
            total += entry.length + 1;
        }
        return lines.length > 1 ? lines.join('\n') : '';
    }
}
