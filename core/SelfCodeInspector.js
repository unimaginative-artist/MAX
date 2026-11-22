// ═══════════════════════════════════════════════════════════════════════════
// SelfCodeInspector.js — MAX reads his own source code
//
// Scans MAX's own files for TODO/FIXME/HACK comments, incomplete patterns,
// and structural gaps. Queues findings as GoalEngine goals so MAX
// autonomously works to improve himself over time.
// ═══════════════════════════════════════════════════════════════════════════

import fs   from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { Linter } from 'eslint';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT      = path.join(__dirname, '..');

// Directories to inspect (relative to ROOT)
const SCAN_DIRS = ['core', 'tools', 'memory', 'personas', 'onboarding', 'swarm', 'debate'];

const IMMUTABLE_SKIP = new Set([
    'core/SelfImprovementEngine.js',
    'core/SelfEditor.js',
    'core/SecurityCouncil.js',
    'core/AutonomyPolicy.js',
    'core/EvalGate.js',
    'core/EvalHarness.js',
    'core/CandidateSandbox.js',
    'start-max-api.mjs',
    'launcher.mjs'
]);

function isImmutableRel(relPath) {
    const norm = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '');
    if (!norm) return false;
    if (IMMUTABLE_SKIP.has(norm)) return true;
    return [...IMMUTABLE_SKIP].some(f => norm.endsWith(`/${f}`) || norm === path.posix.basename(f));
}

const BASE_NODE_GLOBALS = {
    console: 'readonly',
    process: 'readonly',
    Buffer: 'readonly',
    URL: 'readonly',
    URLSearchParams: 'readonly',
    setTimeout: 'readonly',
    clearTimeout: 'readonly',
    setInterval: 'readonly',
    clearInterval: 'readonly',
    setImmediate: 'readonly',
    clearImmediate: 'readonly',
    queueMicrotask: 'readonly',
    structuredClone: 'readonly',
    fetch: 'readonly',
    AbortController: 'readonly',
    AbortSignal: 'readonly',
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
    TextEncoder: 'readonly',
    TextDecoder: 'readonly',
    performance: 'readonly',
    crypto: 'readonly',
    WebSocket: 'readonly',
    global: 'readonly',
    globalThis: 'readonly'
};

const CJS_GLOBALS = {
    __dirname: 'readonly',
    __filename: 'readonly',
    require: 'readonly',
    module: 'readonly',
    exports: 'readonly'
};

const BROWSER_DOM_GLOBALS = {
    document: 'readonly',
    window: 'readonly',
    navigator: 'readonly',
    location: 'readonly',
    Element: 'readonly',
    HTMLElement: 'readonly',
    Node: 'readonly',
    NodeFilter: 'readonly',
    getComputedStyle: 'readonly'
};

export function lintSourceCode(relPath, code) {
    const src = String(code || '');
    const fileStr = String(relPath || '');
    const isCjs = fileStr.endsWith('.cjs');
    const isBrowser = /Browser/i.test(fileStr) || src.includes('page.evaluate(');

    const globals = {
        ...BASE_NODE_GLOBALS,
        ...(isCjs ? CJS_GLOBALS : {}),
        ...(isBrowser ? BROWSER_DOM_GLOBALS : {})
    };

    try {
        const linter = new Linter({ configType: 'flat' });
        const messages = linter.verify(src, [{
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
                'no-unreachable': 'error',
                'no-fallthrough': 'error',
                'no-duplicate-case': 'error',
                'use-isnan': 'error',
                'valid-typeof': 'error',
                'no-self-assign': 'error',
                'no-constant-binary-expression': 'error',
                'no-dupe-else-if': 'error',
                'no-sparse-arrays': 'error',
                'no-unsafe-negation': 'error'
            }
        }]);
        const errors = (messages || []).filter(m => m && m.severity === 2);
        return { errors, count: errors.length };
    } catch {
        return { errors: [], count: 0 };
    }
}

// Patterns that indicate incomplete or improvable code
const MARKERS = [
    { pattern: /\/\/\s*TODO[:\s]/gi,        label: 'TODO',        priority: 0.65 },
    { pattern: /\/\/\s*FIXME[:\s]/gi,       label: 'FIXME',       priority: 0.85 },
    { pattern: /\/\/\s*HACK[:\s]/gi,        label: 'HACK',        priority: 0.75 },
    { pattern: /\/\/\s*INCOMPLETE/gi,       label: 'INCOMPLETE',  priority: 0.75 },
    { pattern: /throw new Error\(['"]not implemented['"]\)/gi, label: 'NOT_IMPL', priority: 0.90 },
    { pattern: /return null;\s*\/\/ placeholder/gi, label: 'PLACEHOLDER', priority: 0.70 }
];

export class SelfCodeInspector {
    constructor(goalEngine = null, selfImprovement = null, options = {}) {
        this.goals             = goalEngine?.addGoal ? goalEngine : (goalEngine?.goals || null);
        this.selfImprovement   = selfImprovement || goalEngine?.selfImprovement || null;
        this.includeBaselines  = options.includeBaselines ?? true;
        this._lastRun          = 0;
        this._findings         = [];
    }

    // ─── Run a full inspection pass ───────────────────────────────────────
    async inspect() {
        const now = Date.now();
        this._findings = [];

        for (const dir of SCAN_DIRS) {
            const dirPath = path.join(ROOT, dir);
            if (!fs.existsSync(dirPath)) continue;

            const files = fs.readdirSync(dirPath)
                .filter(f => f.endsWith('.js') || f.endsWith('.mjs'))
                .map(f => path.join(dirPath, f));

            for (const file of files) {
                this._scanFile(file);
            }
        }

        // Also scan launcher
        this._scanFile(path.join(ROOT, 'launcher.mjs'));

        // Ingest real failing tests from latest EvalHarness baseline
        if (this.includeBaselines) {
            this._scanEvalBaselines();
        }

        this._lastRun = now;
        console.log(`[SelfInspector] 🔍 Scanned ${SCAN_DIRS.length} dirs — found ${this._findings.length} items`);
        return this._findings;
    }

    _scanFile(filePath) {
        try {
            const content  = fs.readFileSync(filePath, 'utf8');
            const lines    = content.split('\n');
            const relPath  = path.relative(ROOT, filePath);

            for (const { pattern, label, priority } of MARKERS) {
                let match;
                pattern.lastIndex = 0;

                while ((match = pattern.exec(content)) !== null) {
                    // Find which line number
                    const upTo   = content.slice(0, match.index);
                    const lineNo = upTo.split('\n').length;
                    const line   = lines[lineNo - 1]?.trim() || '';

                    this._findings.push({
                        file:     relPath,
                        line:     lineNo,
                        label,
                        text:     line.slice(0, 120),
                        priority
                    });
                }
            }

            const lintRes = lintSourceCode(relPath, content);
            for (const err of lintRes.errors) {
                this._findings.push({
                    file:           relPath,
                    line:           err.line || 1,
                    label:          `ESLINT_${err.ruleId || 'error'}`,
                    text:           `${err.ruleId || 'lint'}: ${err.message}`.slice(0, 120),
                    priority:       0.92,
                    kind:           'eslint',
                    ruleId:         err.ruleId || 'lint',
                    baselineErrors: lintRes.count
                });
            }
        } catch { /* non-fatal — skip unreadable files */ }
    }

    _scanEvalBaselines(evalDir = path.join(ROOT, '.max', 'eval')) {
        try {
            if (!fs.existsSync(evalDir)) return [];

            const baselineFiles = fs.readdirSync(evalDir)
                .filter(f => f.startsWith('baseline-') && f.endsWith('.json'))
                .map(f => {
                    const full = path.join(evalDir, f);
                    return { full, mtimeMs: fs.statSync(full).mtimeMs };
                })
                .sort((a, b) => b.mtimeMs - a.mtimeMs);

            if (baselineFiles.length === 0) return [];

            const latest = JSON.parse(fs.readFileSync(baselineFiles[0].full, 'utf8'));
            const aliasMap = {
                'BinaryVectors.test.js': 'memory/MaxMemory.js',
                'BrainFallback.test.js': 'core/Brain.js',
                'SomaBridgeResilience.test.js': 'core/SomaBridge.js'
            };

            const added = [];
            const seenPairs = new Set();

            for (const [key, status] of Object.entries(latest?.tests || {})) {
                if (status === 'passed') continue;

                const parts = String(key).split('::');
                const suiteAndRel = parts[0] || '';
                const testName = parts.slice(1).join('::') || 'test';
                const testRel = suiteAndRel.replace(/^unit\//, '').replace(/\\/g, '/');
                if (!testRel.endsWith('.js')) continue;

                const baseTest = path.posix.basename(testRel);
                const stem = baseTest.replace(/\.test\.js$/, '');
                const directCand = testRel.replace(/^test\/unit\//, '').replace(/^test\//, '').replace(/\.test\.js$/, '.js');

                const candidates = [
                    aliasMap[baseTest],
                    directCand,
                    `core/${stem}.js`,
                    `tools/${stem}.js`,
                    `memory/${stem}.js`
                ].filter(Boolean);

                const mappedRel = candidates.find(cand => {
                    const norm = cand.replace(/\\/g, '/');
                    return !isImmutableRel(norm) && fs.existsSync(path.join(ROOT, norm));
                });

                if (!mappedRel) continue;
                const normMapped = mappedRel.replace(/\\/g, '/');
                const dedupeKey = `${normMapped}::${testRel}`;
                if (seenPairs.has(dedupeKey)) continue;
                seenPairs.add(dedupeKey);

                const finding = {
                    file:        normMapped,
                    line:        1,
                    label:       'FAILING_TEST',
                    text:        `${testRel} :: ${testName}`.slice(0, 120),
                    priority:    0.95,
                    kind:        'failing_test',
                    failingTest: testRel,
                    testName
                };
                this._findings.push(finding);
                added.push(finding);
            }

            return added;
        } catch {
            return [];
        }
    }

    // ─── Queue top findings as GoalEngine goals ───────────────────────────
    queueGoals(maxGoals = 3) {
        if (!this.goals || this._findings.length === 0) return [];

        // Sort by priority, dedupe by file+line
        const seen    = new Set();
        const unique  = this._findings
            .sort((a, b) => b.priority - a.priority)
            .filter(f => {
                const key = `${f.file}:${f.line}`;
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
            });

        const queued = [];
        for (const finding of unique.slice(0, maxGoals)) {
            const title = `Self-improvement: ${finding.label} in ${finding.file}:${finding.line}`;
            const desc  = `Found a ${finding.label} in my own source code that needs attention.\nFile: ${finding.file} (line ${finding.line})\nCode: ${finding.text}\nInvestigate and improve this.`;

            const id = this.goals.addGoal({
                title,
                description: desc,
                type:        'improvement',
                source:      'auto',
                priority:    finding.priority
            });

            if (id) queued.push({ id, finding });
        }

        return queued;
    }

    async inspectAndPropose({ maxProposals = 1, minPriority = 0.85 } = {}) {
        await this.inspect();
        if (!this.selfImprovement || this._findings.length === 0) return [];

        const cooldowns = this.selfImprovement._fileCooldowns || new Map();
        const cooldownMs = Number(process.env.MAX_FILE_RSI_COOLDOWN_MS || 4 * 60 * 60 * 1000);
        const now = Date.now();

        const candidates = [...this._findings]
            .sort((a, b) => b.priority - a.priority)
            .filter(f => {
                const normFile = f.file.replace(/\\/g, '/');
                if (isImmutableRel(normFile)) return false;
                if ((f.priority || 0) < minPriority) return false;
                const lastMod = cooldowns.get(normFile) || cooldowns.get(f.file) || 0;
                return (now - lastMod) >= cooldownMs;
            });

        const proposed = [];
        for (const finding of candidates.slice(0, maxProposals)) {
            const normFile = finding.file.replace(/\\/g, '/');
            const startLine = Math.max(1, finding.line - 15);
            const endLine = finding.line + 25;
            const insight = `Resolve ${finding.label} at ${normFile}:${finding.line} (${finding.text})`;
            const windowOpts = { startLine, endLine };
            if (finding.kind) {
                windowOpts.defectType = finding.kind;
                if (finding.failingTest) windowOpts.failingTest = finding.failingTest;
                if (finding.baselineErrors !== undefined) windowOpts.baselineErrors = finding.baselineErrors;
            }
            const res = await this.selfImprovement.onCuriosityInsight(normFile, insight, windowOpts);
            if (res) proposed.push({ finding, proposal: res });
        }
        return proposed;
    }

    // ─── Summarize findings for display ───────────────────────────────────
    getSummary() {
        if (this._findings.length === 0) return 'No issues found in self-inspection.';

        const byLabel = {};
        for (const f of this._findings) {
            byLabel[f.label] = (byLabel[f.label] || 0) + 1;
        }

        const breakdown = Object.entries(byLabel)
            .sort((a, b) => b[1] - a[1])
            .map(([label, count]) => `${label}: ${count}`)
            .join(', ');

        return `Self-inspection: ${this._findings.length} findings (${breakdown})`;
    }

    getStatus() {
        return {
            findings: this._findings.length,
            lastRun:  this._lastRun ? new Date(this._lastRun).toISOString() : 'never',
            summary:  this.getSummary()
        };
    }
}
