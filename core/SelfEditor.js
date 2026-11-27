// ═══════════════════════════════════════════════════════════════════════════
// SelfEditor.js — MAX's self-modification capability
//
// Lets MAX read, propose edits to, validate, and (with human approval) replace
// his own source files. The pipeline:
//
//   1. Read source file
//   2. Brain generates modified version (full file replacement)
//   3. Stage to .max/staging/ — never touches originals yet
//   4. Syntax check: node --check <staged>
//   5. Import test: child process dynamic import — catches runtime errors
//   6. Open VS Code diff (original ↔ staged) for human review
//   7. Human types /self commit → backup original → replace
//         or types /self rollback → discard staged
//
// Security:
//   - Only paths within PROJECT_ROOT are allowed (no path traversal)
//   - Commit always backs up original to .max/backups/ first
//   - Agent tools can read/propose/test — but NOT commit (human gate)
// ═══════════════════════════════════════════════════════════════════════════

import fs          from 'fs/promises';
import { existsSync } from 'fs';
import path        from 'path';
import zlib        from 'node:zlib';
import { spawn }   from 'child_process';
import { Linter }  from 'eslint';
import { SandboxTool } from '../tools/SandboxTool.js';

const PROJECT_ROOT = process.cwd();
const STAGING_DIR  = path.join(PROJECT_ROOT, '.max', 'staging');
const BACKUP_DIR   = path.join(PROJECT_ROOT, '.max', 'backups');

export class SelfEditor {
    constructor() {
        this._staged = new Map();  // relPath → { stagePath, newCode }
    }

    async initialize() {
        await fs.mkdir(STAGING_DIR, { recursive: true });
        await fs.mkdir(BACKUP_DIR,  { recursive: true });
        console.log('[SelfEditor] ✅ Ready');
    }

    // ─── Read a source file ───────────────────────────────────────────────
    async readSource(relPath) {
        const abs = this._resolve(relPath);

        let code;
        try {
            code = await fs.readFile(abs, 'utf8');
        } catch (err) {
            const errCode = (err && err.code) ? err.code : 'UNKNOWN';
            const errMsg  = (err && err.message) ? err.message : String(err);

            const wrapped = new Error(
                `SelfEditor.readSource failed to read "${relPath}" ` +
                `(resolved: ${abs}) [${errCode}]: ${errMsg}`
            );
            wrapped.code    = errCode;   // ENOENT / EACCES / EISDIR / …
            wrapped.path    = abs;       // resolved absolute path
            wrapped.relPath = relPath;   // caller-supplied path, for logging
            wrapped.cause   = err;       // original rejection

            throw wrapped;
        }

        return { path: relPath, code, lines: code.split('\n').length };
    }

    // ─── Extract an 80-120 line window so prompts fit in 4K VRAM ──────────
    extractTargetWindow(code, instruction = '', options = {}) {
        const lines = code.split('\n');
        const totalLines = lines.length;
        const windowSize = Number(options.windowSize) || 75;

        if (totalLines <= 140) {
            return {
                windowCode: code,
                startLine: 1,
                endLine: totalLines,
                totalLines,
                importsContext: '',
                isFullFile: true
            };
        }

        const importsContext = lines
            .slice(0, 35)
            .filter(l => /^\s*(import\s|const\s+\{.*\}\s*=\s*require)/.test(l))
            .slice(0, 12)
            .join('\n');

        // 1. Explicit line window from stack trace or diagnostic scanner
        const lineMatch = String(instruction).match(/(?:line|L)(\d{1,5})/i);
        const explicitStart = Number(options.startLine) || (lineMatch ? Math.max(1, Number(lineMatch[1]) - 35) : 0);
        if (explicitStart > 0) {
            const startLine = Math.max(1, Math.min(explicitStart, totalLines - windowSize + 1));
            const endLine = Math.min(totalLines, Number(options.endLine) || (startLine + windowSize - 1));
            return {
                windowCode: lines.slice(startLine - 1, endLine).join('\n'),
                startLine,
                endLine,
                totalLines,
                importsContext,
                isFullFile: false
            };
        }

        // 2. Keyword & identifier scoring across sliding windows
        const stopWords = new Set([
            'the', 'and', 'for', 'with', 'that', 'this', 'from', 'into', 'when', 'where',
            'file', 'code', 'function', 'method', 'class', 'should', 'must', 'make', 'update',
            'fix', 'error', 'issue', 'improve', 'core', 'add', 'ensure', 'return', 'async'
        ]);
        const rawTokens = String(instruction)
            .replace(/[^a-zA-Z0-9_$.]/g, ' ')
            .split(/\s+/)
            .filter(t => t.length >= 3 && !stopWords.has(t.toLowerCase()));

        // 2. Direct method/function definition match (places signature near top of window so full body is included)
        for (const tok of rawTokens) {
            if (!tok || tok.length < 4) continue;
            const escaped = tok.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
            const defRegex = new RegExp(`^\\s*(?:async\\s+)?(?:function\\s+)?${escaped}\\s*\\(`, 'i');
            const defIdx = lines.findIndex(l => defRegex.test(l));
            if (defIdx !== -1) {
                const startLine = Math.max(1, Math.min(defIdx + 1 - 15, totalLines - windowSize + 1));
                const endLine = Math.min(totalLines, startLine + windowSize - 1);
                return {
                    windowCode: lines.slice(startLine - 1, endLine).join('\n'),
                    startLine,
                    endLine,
                    totalLines,
                    importsContext,
                    isFullFile: false
                };
            }
        }

        // 3. Keyword & identifier scoring across sliding windows
        let bestStart = 1;
        let bestScore = -1;
        const step = 20;

        for (let start = 0; start < totalLines; start += step) {
            const end = Math.min(totalLines, start + windowSize);
            const sliceLines = lines.slice(start, end);
            const sliceText = sliceLines.join('\n');
            const coreSliceText = sliceLines.slice(0, Math.floor(windowSize * 0.75)).join('\n');
            let score = 0;

            for (const tok of rawTokens) {
                if (!tok) continue;
                const isCamelOrSymbol = /[A-Z_.]/.test(tok);
                if (coreSliceText.includes(tok)) {
                    score += isCamelOrSymbol ? 8 : 3;
                } else if (sliceText.includes(tok)) {
                    score += isCamelOrSymbol ? 4 : 1;
                } else if (sliceText.toLowerCase().includes(tok.toLowerCase())) {
                    score += 1;
                }
            }

            if (score > bestScore) {
                bestScore = score;
                bestStart = start + 1;
            }
            if (end === totalLines) break;
        }

        const startLine = Math.max(1, Math.min(bestStart, totalLines - windowSize + 1));
        const endLine = Math.min(totalLines, startLine + windowSize - 1);

        return {
            windowCode: lines.slice(startLine - 1, endLine).join('\n'),
            startLine,
            endLine,
            totalLines,
            importsContext,
            isFullFile: false
        };
    }

    // ─── Apply surgical block with normalized line fallback ───────────────
    _applySurgicalSpec(fullCode, spec) {
        if (!spec || typeof spec.target !== 'string' || spec.content === undefined) return null;
        const normFull = fullCode.replace(/\r\n/g, '\n');
        const normTarget = spec.target.replace(/\r\n/g, '\n').trim();
        const normContent = String(spec.content).replace(/\r\n/g, '\n');
        if (!normTarget) return null;

        const applyMode = (source, targetStr, replacementStr) => {
            const idx = source.indexOf(targetStr);
            if (idx === -1) return null;
            const before = source.slice(0, idx);
            const after = source.slice(idx + targetStr.length);
            if (spec.mode === 'insert_after') {
                return before + targetStr + '\n' + replacementStr + after;
            }
            if (spec.mode === 'insert_before') {
                return before + replacementStr + '\n' + targetStr + after;
            }
            return before + replacementStr + after;
        };

        // 1. Exact substring match
        if (fullCode.includes(spec.target)) {
            const applied = applyMode(fullCode, spec.target, spec.content);
            if (applied !== null) return applied;
        }
        if (normFull.includes(normTarget)) {
            const applied = applyMode(normFull, normTarget, normContent);
            if (applied !== null) return applied;
        }

        // 2. Whitespace-trimmed line sequence match (handles 7B indentation drift)
        const srcLines = normFull.split('\n');
        const targetLines = normTarget.split('\n').map(l => l.trim()).filter(Boolean);
        if (targetLines.length === 0) return null;

        for (let i = 0; i < srcLines.length; i++) {
            if (srcLines[i].trim() !== targetLines[0]) continue;
            let k = i;
            let matched = true;
            for (let j = 0; j < targetLines.length; j++) {
                while (k < srcLines.length && srcLines[k].trim() === '' && targetLines[j] !== '') k++;
                if (k >= srcLines.length || srcLines[k].trim() !== targetLines[j]) {
                    matched = false;
                    break;
                }
                k++;
            }
            if (matched) {
                const exactBlock = srcLines.slice(i, k).join('\n');
                const applied = applyMode(normFull, exactBlock, normContent);
                if (applied !== null) return applied;
            }
        }
        return null;
    }

    // ─── Parse SEARCH/REPLACE, JSON, or boundary-anchored code window ────
    _parseSurgicalResponse(rawText, win = null) {
        const text = String(rawText || '').trim();
        if (!text) return null;

        // 1. Standard Aider/OpenHands SEARCH/REPLACE block
        const srMatch = text.match(/<{5,9}\s*SEARCH\s*\r?\n([\s\S]*?)\r?\n={5,9}\s*\r?\n([\s\S]*?)\r?\n>{5,9}\s*REPLACE/i);
        if (srMatch) {
            return {
                mode: 'replace',
                target: srMatch[1],
                content: srMatch[2]
            };
        }

        // 2. TARGET_BLOCK / REPLACEMENT_BLOCK format
        const tbMatch = text.match(/TARGET_BLOCK:\s*\r?\n```(?:javascript|js)?\r?\n([\s\S]*?)\r?\n```\s*\r?\nREPLACEMENT_BLOCK:\s*\r?\n```(?:javascript|js)?\r?\n([\s\S]*?)\r?\n```/i);
        if (tbMatch) {
            return {
                mode: 'replace',
                target: tbMatch[1],
                content: tbMatch[2]
            };
        }

        // 3. JSON schema fallback
        const cleaned = text.replace(/^```(?:json)?\n?/i, '').replace(/\n?```$/i, '');
        if (cleaned.startsWith('{')) {
            const jsonMatch = cleaned.match(/\{[\s\S]*\}/);
            if (jsonMatch) {
                try {
                    const spec = JSON.parse(jsonMatch[0]);
                    if (spec && typeof spec.target === 'string' && spec.content !== undefined) {
                        return spec;
                    }
                } catch {}
            }
        }

        // 4. Native max-coder:v2 fenced javascript window output (boundary-anchored splice)
        const fenceMatch = text.match(/```(?:javascript|js)?\r?\n([\s\S]*?)\r?\n```/i);
        const candidateBlock = fenceMatch ? fenceMatch[1] : null;
        if (candidateBlock && win && win.windowCode) {
            const winLines = win.windowCode.replace(/\r\n/g, '\n').split('\n');
            const outLines = candidateBlock.replace(/\r\n/g, '\n').split('\n');
            const firstNonEmptyIdx = outLines.findIndex(l => l.trim().length > 0);
            let lastNonEmptyIdx = -1;
            for (let i = outLines.length - 1; i >= 0; i--) {
                if (outLines[i].trim().length > 0) {
                    lastNonEmptyIdx = i;
                    break;
                }
            }

            if (firstNonEmptyIdx !== -1 && lastNonEmptyIdx >= firstNonEmptyIdx) {
                const firstAnchor = outLines[firstNonEmptyIdx].trim();
                const lastAnchor = outLines[lastNonEmptyIdx].trim();

                const sIdx = winLines.findIndex(l => l.trim() === firstAnchor);
                let eIdx = -1;
                for (let i = winLines.length - 1; i >= Math.max(0, sIdx); i--) {
                    if (winLines[i].trim() === lastAnchor) {
                        eIdx = i;
                        break;
                    }
                }

                if (sIdx !== -1 && eIdx > sIdx) {
                    return {
                        mode: 'replace',
                        target: winLines.slice(sIdx, eIdx + 1).join('\n'),
                        content: outLines.slice(firstNonEmptyIdx, lastNonEmptyIdx + 1).join('\n')
                    };
                }
            }
        }
        return null;
    }

    // ─── Burst heavy self-edits onto Machine A RTX 5070 14B (0MB local RAM) ─
    async _thinkWithRtxCoderBurst(prompt, brain, { temperature = 0.1, maxTokens = 1600, sandboxActions = null } = {}) {
        const remoteEnabled = String(process.env.MAX_SELF_EDIT_REMOTE ?? 'true').toLowerCase() !== 'false';
        const isMockBrain = Boolean(brain && !sandboxActions && typeof brain.think === 'function' && brain.constructor?.name === 'Object');

        if (remoteEnabled && !isMockBrain) {
            const sbx = sandboxActions || SandboxTool.actions;
            if (typeof sbx?.run === 'function') {
                try {
                    const inferScript = [
                        "import fs from 'node:fs';",
                        "import zlib from 'node:zlib';",
                        "const prompt = fs.readFileSync('prompt.txt', 'utf8');",
                        "const models = ['qwen2.5-coder:14b-instruct-q4_K_M', 'qwen2.5-coder:14b', 'qwen2.5-coder:7b'];",
                        "for (const model of models) {",
                        "  try {",
                        "    const res = await fetch('http://127.0.0.1:11434/api/generate', {",
                        "      method: 'POST',",
                        "      headers: { 'Content-Type': 'application/json' },",
                        `      body: JSON.stringify({ model, prompt, stream: false, keep_alive: 0, options: { temperature: ${Number(temperature) || 0.1}, num_ctx: 8192, num_predict: ${Math.max(600, Number(maxTokens) || 1600)} } })`,
                        "    });",
                        "    if (!res.ok) continue;",
                        "    const data = await res.json();",
                        "    const txt = String(data.response || '').trim();",
                        "    if (txt.length > 0) {",
                        "      const b64 = zlib.deflateRawSync(Buffer.from(txt, 'utf8')).toString('base64');",
                        "      process.stdout.write('__GZ_TXT__:' + b64 + ':__END__');",
                        "      process.exit(0);",
                        "    }",
                        "  } catch {}",
                        "}",
                        "process.exit(1);"
                    ].join('\n');

                    const runRes = await sbx.run({
                        backend: 'remote_machine_a',
                        files: { 'prompt.txt': prompt, 'infer.mjs': inferScript },
                        command: 'node infer.mjs',
                        timeoutMs: 75000
                    });
                    if (runRes?.success) {
                        const rawOut = String(runRes.stdout || '');
                        const gzMatch = rawOut.match(/__GZ_TXT__:([A-Za-z0-9+/=]+):__END__/);
                        if (gzMatch) {
                            const text = zlib.inflateRawSync(Buffer.from(gzMatch[1], 'base64')).toString('utf8');
                            if (text.trim()) return { text, provider: 'machine_a_rtx_14b' };
                        }
                    }
                } catch {
                    // Fall back cleanly to local brain
                }
            }
        }

        if (!brain?.think) {
            throw new Error('No brain available for SelfEditor');
        }
        return brain.think(prompt, { temperature, maxTokens, tier: 'code' });
    }

    // ─── Propose an edit via brain — returns proposed new code ───────────
    async proposeEdit(relPath, instruction, brain, options = {}) {
        const { code } = await this.readSource(relPath);
        const origLineCount = code.split('\n').length;
        const win = this.extractTargetWindow(code, instruction, options);

        let lastError = options.compilerFeedback || '';

        // Up to 2 surgical passes on the extracted 75-line window
        for (let attempt = 1; attempt <= 2; attempt++) {
            try {
                const feedbackBlock = lastError
                    ? `\nPREVIOUS ATTEMPT FAILED VERIFICATION — FIX THIS EXACT ERROR:\n${lastError.slice(0, 600)}\n`
                    : '';
                const importsHeader = win.importsContext
                    ? `FILE IMPORTS (read-only context):\n\`\`\`javascript\n${win.importsContext}\n\`\`\`\n\n`
                    : '';

                const surgicalPrompt = `You are a senior software engineer applying a surgical edit to your own source code.
FILE: ${relPath} (Showing lines ${win.startLine}–${win.endLine} of ${win.totalLines})
INSTRUCTION: ${instruction}

${importsHeader}TARGET WINDOW (lines ${win.startLine}–${win.endLine}):
\`\`\`javascript
${win.windowCode}
\`\`\`
${feedbackBlock}
CRITICAL RULES:
1. Apply the instruction to TARGET WINDOW above.
2. Preserve all surrounding lines, methods, and exact first/last boundary lines of TARGET WINDOW.
3. Prefer exact unified search-replace format:
<<<<<<< SEARCH
exact existing lines
=======
updated lines
>>>>>>> REPLACE
   (Or return the complete updated TARGET WINDOW inside a \`\`\`javascript code block.)
4. Never put 'await' inside a synchronous function (use synchronous APIs like fs.readFileSync unless converting the function signature to async).
5. Never return a whitespace-only or comment-only no-op; apply an actual semantic code change.`;

                const surgicalRes = await this._thinkWithRtxCoderBurst(surgicalPrompt, brain, {
                    temperature: 0.1,
                    maxTokens: 1600,
                    sandboxActions: options.sandboxActions
                });
                const spec = this._parseSurgicalResponse(surgicalRes?.text, win);
                if (!spec) {
                    lastError = 'Model response did not match boundary lines of TARGET WINDOW or SEARCH/REPLACE format.';
                    continue;
                }

                const surgicalCode = this._applySurgicalSpec(code, spec);
                if (!surgicalCode || surgicalCode === code) {
                    lastError = 'Proposed block did not match TARGET WINDOW or produced no changes.';
                    continue;
                }

                // Poseidon Rule 2: 5% Line-Drop Guard
                const newLineCount = surgicalCode.split('\n').length;
                const allowDelete = /\b(delete|remove\s+dead|cleanup)\b/i.test(instruction);
                if (origLineCount > 100 && !allowDelete && (origLineCount - newLineCount) / origLineCount > 0.05) {
                    lastError = `Poseidon Guard blocked edit: line count dropped by >5% (${origLineCount} -> ${newLineCount}). Preserve existing methods.`;
                    continue;
                }

                // Pre-validate syntax of surgical candidate
                const stageName = relPath.replace(/[\\/]/g, '__');
                const stagePath = path.join(STAGING_DIR, stageName);
                await fs.mkdir(STAGING_DIR, { recursive: true });
                await fs.writeFile(stagePath, surgicalCode, 'utf8');

                const checkProc = await new Promise(res => {
                    const proc = spawn(process.execPath, ['--check', stagePath], { timeout: 5000, windowsHide: true });
                    let errStr = '';
                    proc.stderr.on('data', d => { errStr += d.toString(); });
                    proc.on('close', c => res({ ok: c === 0, error: errStr.trim() }));
                    proc.on('error', err => res({ ok: false, error: err.message }));
                });

                if (checkProc.ok) {
                    console.log(`[SelfEditor] ⚡ Applied windowed surgical edit (${spec.mode || 'replace'}, L${win.startLine}-L${win.endLine}, attempt ${attempt}) to ${relPath}`);
                    return surgicalCode;
                } else {
                    const asyncHint = /Unexpected reserved word/i.test(checkProc.error)
                        ? "\nHINT: 'await' cannot be used inside a synchronous function. Use synchronous APIs (e.g. fs.readFileSync) or mark the enclosing function async."
                        : '';
                    lastError = `Syntax error in proposed block:\n${checkProc.error.split('\n').slice(0, 5).join('\n')}${asyncHint}`;
                    console.warn(`[SelfEditor] Surgical attempt ${attempt} had syntax error (${checkProc.error.split('\n')[0]}), retrying with compiler feedback...`);
                }
            } catch (e) {
                lastError = e.message;
                console.warn(`[SelfEditor] Surgical attempt ${attempt} error (${e.message})`);
            }
        }

        // Poseidon Rule 1: NEVER run full-file overwrite on files > 150 lines (prevents 4K VRAM truncation)
        if (origLineCount > 150) {
            throw new Error(`Windowed surgical edit could not be verified for ${relPath} (${origLineCount} lines) — full-file regeneration is disabled on files >150 lines to prevent truncation. Last error: ${lastError}`);
        }

        // Small-file fallback (<= 150 lines only)
        const fallbackErrorNote = lastError
            ? `\nPREVIOUS ATTEMPT FAILED VERIFICATION — FIX THIS EXACT ERROR (never use 'await' inside a non-async function):\n${lastError.slice(0, 600)}\n`
            : '';
        const result = await this._thinkWithRtxCoderBurst(
            `You are editing your own source code. Apply the instruction precisely.

FILE: ${relPath}
INSTRUCTION: ${instruction}

CURRENT CODE:
\`\`\`javascript
${code}
\`\`\`
${fallbackErrorNote}
Return ONLY the complete modified file. No explanation. No markdown fences.`,
            brain,
            { temperature: 0.1, maxTokens: 3000, sandboxActions: options.sandboxActions }
        );

        let newCode = (result?.text || '').trim();
        newCode = newCode.replace(/^```(?:javascript|js)?\n?/i, '').replace(/\n?```$/i, '');
        return newCode;
    }

    // ─── Stage a proposed version ─────────────────────────────────────────
    async stage(relPath, newCode) {
        const stageName = relPath.replace(/[\\/]/g, '__');
        const stagePath = path.join(STAGING_DIR, stageName);
        await fs.writeFile(stagePath, newCode, 'utf8');
        this._staged.set(relPath, { stagePath, newCode });
        return stagePath;
    }

    // ─── Syntax check via node --check ────────────────────────────────────
    async validateSyntax(relPath) {
        const entry = this._staged.get(relPath);
        if (!entry) throw new Error(`No staged version of ${relPath}`);

        return new Promise(resolve => {
            const proc = spawn('node', ['--check', entry.stagePath], { timeout: 10_000, windowsHide: true });
            let stderr = '';
            proc.stderr.on('data', d => { stderr += d.toString(); });
            proc.on('close', code => resolve({ ok: code === 0, error: stderr.trim() }));
            proc.on('error', err => resolve({ ok: false, error: err.message }));
        });
    }

    // ─── Import test — child process catches runtime init errors ──────────
    async validateImport(relPath) {
        const entry = this._staged.get(relPath);
        if (!entry) throw new Error(`No staged version of ${relPath}`);

        // Use file:// URL so dynamic import works on Windows
        const fileUrl = 'file:///' + entry.stagePath.replace(/\\/g, '/');
        const script  = `import(${JSON.stringify(fileUrl)}).then(()=>process.exit(0)).catch(e=>{process.stderr.write(e.message);process.exit(1)})`;

        return new Promise(resolve => {
            const proc = spawn(process.execPath, ['--input-type=module'], { timeout: 15_000, windowsHide: true });
            let stderr = '';
            proc.stderr.on('data', d => { stderr += d.toString(); });
            proc.stdin.write(script);
            proc.stdin.end();
            proc.on('close', code => resolve({ ok: code === 0, error: stderr.trim().slice(0, 300) }));
            proc.on('error', err => resolve({ ok: false, error: err.message }));
        });
    }

    // ─── Discover matching Jest unit test for a relative file path ────────
    findUnitTest(relPath) {
        const norm = relPath.replace(/\\/g, '/').replace(/^\/+/, '');
        const base = path.basename(norm).replace(/\.js$/, '.test.js');
        const candidates = [
            path.join(PROJECT_ROOT, 'test', 'unit', norm.replace(/\.js$/, '.test.js')),
            path.join(PROJECT_ROOT, 'test', 'unit', 'core', base),
            path.join(PROJECT_ROOT, 'test', norm.replace(/\.js$/, '.test.js'))
        ];
        const found = candidates.find(f => existsSync(f));
        if (found) return path.relative(PROJECT_ROOT, found).replace(/\\/g, '/');

        const aliasMap = {
            'core/Brain.js': 'test/unit/core/BrainFallback.test.js',
            'core/SomaBridge.js': 'test/unit/core/SomaBridgeResilience.test.js',
            'core/LiveBenchmarkScraper.js': 'test/unit/core/ArchitectureWiring.test.js',
            'core/DeepUserModel.js': 'test/unit/core/ArchitectureWiring.test.js',
            'core/PoseidonResearch.js': 'test/unit/core/ArchitectureWiring.test.js',
            'core/SelfImprovementEngine.js': 'test/unit/core/SelfImprovementV2.test.js'
        };
        const aliasRel = aliasMap[norm];
        if (aliasRel && existsSync(path.join(PROJECT_ROOT, aliasRel))) {
            return aliasRel;
        }
        return null;
    }

    // ─── Pre-proposal Unit Test Gate (atomic swap-test-restore) ───────────
    async validateUnitTest(relPath) {
        const entry = this._staged.get(relPath);
        if (!entry) throw new Error(`No staged version of ${relPath}`);

        const testRel = this.findUnitTest(relPath);
        if (!testRel) {
            return { ok: true, skipped: true, testFile: null };
        }

        if (this._unitTestRunning) {
            return { ok: true, skipped: true, testFile: testRel, reason: 'busy' };
        }

        this._unitTestRunning = true;
        const absTarget = this._resolve(relPath);
        const originalCode = await fs.readFile(absTarget, 'utf8');
        const startTime = Date.now();

        try {
            await fs.writeFile(absTarget, entry.newCode, 'utf8');
            const testResult = await new Promise(resolve => {
                const proc = spawn(
                    process.execPath,
                    ['--experimental-vm-modules', 'node_modules/jest/bin/jest.js', '--runInBand', '--forceExit', testRel],
                    { cwd: PROJECT_ROOT, timeout: 60_000, windowsHide: true }
                );
                let stderr = '';
                let stdout = '';
                proc.stderr.on('data', d => { stderr += d.toString(); });
                proc.stdout.on('data', d => { stdout += d.toString(); });
                proc.on('close', code => resolve({
                    ok: code === 0,
                    error: (stderr || stdout).trim().slice(-1000)
                }));
                proc.on('error', err => resolve({ ok: false, error: err.message }));
            });

            return {
                ok: testResult.ok,
                skipped: false,
                testFile: testRel,
                durationMs: Date.now() - startTime,
                error: testResult.ok ? null : testResult.error
            };
        } finally {
            await fs.writeFile(absTarget, originalCode, 'utf8').catch(() => {});
            this._unitTestRunning = false;
        }
    }

    // ─── In-process ESLint static scope & identifier gate ─────────────────
    async validateStaticAnalysis(relPath) {
        const entry = this._staged.get(relPath);
        if (!entry) throw new Error(`No staged version of ${relPath}`);

        const isCjs = relPath.endsWith('.cjs');
        const isTest = /\.(test|spec)\.[cm]?js$/i.test(String(relPath || ''));
        const linter = new Linter({ configType: 'flat' });
        const globals = {
            console: 'readonly',
            process: 'readonly',
            Buffer: 'readonly',
            setTimeout: 'readonly',
            clearTimeout: 'readonly',
            setInterval: 'readonly',
            clearInterval: 'readonly',
            setImmediate: 'readonly',
            clearImmediate: 'readonly',
            queueMicrotask: 'readonly',
            fetch: 'readonly',
            URL: 'readonly',
            URLSearchParams: 'readonly',
            AbortController: 'readonly',
            AbortSignal: 'readonly',
            TextDecoder: 'readonly',
            TextEncoder: 'readonly',
            structuredClone: 'readonly',
            performance: 'readonly',
            global: 'readonly',
            globalThis: 'readonly',
            crypto: 'readonly',
            WebSocket: 'readonly',
            Headers: 'readonly',
            Request: 'readonly',
            Response: 'readonly',
            FormData: 'readonly',
            Blob: 'readonly',
            File: 'readonly',
            ReadableStream: 'readonly',
            WritableStream: 'readonly',
            TransformStream: 'readonly',
            Event: 'readonly',
            EventTarget: 'readonly',
            CustomEvent: 'readonly',
            MessageChannel: 'readonly',
            MessagePort: 'readonly',
            atob: 'readonly',
            btoa: 'readonly',
            DOMException: 'readonly',
            Intl: 'readonly',
            SharedArrayBuffer: 'readonly',
            Atomics: 'readonly',
            WeakRef: 'readonly',
            FinalizationRegistry: 'readonly',
            ...(isCjs ? {
                __dirname: 'readonly',
                __filename: 'readonly',
                require: 'readonly',
                module: 'readonly',
                exports: 'readonly'
            } : {}),
            ...(isTest ? {
                describe: 'readonly',
                test: 'readonly',
                it: 'readonly',
                expect: 'readonly',
                beforeEach: 'readonly',
                afterEach: 'readonly',
                beforeAll: 'readonly',
                afterAll: 'readonly',
                jest: 'readonly'
            } : {})
        };

        const messages = linter.verify(entry.newCode, [{
            languageOptions: {
                ecmaVersion: 'latest',
                sourceType: isCjs ? 'commonjs' : 'module',
                globals
            },
            rules: {
                'no-undef': 'error',
                'no-dupe-class-members': 'error',
                'no-dupe-keys': 'error',
                'no-const-assign': 'error',
                'no-func-assign': 'error',
                'no-import-assign': 'error',
                'no-unreachable': 'error'
            }
        }]);

        const errors = messages.filter(m => m.severity === 2);
        if (errors.length > 0) {
            const summary = errors
                .slice(0, 5)
                .map(e => `L${e.line}:${e.column} [${e.ruleId || 'lint'}] ${e.message}`)
                .join('\n');
            return { ok: false, errors, error: summary };
        }
        return { ok: true, errors: [] };
    }

    // ─── Full validation pipeline (Syntax + Static Analysis + Unit Test) ──
    async validate(relPath, { runUnitTests = true } = {}) {
        const syntax = await this.validateSyntax(relPath);
        if (!syntax.ok) return { ok: false, stage: 'syntax', error: syntax.error };

        const staticCheck = await this.validateStaticAnalysis(relPath);
        if (!staticCheck.ok) return { ok: false, stage: 'static_analysis', error: staticCheck.error };

        if (runUnitTests) {
            const unit = await this.validateUnitTest(relPath);
            if (!unit.ok) {
                return {
                    ok: false,
                    stage: 'unit_test',
                    testFile: unit.testFile,
                    error: unit.error
                };
            }
            return {
                ok: true,
                testFile: unit.testFile,
                testPassed: !unit.skipped,
                durationMs: unit.durationMs || 0
            };
        }
        return { ok: true };
    }

    // ─── Text diff (original ↔ staged) ────────────────────────────────────
    async diff(relPath) {
        const entry = this._staged.get(relPath);
        if (!entry) return null;

        const { code: original } = await this.readSource(relPath);
        const origLines  = original.split('\n');
        const stageLines = entry.newCode.split('\n');

        const n = origLines.length;
        const m = stageLines.length;

        // DP table for LCS
        const dp = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1));
        for (let i = 0; i < n; i++) {
            for (let j = 0; j < m; j++) {
                if (origLines[i] === stageLines[j]) {
                    dp[i + 1][j + 1] = dp[i][j] + 1;
                } else {
                    dp[i + 1][j + 1] = Math.max(dp[i + 1][j], dp[i][j + 1]);
                }
            }
        }

        // Backtrack to assemble diff operations
        const ops = [];
        let i = n, j = m;
        while (i > 0 || j > 0) {
            if (i > 0 && j > 0 && origLines[i - 1] === stageLines[j - 1]) {
                ops.push({ type: ' ', text: origLines[i - 1], origIdx: i - 1, stageIdx: j - 1 });
                i--;
                j--;
            } else if (j > 0 && (i === 0 || dp[i][j - 1] >= dp[i - 1][j])) {
                ops.push({ type: '+', text: stageLines[j - 1], stageIdx: j - 1 });
                j--;
            } else {
                ops.push({ type: '-', text: origLines[i - 1], origIdx: i - 1 });
                i--;
            }
        }
        ops.reverse();

        // Calculate changes count (number of edit blocks)
        let changes = 0;
        let inChange = false;
        for (const op of ops) {
            if (op.type !== ' ') {
                if (!inChange) {
                    changes++;
                    inChange = true;
                }
            } else {
                inChange = false;
            }
        }

        if (changes === 0) {
            return { diff: '', changes: 0, addedLines: stageLines.length - origLines.length };
        }

        // Group into hunks with 3 context lines
        const CONTEXT = 3;
        const hunks = [];

        for (let k = 0; k < ops.length; k++) {
            const op = ops[k];
            if (op.type !== ' ') {
                let startK = Math.max(0, k - CONTEXT);
                let endK = k;
                while (endK < ops.length) {
                    if (ops[endK].type !== ' ') {
                        endK++;
                    } else {
                        let hasMoreChange = false;
                        for (let look = 1; look <= CONTEXT * 2 && endK + look < ops.length; look++) {
                            if (ops[endK + look].type !== ' ') {
                                hasMoreChange = true;
                                break;
                            }
                        }
                        if (hasMoreChange) {
                            endK++;
                        } else {
                            break;
                        }
                    }
                }
                const hunkEndK = Math.min(ops.length - 1, (endK - 1) + CONTEXT);
                const hunkOps = ops.slice(startK, hunkEndK + 1);

                let origCount = 0;
                let stageCount = 0;
                let origStart = 0;
                let stageStart = 0;
                let foundOrigStart = false;
                let foundStageStart = false;

                for (const hOp of hunkOps) {
                    if (hOp.type === ' ' || hOp.type === '-') {
                        origCount++;
                        if (!foundOrigStart && hOp.origIdx !== undefined) {
                            origStart = hOp.origIdx + 1;
                            foundOrigStart = true;
                        }
                    }
                    if (hOp.type === ' ' || hOp.type === '+') {
                        stageCount++;
                        if (!foundStageStart && hOp.stageIdx !== undefined) {
                            stageStart = hOp.stageIdx + 1;
                            foundStageStart = true;
                        }
                    }
                }

                if (!foundOrigStart) origStart = 1;
                if (!foundStageStart) stageStart = 1;

                const header = `@@ -${origStart},${origCount} +${stageStart},${stageCount} @@`;
                const lines = [header];
                for (const hOp of hunkOps) {
                    lines.push(`${hOp.type === ' ' ? ' ' : hOp.type} ${hOp.text}`);
                }
                hunks.push(lines.join('\n'));

                k = hunkEndK;
            }
        }

        return { diff: hunks.join('\n'), changes, addedLines: stageLines.length - origLines.length };
    }

    // ─── Open VS Code diff view ───────────────────────────────────────────
    async openDiff(relPath) {
        const entry = this._staged.get(relPath);
        if (!entry) throw new Error(`No staged version of ${relPath}`);
        const abs = this._resolve(relPath);

        return new Promise(resolve => {
            // Try VS Code diff
            const proc = spawn('code', ['--diff', abs, entry.stagePath], {
                detached: true, stdio: 'ignore', shell: true
            });
            proc.on('error', () => {
                // Fallback: open staged file in system default editor
                spawn('cmd', ['/c', 'start', '', entry.stagePath], {
                    detached: true, stdio: 'ignore', shell: true
                }).unref();
                resolve({ method: 'system', stagePath: entry.stagePath });
            });
            proc.unref();
            resolve({ method: 'vscode', original: abs, staged: entry.stagePath });
        });
    }

    // ─── Commit — backup original, replace with staged version ───────────
    async commit(relPath) {
        const entry = this._staged.get(relPath);
        if (!entry) throw new Error(`No staged version of ${relPath} — nothing to commit`);

        const abs        = this._resolve(relPath);
        const backupName = `${relPath.replace(/[\\/]/g, '__')}_${Date.now()}.bak`;
        const backupPath = path.join(BACKUP_DIR, backupName);

        await fs.copyFile(abs, backupPath);
        await fs.writeFile(abs, entry.newCode, 'utf8');
        await fs.unlink(entry.stagePath).catch(() => {});
        this._staged.delete(relPath);

        console.log(`[SelfEditor] ✅ Committed: ${relPath}  (backup → ${backupName})`);
        return { committed: relPath, backup: backupPath };
    }

    // ─── Rollback — discard staged changes ───────────────────────────────
    async rollback(relPath) {
        const entry = this._staged.get(relPath);
        if (entry) {
            await fs.unlink(entry.stagePath).catch(() => {});
            this._staged.delete(relPath);
        }
        console.log(`[SelfEditor] ↩️  Rolled back: ${relPath}`);
        return { rolledBack: relPath };
    }

    // ─── Restore from a backup file ───────────────────────────────────────
    async restore(backupName) {
        const backupPath = path.join(BACKUP_DIR, backupName);
        if (!existsSync(backupPath)) throw new Error(`Backup not found: ${backupName}`);

        // Reconstruct original path from backup name convention
        // Format: path__to__file_js_<timestamp>.bak
        const withoutTs  = backupName.replace(/_\d+\.bak$/, '');
        const relPath    = withoutTs.replace(/__/g, '/');
        const abs        = path.resolve(PROJECT_ROOT, relPath);

        await fs.copyFile(backupPath, abs);
        console.log(`[SelfEditor] 🔄 Restored ${relPath} from backup`);
        return { restored: relPath };
    }

    listStaged()  { return [...this._staged.keys()]; }

    async listBackups() {
        try {
            const files = await fs.readdir(BACKUP_DIR);
            return files.filter(f => f.endsWith('.bak')).sort().reverse();
        } catch { return []; }
    }

    // ─── Security: resolve and validate path is within project ───────────
    _resolve(relPath) {
        const abs = path.resolve(PROJECT_ROOT, relPath);
        if (!abs.startsWith(PROJECT_ROOT + path.sep) && abs !== PROJECT_ROOT) {
            throw new Error(`Path traversal denied: ${relPath}`);
        }
        if (!existsSync(abs)) {
            throw new Error(`File not found: ${relPath}`);
        }
        return abs;
    }
}
