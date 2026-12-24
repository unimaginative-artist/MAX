// ═══════════════════════════════════════════════════════════════════════════
// FileTools.js — read, write, list, search files
// ═══════════════════════════════════════════════════════════════════════════

import { candidatePath, engineering } from '../core/EngineeringWorkspace.js';
import fs   from 'fs/promises';
import path  from 'path';
import { execFileSync } from 'child_process';

export function assertSafeWorkspacePath(targetPath) {
    const raw = (targetPath && typeof targetPath === 'object')
        ? (targetPath.filePath || targetPath.path || targetPath.file || targetPath.filename || targetPath.targetPath || '')
        : targetPath;
    if (!raw || typeof raw !== 'string') {
        throw new Error('Invalid path: path must be a non-empty string');
    }
    if (engineering.getStore()) return candidatePath(raw);
    const root = path.resolve(process.cwd());
    const resolved = path.resolve(root, raw);
    const rel = path.relative(root, resolved);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new Error(`Path traversal denied: ${raw} is outside workspace root`);
    }
    return resolved;
}

/**
 * Resolve the directory parameter of list/search/grep across common aliases
 * ("dir", "directory", "path", "folder"). Reject conflicting values.
 */
export function pickDirParam({ dir, directory, path: dirPath, folder } = {}) {
    const given = [['dir', dir], ['directory', directory], ['path', dirPath], ['folder', folder]]
        .filter(([, v]) => v !== undefined && v !== null && v !== '');
    const values = [...new Set(given.map(([, v]) => v))];
    if (values.length > 1) {
        return { error: `Conflicting directory parameters: ${given.map(([k, v]) => `${k}=${JSON.stringify(v)}`).join(', ')}. Give one ("dir").` };
    }
    return { dir: values.length ? values[0] : '.' };
}

export const FileTools = {
    name: 'file',
    description: 'Read, write, list, and search files on disk',

    actions: {
        async read(params = {}) {
            const { maxLines = 500, maxBytes = 10 * 1024 * 1024, startLine = null, endLine = null } = params;
            let filePath = params.filePath || params.path || params.file || params.filename || params.targetPath;
            try {
                filePath = assertSafeWorkspacePath(filePath);
            } catch (err) {
                return { success: false, error: err.message };
            }
            const stat = await fs.stat(filePath).catch(() => null);
            if (!stat) return { success: false, error: `File not found: ${filePath}` };

            // For large files without line-range request: read only first maxBytes
            if (stat.size > maxBytes && startLine === null && endLine === null) {
                const fd  = await fs.open(filePath, 'r');
                const buf = Buffer.alloc(maxBytes);
                const { bytesRead } = await fd.read(buf, 0, maxBytes, 0);
                await fd.close();
                const partial = buf.slice(0, bytesRead).toString('utf8');
                const lines   = partial.split('\n').slice(0, maxLines);
                return {
                    success:   true,
                    path:      filePath,
                    content:   lines.join('\n') + `\n... (file truncated — ${(stat.size / 1024 / 1024).toFixed(1)}MB exceeds ${maxBytes / 1024 / 1024}MB limit)`,
                    lines:     lines.length,
                    truncated: true,
                    sizeMB:    (stat.size / 1024 / 1024).toFixed(1)
                };
            }

            const content  = await fs.readFile(filePath, 'utf8');
            const allLines = content.split('\n');

            // Line-range subset — returns only the requested window
            if (startLine !== null || endLine !== null) {
                const from = Math.max(0, (startLine || 1) - 1);
                const to   = endLine ? Math.min(endLine, allLines.length) : allLines.length;
                return {
                    success:   true,
                    path:      filePath,
                    content:   allLines.slice(from, to).join('\n'),
                    totalLines: allLines.length,
                    startLine: from + 1,
                    endLine:   to,
                    truncated: false
                };
            }

            const truncated = allLines.length > maxLines;
            return {
                success:   true,
                path:      filePath,
                content:   truncated ? allLines.slice(0, maxLines).join('\n') + `\n... (${allLines.length - maxLines} more lines)` : content,
                lines:     allLines.length,
                truncated
            };
        },

        async write(params = {}) {
            const { content, append = false, aegisOverride = false } = params;
            let filePath = params.filePath || params.path || params.file || params.filename || params.targetPath;
            try {
                filePath = assertSafeWorkspacePath(filePath);
            } catch (err) {
                return { success: false, error: err.message };
            }
            if (!aegisOverride) {
                const misplacedErr = _isMisplacedTestFilePath(filePath);
                if (misplacedErr) {
                    return { success: false, path: filePath, error: misplacedErr };
                }
            }
            const dir = path.dirname(filePath);
            await fs.mkdir(dir, { recursive: true });

            const textContent = String(content ?? '');
            const original = !append ? await fs.readFile(filePath, 'utf8').catch(() => null) : null;

            // ── AEGIS + Poseidon Guard: block full-rewrites that truncate or delete signatures ──
            if (!append && original !== null) {
                const guardError = _checkPoseidonIntegrity(filePath, original, textContent, {
                    aegisOverride,
                    checkSignatures: true
                });
                if (guardError) {
                    return { success: false, path: filePath, error: guardError };
                }
            }

            if (append) {
                await fs.appendFile(filePath, textContent, 'utf8');
            } else {
                await fs.writeFile(filePath, textContent, 'utf8');
                const syntaxError = verifySyntax(filePath, textContent);
                if (syntaxError) {
                    if (original !== null) {
                        await fs.writeFile(filePath, original, 'utf8');
                    } else {
                        await fs.unlink(filePath).catch(() => {});
                    }
                    return { success: false, path: filePath, error: `Syntax error after write — reverted: ${syntaxError}` };
                }
            }

            return { success: true, path: filePath, bytes: Buffer.byteLength(textContent) };
        },

        async replace(params = {}) {
            const { oldText, newText, all = false, aegisOverride = false } = params;
            let filePath = params.filePath || params.path || params.file || params.filename || params.targetPath;
            try {
                filePath = assertSafeWorkspacePath(filePath);
            } catch (err) {
                return { success: false, error: err.message };
            }
            const content = await fs.readFile(filePath, 'utf8').catch(() => null);
            if (content === null) return { success: false, error: `File not found: ${filePath}` };

            const applyVerifiedUpdate = async (updated, replacedLabel) => {
                const guardError = _checkPoseidonIntegrity(filePath, content, updated, {
                    aegisOverride,
                    checkSignatures: false
                });
                if (guardError) {
                    return { success: false, path: filePath, error: guardError };
                }
                await fs.writeFile(filePath, updated, 'utf8');
                const syntaxError = verifySyntax(filePath, updated);
                if (syntaxError) {
                    await fs.writeFile(filePath, content, 'utf8');
                    return { success: false, path: filePath, error: `Syntax error after replace — reverted: ${syntaxError}` };
                }
                return {
                    success: true,
                    path: filePath,
                    replaced: replacedLabel,
                    delta: String(newText ?? '').length - String(oldText ?? '').length
                };
            };

            // Exact match first
            if (content.includes(oldText)) {
                const updated = all
                    ? content.split(oldText).join(newText)
                    : content.replace(oldText, newText);
                return applyVerifiedUpdate(updated, all ? 'all occurrences' : 'first occurrence');
            }

            // Fuzzy fallback: normalize line endings + trailing whitespace on each line
            const normalize = (s) => s.replace(/\r\n/g, '\n').replace(/[ \t]+\n/g, '\n');
            const normContent  = normalize(content);
            const normOldText  = normalize(oldText);

            if (normContent.includes(normOldText)) {
                const updated = normContent.replace(normOldText, normalize(newText));
                return applyVerifiedUpdate(updated, 'first occurrence (normalized whitespace)');
            }

            // Return a helpful snippet so the LLM can correct its oldText
            const lines     = content.split('\n');
            const firstLine = oldText.split('\n')[0].trim();
            const nearby    = lines
                .map((l, i) => ({ i, l }))
                .filter(({ l }) => l.includes(firstLine.slice(0, 30)))
                .slice(0, 3)
                .map(({ i, l }) => `  line ${i + 1}: ${l.slice(0, 120)}`);

            const hint = nearby.length > 0
                ? `\nNearest matches:\n${nearby.join('\n')}`
                : '\nNo similar lines found — verify the file path and content.';

            return {
                success: false,
                error: `Target text not found in ${filePath}. Check that whitespace/indentation matches exactly.${hint}`
            };
        },

        async list(params = {}) {
            const { pattern = null, recursive = false } = params;
            const picked = pickDirParam(params);
            if (picked.error) return { success: false, error: picked.error };
            let dir = picked.dir;
            try {
                dir = assertSafeWorkspacePath(dir);
            } catch (err) {
                return { success: false, error: err.message };
            }
            async function walk(d, depth = 0) {
                const entries = await fs.readdir(d, { withFileTypes: true });
                const results = [];
                for (const e of entries) {
                    const fullPath = path.join(d, e.name);
                    if (e.isDirectory()) {
                        if (!pattern || e.name.includes(pattern)) {
                            results.push(fullPath + path.sep);
                        }
                        if (recursive && depth < 3) {
                            results.push(...await walk(fullPath, depth + 1));
                        }
                    } else {
                        if (!pattern || e.name.includes(pattern)) {
                            results.push(fullPath);
                        }
                    }
                }
                return results;
            }
            const files = await walk(dir);
            return { success: true, dir, files: files.slice(0, 200), total: files.length };
        },

        async search(params = {}) {
            const { query, filePattern = null } = params;
            const picked = pickDirParam(params);
            if (picked.error) return { success: false, error: picked.error };
            let dir = picked.dir;
            try {
                dir = assertSafeWorkspacePath(dir);
            } catch (err) {
                return { success: false, error: err.message };
            }
            const results = [];
            async function walk(d) {
                const entries = await fs.readdir(d, { withFileTypes: true }).catch(() => []);
                for (const e of entries) {
                    const fullPath = path.join(d, e.name);
                    if (e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') {
                        await walk(fullPath);
                    } else if (e.isFile()) {
                        if (filePattern && !fullPath.endsWith(filePattern)) continue;
                        try {
                            // Skip large files in search — they'd flood results and eat memory
                            const fileStat = await fs.stat(fullPath).catch(() => null);
                            if (!fileStat || fileStat.size > 5 * 1024 * 1024) continue;
                            const content = await fs.readFile(fullPath, 'utf8');
                            const lines = content.split('\n');
                            lines.forEach((line, i) => {
                                if (line.toLowerCase().includes(query.toLowerCase())) {
                                    results.push({ file: fullPath, line: i + 1, text: line.trim() });
                                }
                            });
                        } catch { /* binary or unreadable — skip */ }
                    }
                }
            }
            await walk(dir);
            return { success: true, query, matches: results.slice(0, 100), total: results.length };
        },

        async grep({ dir, directory, path: dirPath, folder, pattern, filePattern = null, maxResults = 150, ignoreCase = false }) {
            const picked = pickDirParam({ dir, directory, path: dirPath, folder });
            if (picked.error) return { success: false, error: picked.error };
            dir = picked.dir;
            try {
                dir = assertSafeWorkspacePath(dir);
            } catch (err) {
                return { success: false, error: err.message };
            }
            if (!pattern) return { success: false, error: 'pattern is required' };
            let regex;
            try {
                regex = new RegExp(pattern, ignoreCase ? 'i' : '');
            } catch (e) {
                return { success: false, error: `Invalid regex: ${e.message}` };
            }

            const results = [];

            async function walk(d) {
                if (results.length >= maxResults) return;
                const entries = await fs.readdir(d, { withFileTypes: true }).catch(() => []);
                for (const e of entries) {
                    if (results.length >= maxResults) break;
                    const fullPath = path.join(d, e.name);
                    if (e.isDirectory()) {
                        if (!e.name.startsWith('.') && e.name !== 'node_modules' && e.name !== 'dist' && e.name !== '.max') {
                            await walk(fullPath);
                        }
                    } else if (e.isFile()) {
                        if (filePattern) {
                            // filePattern can be an extension (.js) or substring (Brain)
                            const matches = filePattern.startsWith('.')
                                ? e.name.endsWith(filePattern)
                                : fullPath.includes(filePattern);
                            if (!matches) continue;
                        }
                        try {
                            const fileStat = await fs.stat(fullPath).catch(() => null);
                            if (!fileStat || fileStat.size > 2 * 1024 * 1024) continue;
                            const content = await fs.readFile(fullPath, 'utf8');
                            const lines = content.split('\n');
                            lines.forEach((line, i) => {
                                if (results.length < maxResults && regex.test(line)) {
                                    results.push({ file: fullPath, line: i + 1, text: line.trim().slice(0, 200) });
                                }
                            });
                        } catch { /* binary or unreadable — skip */ }
                    }
                }
            }

            await walk(dir);
            return { success: true, pattern, matches: results, total: results.length };
        },

        // ── patch ─────────────────────────────────────────────────────────
        // Anchor-based surgical editing — designed for LLM use.
        // Much easier to generate correctly than unified diff.
        //
        // Each hunk specifies:
        //   anchor    — substring to locate the insertion point
        //   position  — 'after' (default) | 'before' | 'replace' | 'append'
        //   content   — new code to insert / replacement text
        //   range     — for 'replace': lines to remove starting at anchor (default 1)
        //
        // Example:
        //   TOOL:file:patch:{"filePath":"extended.js","hunks":[
        //     {"anchor":"import { DiscoverySwarm }","position":"after",
        //      "content":"import { ProactiveCouncil } from './ProactiveCouncil.js';"}
        //   ]}
        async patch(params = {}) {
            const { hunks = [], blocks = null, createIfMissing = false, aegisOverride = false } = params;
            let filePath = params.filePath || params.path || params.file || params.filename || params.targetPath;
            try {
                filePath = assertSafeWorkspacePath(filePath);
            } catch (err) {
                return { success: false, error: err.message };
            }
            if (createIfMissing && !aegisOverride) {
                const misplacedErr = _isMisplacedTestFilePath(filePath);
                if (misplacedErr) {
                    return { success: false, path: filePath, error: misplacedErr };
                }
            }

            // Support top-level single-edit shorthand: { filePath, search/find/oldStr, replace } OR { filePath, anchor, content }
            let effectiveBlocks = Array.isArray(blocks) ? blocks : null;
            let effectiveHunks = Array.isArray(hunks) ? hunks : [];
            const hasBlocks = Array.isArray(effectiveBlocks) && effectiveBlocks.length > 0;
            const hasHunks = effectiveHunks.length > 0;
            const shorthandFind = params.search ?? params.find ?? params.oldStr ?? params.oldText;
            if (!hasBlocks && !hasHunks && typeof shorthandFind === 'string' && shorthandFind.length > 0) {
                effectiveBlocks = [{
                    find: shorthandFind,
                    replace: String(params.replace ?? params.newStr ?? params.newText ?? params.content ?? '')
                }];
            } else if (!hasBlocks && !hasHunks && typeof params.anchor === 'string' && params.anchor.length > 0) {
                const shorthandPos = params.position || 'replace';
                if (shorthandPos === 'replace' && params.range === undefined) {
                    effectiveBlocks = [{
                        find: params.anchor,
                        replace: String(params.content ?? params.replace ?? '')
                    }];
                } else {
                    effectiveHunks = [{
                        anchor: params.anchor,
                        position: shorthandPos,
                        content: String(params.content ?? params.replace ?? ''),
                        range: params.range ?? 1
                    }];
                }
            } else if (!hasBlocks && !hasHunks && params.position === 'append' && params.content !== undefined) {
                effectiveHunks = [{
                    position: 'append',
                    content: String(params.content)
                }];
            }

            // Mode A: Block find/replace patching ({ filePath, blocks: [{ find, replace }] })
            if (Array.isArray(effectiveBlocks) && effectiveBlocks.length > 0 && effectiveHunks.length === 0) {
                const original = await fs.readFile(filePath, 'utf8').catch(() => null);
                if (original === null) return { success: false, error: `File not found: ${filePath}` };

                let working = original;
                let changes = 0;
                const appliedBlocks = [];
                const normalize = (s) => s.replace(/\r\n/g, '\n');

                for (const block of effectiveBlocks) {
                    const findText = block?.find ?? block?.search ?? block?.oldStr ?? block?.oldText;
                    if (!block || typeof findText !== 'string' || !findText) continue;
                    const replacement = String(block.replace ?? block.newStr ?? block.newText ?? '');
                    if (working.includes(findText)) {
                        working = working.replace(findText, replacement);
                        changes++;
                        appliedBlocks.push(findText.split('\n')[0].trim());
                    } else if (normalize(working).includes(normalize(findText))) {
                        working = normalize(working).replace(normalize(findText), normalize(replacement));
                        changes++;
                        appliedBlocks.push(findText.split('\n')[0].trim());
                    }
                }

                if (changes === 0) {
                    const tailLines = original.split('\n').slice(-15).join('\n');
                    return {
                        success: false,
                        error: `No blocks matched. Check your search context.\nLast 15 lines of ${path.basename(filePath)}:\n${tailLines}`
                    };
                }

                const guardError = _checkPoseidonIntegrity(filePath, original, working, {
                    aegisOverride,
                    checkSignatures: false
                });
                if (guardError) {
                    return { success: false, path: filePath, error: guardError };
                }

                await fs.writeFile(filePath, working, 'utf8');
                const syntaxError = verifySyntax(filePath, working);
                if (syntaxError) {
                    await fs.writeFile(filePath, original, 'utf8');
                    return { success: false, path: filePath, error: `Syntax error after block patch — reverted: ${syntaxError}` };
                }

                return {
                    success: true,
                    path: filePath,
                    patchesApplied: changes,
                    blocks: appliedBlocks
                };
            }

            // Mode B: Anchor-based hunk patching ({ filePath, hunks: [{ anchor, position, content, range }] })
            if (!Array.isArray(effectiveHunks) || effectiveHunks.length === 0) {
                return { success: false, error: 'hunks or blocks must be a non-empty array' };
            }

            let content = await fs.readFile(filePath, 'utf8').catch(async (err) => {
                if (err.code === 'ENOENT' && createIfMissing) {
                    await fs.mkdir(path.dirname(filePath), { recursive: true });
                    return '';
                }
                return null;
            });
            if (content === null) return { success: false, error: `File not found: ${filePath}` };

            let lines         = content.split('\n');
            const hunkResults = [];

            for (let h = 0; h < effectiveHunks.length; h++) {
                const { anchor, position = 'after', content: newContent = '', range = 1 } = effectiveHunks[h];

                // append — no anchor needed
                if (position === 'append') {
                    lines.push(...(newContent === '' ? [''] : newContent.split('\n')));
                    hunkResults.push({ hunk: h, applied: true, position: 'append' });
                    continue;
                }

                if (!anchor) {
                    hunkResults.push({ hunk: h, applied: false, error: 'anchor required for non-append positions' });
                    continue;
                }

                // Find anchor — exact substring first, then trimmed
                let anchorIdx = lines.findIndex(l => l.includes(anchor));
                if (anchorIdx === -1) anchorIdx = lines.findIndex(l => l.trim() === anchor.trim());

                if (anchorIdx === -1) {
                    hunkResults.push({
                        hunk: h, applied: false,
                        error: `Anchor not found: "${anchor.slice(0, 80)}". Use file:grep to locate exact content.`,
                    });
                    continue;
                }

                const newLines = newContent === '' ? [] : newContent.split('\n');

                if (position === 'after')        lines.splice(anchorIdx + 1, 0, ...newLines);
                else if (position === 'before')  lines.splice(anchorIdx, 0, ...newLines);
                else if (position === 'replace') lines.splice(anchorIdx, Math.max(1, range), ...newLines);
                else {
                    hunkResults.push({ hunk: h, applied: false, error: `Unknown position: ${position}` });
                    continue;
                }

                hunkResults.push({ hunk: h, applied: true, anchorLine: anchorIdx + 1, position });
            }

            const applied = hunkResults.filter(r => r.applied).length;
            const failed  = hunkResults.filter(r => !r.applied).length;

            const updated = lines.join('\n');
            const guardError = _checkPoseidonIntegrity(filePath, content, updated, {
                aegisOverride,
                checkSignatures: false
            });
            if (guardError) {
                return { success: false, path: filePath, error: guardError, hunkResults };
            }

            await fs.writeFile(filePath, updated, 'utf8');

            const syntaxError = verifySyntax(filePath, updated);
            if (syntaxError) {
                await fs.writeFile(filePath, content, 'utf8');  // revert
                return { success: false, path: filePath, error: `Syntax error after patch — reverted: ${syntaxError}`, hunkResults };
            }

            return {
                success:      failed === 0,
                path:         filePath,
                totalLines:   lines.length,
                hunksApplied: applied,
                hunksFailed:  failed,
                hunksTotal:   effectiveHunks.length,
                hunkResults,
                warning:      failed > 0 ? `${failed} hunk(s) failed — file written with successful hunks only` : undefined,
            };
        },

        async delete(params = {}) {
            let filePath = params.filePath || params.path || params.file || params.filename || params.targetPath;
            try {
                filePath = assertSafeWorkspacePath(filePath);
            } catch (err) {
                return { success: false, error: err.message };
            }
            await fs.unlink(filePath);
            return { success: true, deleted: filePath };
        }
    }
};

const NON_TEST_SOURCE_ROOT_RE = /^(?:core|tools|server|memory|agents|archive)\//i;
const TEST_FILE_SUFFIX_RE = /\.(?:test|spec)\.[mc]?[jt]sx?$/i;
const JS_METHOD_SKIP_KEYWORDS = new Set([
    'if', 'else', 'for', 'while', 'do', 'switch', 'case', 'catch', 'finally',
    'return', 'throw', 'typeof', 'delete', 'void', 'new', 'super', 'import', 'await', 'function'
]);

function _isMisplacedTestFilePath(filePath) {
    const rel = path.relative(engineering.getStore()?.dir || path.resolve(process.cwd()), filePath).replace(/\\/g, '/');
    if (TEST_FILE_SUFFIX_RE.test(rel) && NON_TEST_SOURCE_ROOT_RE.test(rel)) {
        return `[AEGIS] Misplaced test file blocked (${rel}): place unit tests under test/unit/... instead of production directories.`;
    }
    return null;
}

function _countNonEmptyLines(text) {
    return String(text || '')
        .split('\n')
        .filter(line => line.trim().length > 0)
        .length;
}

function _checkPoseidonIntegrity(filePath, original, updated, { aegisOverride = false, checkSignatures = false } = {}) {
    if (aegisOverride || original === null || original === undefined) return null;

    const nonEmptyBefore = _countNonEmptyLines(original);
    const nonEmptyAfter  = _countNonEmptyLines(updated);
    if (nonEmptyBefore >= 25 && nonEmptyAfter < Math.floor(nonEmptyBefore * 0.85)) {
        const dropPct = (((nonEmptyBefore - nonEmptyAfter) / nonEmptyBefore) * 100).toFixed(1);
        return (
            `[POSEIDON] Edit blocked on ${path.basename(filePath)} — non-empty line count dropped by ${dropPct}% ` +
            `(${nonEmptyBefore} -> ${nonEmptyAfter} lines, >15% threshold). ` +
            `Use surgical file:patch blocks/hunks or pass aegisOverride:true if deletion is intentional.`
        );
    }

    if (checkSignatures && original.split('\n').length >= 35) {
        const before  = _aegisExtractSignatures(original);
        const after   = _aegisExtractSignatures(updated);
        const missing = [...before].filter(sig => !after.has(sig));
        if (missing.length > 0) {
            return (
                `[AEGIS] Write blocked on ${path.basename(filePath)} — would delete ${missing.length} signature(s):\n` +
                missing.map(s => `  • ${s}`).join('\n') +
                `\n\nUse file:replace or file:patch for surgical edits on existing files. ` +
                `Pass aegisOverride:true only if deletion is intentional.`
            );
        }
    }

    return null;
}

// ─── AEGIS: extract structural signatures (routes, functions, classes, methods, exports) ──
// Used to detect when a full-rewrite would silently delete load-bearing code.
function _aegisExtractSignatures(content) {
    const sigs = new Set();
    // HTTP route registrations
    for (const m of content.matchAll(/\.\s*(get|post|put|patch|delete|use)\s*\(\s*['"`]([^'"`]+)['"`]/gi)) {
        sigs.add(`route:${m[1].toUpperCase()}:${m[2]}`);
    }
    // Named function declarations
    for (const m of content.matchAll(/(?:async\s+)?function\s+(\w+)\s*\(/g)) {
        sigs.add(`fn:${m[1]}`);
    }
    // Class declarations
    for (const m of content.matchAll(/\bclass\s+(\w+)/g)) {
        sigs.add(`class:${m[1]}`);
    }
    // ES6 class method declarations (indented methods inside classes)
    for (const m of content.matchAll(/^[ \t]+(?:static\s+)?(?:async\s+)?(?:get\s+|set\s+)?([A-Za-z_$][\w$]*)\s*\([^;{}]*\)\s*\{/gm)) {
        const name = m[1];
        if (!JS_METHOD_SKIP_KEYWORDS.has(name) && name !== 'constructor') {
            sigs.add(`method:${name}`);
        }
    }
    // Top-level exports
    for (const m of content.matchAll(/^export\s+(?:default\s+)?(?:async\s+function|function|class|const)\s+(\w+)/gm)) {
        sigs.add(`export:${m[1]}`);
    }
    return sigs;
}

// ─── Syntax verifier — called after write/replace ─────────────────────────
// Returns null if OK, or an error string describing the problem.
// Reverts happen in the callers.
function verifySyntax(filePath, content) {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.json') {
        try { JSON.parse(content); } catch (e) { return e.message; }
    } else if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
        try {
            // node --check via current runtime binary is the reliable way to verify ESM syntax
            execFileSync(process.execPath, ['--check', filePath], { stdio: 'ignore', windowsHide: true });
        } catch (e) {
            return `Syntax check failed: ${e.message}`;
        }
    }
    return null;
}
