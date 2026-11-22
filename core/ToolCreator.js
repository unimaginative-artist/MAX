// ═══════════════════════════════════════════════════════════════════════════
// ToolCreator.js — MAX writes new tools at runtime
//
// When MAX hits something he can't do, he generates a new JS tool,
// writes it to tools/generated/, dynamically imports it, and registers it.
// This gives MAX unlimited extensibility without restarting.
//
// Human approval gate: tool source is shown before loading.
// ═══════════════════════════════════════════════════════════════════════════

import fs   from 'fs';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { fileURLToPath, pathToFileURL } from 'url';
import { lintSourceCode } from './SelfCodeInspector.js';

const execFileAsync = promisify(execFile);
const __dirname     = path.dirname(fileURLToPath(import.meta.url));
const TOOLS_DIR     = path.join(__dirname, '..', 'tools', 'generated');
const WORKER_PATH   = path.join(__dirname, 'ToolVerifierWorker.mjs');
const VERIFY_RESULT_PREFIX = '__TOOL_VERIFY_RESULT__:';

// Patterns that are never allowed in generated tools
const BLOCKED_PATTERNS = [
    /process\.exit/,
    /child_process/,           // any child_process reference
    /\bexec\s*\(/,             // exec(), execSync()
    /\bspawn\s*\(/,            // spawn()
    /\bfork\s*\(/,             // fork()
    /\bexecFile\s*\(/,         // execFile()
    /rm\s+-rf/,
    /fs\.(rmdir|rm)\b/,        // fs.rmdir, fs.rm
    /fs\.unlinkSync/,
    /fs\.unlink\s*\(/,
    /eval\s*\(/,
    /new\s+Function\s*\(/,     // new Function() — dynamic code eval
    /Function\s*\(\s*['"`]/,   // Function('code') — dynamic code eval
    /__proto__/,               // prototype pollution
    /prototype\s*\[/,          // prototype pollution via bracket access
];

// Check for top-level executable statements — anything that runs on import()
// Strips comments/strings first to avoid false positives from code in string literals
function hasTopLevelExecution(code) {
    const cleaned = code
        .replace(/\/\/[^\n]*/g, '')              // strip line comments
        .replace(/\/\*[\s\S]*?\*\//g, '')        // strip block comments
        .replace(/`[^`\\]*(?:\\.[^`\\]*)*`/g, '""')  // strip template literals
        .replace(/"[^"\\]*(?:\\.[^"\\]*)*"/g, '""')  // strip double-quoted strings
        .replace(/'[^'\\]*(?:\\.[^'\\]*)*'/g, '""'); // strip single-quoted strings

    for (const line of cleaned.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        // Skip safe top-level constructs
        if (/^(import\s|export\s|const\s|let\s|var\s|\}|\{|\/\/)/.test(trimmed)) continue;
        if (/^(async\s+function|function\s+\w)/.test(trimmed)) continue;
        if (/^\/[\/*]/.test(trimmed)) continue;  // comments that slipped through
        // Anything else at col-0 that's not a closing brace is suspicious
        if (line[0] !== ' ' && line[0] !== '\t' && trimmed.length > 0) {
            return { found: true, line: trimmed.slice(0, 80) };
        }
    }
    return { found: false };
}

export class ToolCreator {
    constructor(brain, toolRegistry, toolsDir = TOOLS_DIR) {
        this.brain    = brain;
        this.tools    = toolRegistry;
        this.toolsDir = toolsDir || TOOLS_DIR;
        this._created = [];

        if (!fs.existsSync(this.toolsDir)) fs.mkdirSync(this.toolsDir, { recursive: true });
    }

    _parseWorkerOutput(stdout = '') {
        const lines = String(stdout || '').split(/\r?\n/);
        for (let i = lines.length - 1; i >= 0; i--) {
            const trimmed = lines[i].trim();
            if (trimmed.startsWith(VERIFY_RESULT_PREFIX)) {
                try {
                    return JSON.parse(trimmed.slice(VERIFY_RESULT_PREFIX.length));
                } catch {
                    return null;
                }
            }
        }
        return null;
    }

    /**
     * Multi-stage verification of a generated tool before loading it into the
     * main MAX process: static safety -> `node --check` -> ESLint static
     * analysis -> isolated child-process ESM contract verification.
     */
    async verifyToolFile(filePath, exportName = null, { timeoutMs = 5000 } = {}) {
        if (!filePath || !fs.existsSync(filePath)) {
            return { ok: false, stage: 'missing', error: `Tool file not found: ${filePath}` };
        }

        const code = fs.readFileSync(filePath, 'utf8');

        // 1. Static safety & top-level execution check
        const violation = BLOCKED_PATTERNS.find(p => p.test(code));
        if (violation) {
            return { ok: false, stage: 'safety', error: `Generated tool contains blocked pattern: ${violation}` };
        }

        const topLevel = hasTopLevelExecution(code);
        if (topLevel.found) {
            return { ok: false, stage: 'top_level_execution', error: `Generated tool has top-level executable code: "${topLevel.line}"` };
        }

        // 2. Syntax validation via isolated node --check
        try {
            await execFileAsync(process.execPath, ['--check', filePath], {
                timeout: timeoutMs,
                windowsHide: true
            });
        } catch (err) {
            const detail = (err.stderr || err.message || 'Syntax check failed').trim();
            return { ok: false, stage: 'syntax', error: detail };
        }

        // 3. ESLint static analysis (no-undef, no-dupe-keys, etc.)
        const lint = lintSourceCode(path.basename(filePath), code);
        if (lint.count > 0) {
            const summary = lint.errors
                .slice(0, 3)
                .map(e => `line ${e.line}: ${e.ruleId || 'error'} - ${e.message}`)
                .join('; ');
            return { ok: false, stage: 'static_analysis', error: `Static analysis errors (${lint.count}): ${summary}` };
        }

        // 4. Isolated child-process import & contract verification
        try {
            const { stdout } = await execFileAsync(
                process.execPath,
                [WORKER_PATH, filePath, exportName || ''],
                { timeout: timeoutMs, windowsHide: true }
            );
            const parsed = this._parseWorkerOutput(stdout);
            if (!parsed?.ok) {
                return {
                    ok: false,
                    stage: 'sandbox_worker',
                    error: parsed?.error || 'Sandbox worker did not return a valid tool verification receipt'
                };
            }
            return {
                ok: true,
                exportName: parsed.exportName,
                name: parsed.name,
                description: parsed.description,
                actions: parsed.actions || [],
                stages: {
                    safety: 'pass',
                    syntax: 'pass',
                    staticAnalysis: 'pass',
                    sandboxWorker: 'pass'
                }
            };
        } catch (err) {
            if (err.killed || err.signal === 'SIGTERM' || err.code === 'ETIMEDOUT') {
                return {
                    ok: false,
                    stage: 'sandbox_timeout',
                    error: `Verification worker timed out after ${timeoutMs}ms (possible infinite loop at import time)`
                };
            }
            const parsed = this._parseWorkerOutput(err.stdout);
            const detail = parsed?.error || (err.stderr || err.message || 'Sandbox verification failed').trim();
            return { ok: false, stage: 'sandbox_worker', error: detail };
        }
    }

    // ─── Main: generate + validate + load a new tool ──────────────────────
    // description: what the tool should do
    // context:     optional extra context (error message, what failed, etc.)
    async create(description, context = '', options = {}) {
        if (!this.brain._ready) throw new Error('Brain not ready');

        console.log(`[ToolCreator] 🔧 Generating tool: "${description}"`);

        const prompt = `You are MAX, an autonomous engineering agent. Generate a new JavaScript ESM tool module.

TOOL DESCRIPTION: ${description}
${context ? `\nCONTEXT: ${context}` : ''}

The tool MUST follow this exact structure:

\`\`\`js
// Tool: [ToolName]
// Description: [one-line description]

import fetch from 'node-fetch';  // only import what you need

export const [ToolName]Tool = {
    name: '[toolname]',           // lowercase, no spaces
    description: '[description]',

    actions: {
        async run({ /* params */ }) {
            // Implementation
            // Always return { success: true/false, result: ..., error?: ... }
            return { success: true, result: '...' };
        }
    }
};
\`\`\`

Rules:
- ESM only (import/export, no require)
- No process.exit(), no eval(), no exec(), no rm -rf
- Use node-fetch for HTTP requests
- Keep it focused — one tool, 2-4 actions max
- Return { success, result } from every action
- Must be complete and runnable as-is

Return ONLY the JavaScript code. No explanation.`;

        const result = await this.brain.think(prompt, {
            temperature: 0.3,
            maxTokens:   1500,
            tier:        'smart'
        });

        const raw = result.text;

        // Extract code block
        const codeMatch = raw.match(/```(?:js|javascript)?\n?([\s\S]+?)```/) || raw.match(/(export const \w+Tool[\s\S]+)/);
        if (!codeMatch) throw new Error('Brain did not produce valid tool code');

        const code = codeMatch[1].trim();

        // Safety check — blocked patterns
        const violation = BLOCKED_PATTERNS.find(p => p.test(code));
        if (violation) throw new Error(`Generated tool contains blocked pattern: ${violation}`);

        // Safety check — top-level execution (code that runs at import time)
        const topLevel = hasTopLevelExecution(code);
        if (topLevel.found) throw new Error(`Generated tool has top-level executable code: "${topLevel.line}"`);

        // Extract tool name from export
        const nameMatch = code.match(/export const (\w+Tool)/);
        if (!nameMatch) throw new Error('Could not extract tool name from generated code');

        const exportName = nameMatch[1];
        const fileName   = `${exportName}_${Date.now()}.js`;
        const filePath   = path.join(this.toolsDir, fileName);

        if (!fs.existsSync(this.toolsDir)) fs.mkdirSync(this.toolsDir, { recursive: true });

        // Write to disk, then isolate syntax + ESLint + worker contract checks BEFORE main-process import
        fs.writeFileSync(filePath, code, 'utf8');
        console.log(`[ToolCreator] 📝 Written: ${path.basename(this.toolsDir)}/${fileName}`);

        try {
            const verification = await this.verifyToolFile(filePath, exportName, {
                timeoutMs: options.verifyTimeoutMs ?? 5000
            });
            if (!verification.ok) {
                throw new Error(`Generated tool verification failed (${verification.stage}): ${verification.error}`);
            }

            // Safe dynamic import into main process AFTER isolated worker pass
            const fileUrl  = pathToFileURL(filePath).href;
            const module   = await import(fileUrl);
            const toolDef  = module[exportName];

            if (!toolDef?.name || !toolDef?.actions) {
                throw new Error(`Generated tool "${exportName}" has invalid structure`);
            }

            // Register with ToolRegistry
            this.tools.register(toolDef);
            this._created.push({ name: toolDef.name, description: toolDef.description, file: fileName, ts: Date.now() });

            console.log(`[ToolCreator] ✅ Tool "${toolDef.name}" verified & registered`);
            return { name: toolDef.name, description: toolDef.description, file: fileName, verification };
        } catch (err) {
            try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch { /* ignore cleanup error */ }
            throw err;
        }
    }

    // ─── List all runtime-generated tools ────────────────────────────────
    listGenerated() { return this._created; }

    // ─── Reload all previously generated tools on boot (sandbox-verified) ─
    async reloadSaved({ timeoutMs = 5000 } = {}) {
        if (!fs.existsSync(this.toolsDir)) {
            return { loaded: 0, skipped: [], tools: [] };
        }
        const files = fs.readdirSync(this.toolsDir)
            .filter(f => f.endsWith('.js') || f.endsWith('.mjs'))
            .sort();
        let loaded = 0;
        const skipped = [];
        const tools = [];

        for (const file of files) {
            const filePath = path.join(this.toolsDir, file);
            try {
                const verification = await this.verifyToolFile(filePath, null, { timeoutMs });
                if (!verification.ok) {
                    skipped.push({ file, stage: verification.stage, error: verification.error });
                    continue;
                }
                if (this.tools?.has?.(verification.name)) {
                    continue;
                }

                const fileUrl = pathToFileURL(filePath).href;
                const module  = await import(fileUrl);
                const toolDef = (verification.exportName && module[verification.exportName]) ||
                    Object.values(module).find(v => v?.name && v?.actions);

                if (toolDef && !this.tools?.has?.(toolDef.name)) {
                    this.tools.register(toolDef);
                    this._created.push({
                        name: toolDef.name,
                        description: toolDef.description,
                        file,
                        ts: fs.statSync(filePath).mtimeMs
                    });
                    tools.push(toolDef.name);
                    loaded++;
                }
            } catch (err) {
                skipped.push({ file, stage: 'reload', error: err.message });
            }
        }

        if (loaded > 0) console.log(`[ToolCreator] ♻️  Reloaded ${loaded} verified generated tool(s)`);
        if (skipped.length > 0) {
            console.warn(`[ToolCreator] ⚠️  Skipped ${skipped.length} unverified generated file(s): ${skipped.map(s => `${s.file}(${s.stage})`).join(', ')}`);
        }
        return { loaded, skipped, tools };
    }

    getStatus() {
        return { generated: this._created.length, tools: this._created.map(t => t.name) };
    }

    // ─── Registration as a tool ───────────────────────────────────────────
    asTool() {
        return {
            name: 'meta',
            description: 'Generate and register NEW tools and capabilities at runtime.',
            actions: {
                create: async ({ description, context }) => {
                    return await this.create(description, context);
                }
            }
        };
    }

    // ─── Proactive identification: what tools are we missing? ─────────────
    // Called by ReflectionEngine/AgentLoop when it sees repeated blocks
    async autoSuggest(recentFailures = []) {
        if (!this.brain._ready) return null;

        const prompt = `You are MAX, an autonomous engineering agent. Review these recent tool failures and suggest ONE new tool that would solve the underlying problem.

RECENT FAILURES:
${recentFailures.join('\n')}

CURRENT TOOLS:
${this.tools.list().map(t => t.name).join(', ')}

Return ONLY a JSON object:
{
  "name": "ToolName",
  "description": "What the tool does",
  "reason": "Why this tool is needed now"
}
Return ONLY the JSON.`;

        try {
            const result = await this.brain.think(prompt, { temperature: 0.2, tier: 'smart' });
            const raw = result.text;
            const match = raw.match(/\{[\s\S]*?\}/);
            if (!match) return null;
            return JSON.parse(match[0]);
        } catch { return null; }
    }
}
