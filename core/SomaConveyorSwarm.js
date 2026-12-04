// ═══════════════════════════════════════════════════════════════════════════
// SomaConveyorSwarm.js — 5-Station MAX Assembly Line for SOMA Repair & Upgrade
//
// Stations (Zero-Theatre Physical Handoffs):
//   [1. X-Ray Scout]   -> Audits SOMA file on Machine A (16-rule ESLint +
//                         non-abstract stub scan + export/import/method map).
//   [2. Organ Donor]   -> Pulls battle-tested reference patterns from MAX's
//                         own verified codebase on Machine B as a blueprint.
//   [3. 14B Builder]   -> Synthesizes surgical edits + node:assert/strict test
//                         on Machine A's RTX 5070 14B (keep_alive:0, zlib).
//   [4. Crash Tester]  -> Pre-lints test, runs static gate + isolated SOMA
//                         staging sandbox on Machine A (loops back to #3).
//   [5. Shipper]       -> Submits to SOMA Queen for peer review (if SOMA asks
//                         for security/code revisions, loops critique back to
//                         #3!), saves .bak, swaps atomically, verifies /health.
// ═══════════════════════════════════════════════════════════════════════════

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { lintSourceCode } from './SelfCodeInspector.js';
import { SomaRsiEngine } from './SomaRsiEngine.js';
import { SandboxTool } from '../tools/SandboxTool.js';

const DONOR_DOMAIN_MAP = [
    {
        domain: 'web_and_url_safety',
        regex: /\b(web|scrape|scraper|url|fetch|http|browser|html|crawl|ssrf|sanitize)\b/i,
        files: ['tools/UrlSafety.js', 'tools/WebContentGuard.js'],
        guidance: 'Enforce strict URL validation (block loopback/RFC1918/metadata IPs), cap response bytes, and strip untrusted script/style tags.'
    },
    {
        domain: 'sandbox_and_process',
        regex: /\b(shell|exec|spawn|sandbox|process|worker|pipeline|command|container|docker)\b/i,
        files: ['tools/SandboxTool.js'],
        guidance: 'Use bounded timeouts, windowsHide: true on child processes, safe path containment (reject .. traversal), and initialized numeric counters.'
    },
    {
        domain: 'filesystem_and_storage',
        regex: /\b(file|storage|compress|gzip|archive|backup|patch|directory|read|write)\b/i,
        files: ['tools/FileTools.js'],
        guidance: 'Validate workspace path containment via path.relative before disk access and use atomic temp-file writes where mutating.'
    },
    {
        domain: 'telemetry_and_health',
        regex: /\b(health|metric|velocity|cpu|memory|monitor|guardian|tracker|diagnostic|status)\b/i,
        files: ['core/Diagnostics.js'],
        guidance: 'Compute real deterministic metrics (never hardcoded 0 or empty {} placeholders); guard division by zero and initialize counters with (prev || 0).'
    },
    {
        domain: 'scheduling_and_missions',
        regex: /\b(schedule|mission|goal|curiosity|watch|planner|conductor)\b/i,
        files: ['core/ScheduleManager.js'],
        guidance: 'Verify referenced target paths exist before admitting tasks, bound state maps cleanly, and return structured deterministic receipts.'
    }
];

function isAbstractBaseClassStub(content, lineNum) {
    const lines = String(content || '').replace(/\r\n/g, '\n').split('\n');
    const idx = Math.max(0, (Number(lineNum) || 1) - 1);
    for (let i = idx; i >= Math.max(0, idx - 60); i--) {
        const m = lines[i].match(/^\s*class\s+(Base[A-Za-z0-9_]*)\b/);
        if (m) {
            const baseName = m[1];
            const hasConcreteChild = new RegExp(`class\\s+[A-Za-z0-9_]+\\s+extends\\s+${baseName}\\b`).test(content);
            if (hasConcreteChild) return true;
            break;
        }
    }
    return false;
}

function extractMethods(code) {
    const out = [];
    for (const m of String(code || '').matchAll(/^\s*(?:async\s+|static\s+)*([A-Za-z_$][\w$]*)\s*\(([^)]*)\)\s*\{/gm)) {
        if (['if', 'for', 'while', 'switch', 'catch', 'function'].includes(m[1])) continue;
        out.push(`${m[1]}(${m[2].trim()})`);
    }
    return [...new Set(out)].slice(0, 40);
}

export class SomaConveyorSwarm {
    constructor(max = null, options = {}) {
        this.max = max;
        this.somaRsi = options.somaRsi || max?.somaRsi || new SomaRsiEngine(max, options);
        this.sandboxActions = options.sandboxActions || max?.tools?.get?.('sandbox')?.actions || SandboxTool.actions;
        this.builderFn = options.builderFn || null;
        this.maxRoot = path.resolve(options.maxRoot || process.cwd());
        this.ledgerDir = path.resolve(options.ledgerDir || path.join(this.maxRoot, '.max', 'soma-conveyor'));
        this.cooldownsFile = path.join(this.ledgerDir, 'cooldowns.json');
        this.cooldownMs = Number(options.cooldownMs ?? 12 * 3600_000);
        this.failureCooldownMs = Number(options.failureCooldownMs ?? 48 * 3600_000);
        this._beltCooldowns = this._loadCooldowns();
    }

    _loadCooldowns() {
        const map = new Map();
        try {
            if (fs.existsSync(this.cooldownsFile)) {
                const raw = JSON.parse(fs.readFileSync(this.cooldownsFile, 'utf8'));
                const now = Date.now();
                for (const [k, v] of Object.entries(raw || {})) {
                    const until = typeof v === 'number' ? v : Number(v?.until || 0);
                    const fails = typeof v === 'object' ? Number(v?.failures || 0) : 0;
                    if (until > now) map.set(k, { until, failures: fails });
                }
            }
        } catch { /* non-fatal */ }
        return map;
    }

    _saveCooldowns() {
        try {
            fs.mkdirSync(this.ledgerDir, { recursive: true });
            const obj = {};
            const now = Date.now();
            for (const [k, v] of this._beltCooldowns.entries()) {
                const entry = typeof v === 'number' ? { until: v, failures: 0 } : v;
                if (entry.until > now) obj[k] = entry;
            }
            fs.writeFileSync(this.cooldownsFile, JSON.stringify(obj, null, 2), 'utf8');
        } catch { /* non-fatal */ }
    }

    _setCooldown(filePath, { failed = false } = {}) {
        const prev = this._beltCooldowns.get(filePath);
        const prevFails = typeof prev === 'object' ? Number(prev?.failures || 0) : 0;
        const failures = failed ? prevFails + 1 : 0;
        const backoffMs = failed
            ? Math.min(7 * 24 * 3600_000, this.failureCooldownMs * Math.max(1, Math.pow(2, failures - 1)))
            : this.cooldownMs;
        this._beltCooldowns.set(filePath, { until: Date.now() + backoffMs, failures });
        this._saveCooldowns();
    }

    _isOnCooldown(filePath, now = Date.now()) {
        const entry = this._beltCooldowns.get(filePath);
        if (!entry) return false;
        const until = typeof entry === 'number' ? entry : Number(entry.until || 0);
        return until > now;
    }

    // ─── Station 1: X-Ray Scout ───────────────────────────────────────────
    async xrayTarget(filePath, hintFindings = []) {
        const audit = await this.somaRsi.auditFile(filePath);
        if (!audit.success) {
            return { success: false, station: 'station1_xray', filePath, error: audit.error, blocked: audit.blocked };
        }

        const isCjs = audit.filePath.endsWith('.cjs')
            || /\b(?:module\.exports|exports\.)/.test(audit.content)
            || (!/^\s*import\s+/m.test(audit.content) && /\brequire\s*\(\s*['"]/.test(audit.content));
        const lintPath = isCjs && !audit.filePath.endsWith('.cjs')
            ? audit.filePath.replace(/\.js$/i, '.cjs')
            : audit.filePath;
        const lint = lintSourceCode(lintPath, audit.content);
        const defects = [];

        for (const err of lint.errors || []) {
            defects.push({
                kind: 'eslint',
                ruleId: err.ruleId || 'syntax',
                line: err.line || 1,
                message: err.message
            });
        }

        const lines = audit.content.replace(/\r\n/g, '\n').split('\n');
        const stubRe = /(?:placeholder\s+executed|Auto-generation\s+pending|not\s+implemented|falling\s+back\s+to\s+stub|\/\/\s*Placeholder\b(?!\s+strings\b)|\/\/\s*TODO:\s*implement)/i;
        lines.forEach((lineText, idx) => {
            const lineNum = idx + 1;
            if (stubRe.test(lineText) && !/must be implemented by child class/i.test(lineText)) {
                if (!isAbstractBaseClassStub(audit.content, lineNum)) {
                    defects.push({
                        kind: 'stub',
                        line: lineNum,
                        message: lineText.trim().slice(0, 180)
                    });
                }
            }
        });

        for (const h of hintFindings) {
            if (h?.line && !isAbstractBaseClassStub(audit.content, h.line)) {
                if (!defects.some(d => d.line === h.line)) {
                    defects.push({
                        kind: 'stub',
                        line: h.line,
                        message: String(h.text || h.pattern || '').trim().slice(0, 180)
                    });
                }
            }
        }

        const topLevelImports = (audit.content.match(/^(?:import\s+[^\r\n]+|const\s+[^\r\n]+=\s*require\([^\r\n]+\);?)/gm) || []).slice(0, 20);

        return {
            success: true,
            station: 'station1_xray',
            filePath: audit.filePath,
            isCjs,
            totalLines: audit.totalLines,
            nonEmptyLines: audit.nonEmptyLines,
            originalSha256: audit.originalSha256,
            exports: audit.exports,
            imports: topLevelImports,
            methods: extractMethods(audit.content),
            defects,
            audit
        };
    }

    async scanConveyorQueue({ dirs = ['arbiters', 'cognitive', 'core'], limit = 10 } = {}) {
        const rawScan = await this.somaRsi.scanStubs({ dirs, limit: Math.max(15, limit * 2) });
        const now = Date.now();
        const queue = [];

        for (const candidate of rawScan.targets || []) {
            if (queue.length >= limit) break;
            const onCooldown = this._isOnCooldown(candidate.filePath, now) || candidate.onCooldown;
            const xray = await this.xrayTarget(candidate.filePath, candidate.findings);
            if (!xray.success || xray.defects.length === 0) continue;

            queue.push({
                filePath: candidate.filePath,
                score: candidate.score + xray.defects.filter(d => d.kind === 'eslint').length * 4,
                onCooldown,
                defectCount: xray.defects.length,
                defects: xray.defects.slice(0, 6),
                totalLines: xray.totalLines
            });
        }

        queue.sort((a, b) => {
            if (a.onCooldown !== b.onCooldown) return a.onCooldown ? 1 : -1;
            return b.score - a.score;
        });

        return {
            success: true,
            scannedAt: new Date().toISOString(),
            queueLength: queue.length,
            queue
        };
    }

    // ─── Station 2: MAX Organ Donor (Reference Blueprint) ─────────────────
    extractDonorBlueprint(xrayArtifact, customInstruction = '') {
        const corpus = `${xrayArtifact.filePath} ${customInstruction} ${xrayArtifact.defects.map(d => d.message).join(' ')}`;
        let matched = DONOR_DOMAIN_MAP.find(entry => entry.regex.test(corpus));
        if (!matched) {
            matched = DONOR_DOMAIN_MAP[3]; // default telemetry/deterministic patterns
        }

        const donorFiles = [];
        const excerpts = [];
        for (const rel of matched.files) {
            const abs = path.join(this.maxRoot, rel);
            if (!fs.existsSync(abs)) continue;
            try {
                const raw = fs.readFileSync(abs, 'utf8').replace(/\r\n/g, '\n');
                const snippet = raw.split('\n').slice(0, 45).join('\n');
                donorFiles.push(rel);
                excerpts.push(`// Donor pattern from MAX (${rel}):\n${snippet}`);
            } catch {}
        }

        return {
            station: 'station2_donor',
            domain: matched.domain,
            donorFiles,
            guidance: matched.guidance,
            donorExcerpt: excerpts.join('\n\n').slice(0, 2600)
        };
    }

    // ─── Station 3: RTX 5070 14B Builder ──────────────────────────────────
    async synthesizeAtBuilderStation(xray, donor, { customInstruction = '', feedback = null } = {}) {
        if (typeof this.builderFn === 'function') {
            return this.builderFn({ xray, donor, customInstruction, feedback });
        }

        const excerpt = this.somaRsi._buildFocusedSourceExcerpt(
            xray.audit.content,
            xray.defects.map(d => ({ line: d.line, pattern: d.kind, text: d.message })),
            70
        );

        const defectLines = xray.defects
            .slice(0, 8)
            .map(d => `  - L${d.line} [${d.kind}]: ${d.message}`)
            .join('\n');

        const feedbackBlock = feedback
            ? [
                '',
                `PREVIOUS STATION ${feedback.fromStation || 4} REJECTION — YOU MUST FIX THIS EXACT ISSUE:`,
                `Stage: ${feedback.stage}`,
                `Feedback / Error: ${String(feedback.error || '').slice(0, 1200)}`,
                feedback.previousEdits ? `Previous Edits:\n${JSON.stringify(feedback.previousEdits, null, 2).slice(0, 1600)}` : '',
                feedback.previousTest ? `Previous Test:\n\`\`\`javascript\n${String(feedback.previousTest).slice(0, 1400)}\n\`\`\`` : ''
            ].filter(Boolean).join('\n')
            : '';

        const importStyleNote = xray.isCjs
            ? `In behaviorTest (__conveyor_verify.mjs), import "${xray.filePath}" via createRequire(import.meta.url) since it is CommonJS.`
            : `In behaviorTest (__conveyor_verify.mjs), import ONLY exported symbols (${xray.exports.join(', ') || 'default'}) from "./${xray.filePath}".`;

        const prompt = [
            'You are Station 3 (Builder) on MAX\'s 5-Station SOMA Repair Conveyor Belt.',
            `Target SOMA File: ${xray.filePath} (${xray.totalLines} lines, ${xray.isCjs ? 'CommonJS' : 'ESM'})`,
            customInstruction ? `Operator Mission: ${customInstruction}` : '',
            `Station 1 X-Ray Defects:\n${defectLines || '  - Replace stub/placeholder behavior with real deterministic logic'}`,
            `Station 2 MAX Organ-Donor Guidance (${donor.domain}): ${donor.guidance}`,
            `Preserved Exports Required: ${xray.exports.join(', ') || 'preserve module.exports'}`,
            `Top-Level Imports In File: ${xray.imports.join(' | ') || 'none (in-memory)'}`,
            `Defined Methods: ${xray.methods.join(', ') || 'see source'}`,
            donor.donorExcerpt ? `\nMAX REFERENCE PATTERN (for inspiration only — adapt cleanly to SOMA's class):\n\`\`\`javascript\n${donor.donorExcerpt}\n\`\`\`` : '',
            '',
            'SOMA TARGET SOURCE EXCERPT (copy target snippets verbatim without // --- EXCERPT --- headers):',
            '```javascript',
            excerpt,
            '```',
            feedbackBlock,
            '',
            'Return ONLY valid JSON with keys "rationale", "edits", and "behaviorTest":',
            '1. "rationale": one concise sentence explaining the real logic and safety invariants.',
            '2. "edits": [{"target":"exact multi-line snippet from SOMA file","replacement":"complete working replacement with zero TODO/placeholder/not implemented strings; initialize counters with (prev || 0); block .. path traversal if resolving paths; use ONLY imports already present in Top-Level Imports In File unless adding a top-level import hunk"}]',
            `3. "behaviorTest": a self-contained Node ESM script (__conveyor_verify.mjs) using node:assert/strict (never use __dirname or bare require() without createRequire). ${importStyleNote} Exercise the repaired method(s), assert real non-placeholder output, and call process.exit(0).`
        ].filter(Boolean).join('\n');

        const sbx = this.sandboxActions;
        if (typeof sbx?.run === 'function') {
            const inferScript = [
                "import fs from 'node:fs';",
                "import zlib from 'node:zlib';",
                "const prompt = fs.readFileSync('prompt.txt', 'utf8');",
                "const schema = {",
                "  type: 'object',",
                "  required: ['rationale', 'edits', 'behaviorTest'],",
                "  properties: {",
                "    rationale: { type: 'string' },",
                "    edits: { type: 'array', items: { type: 'object', required: ['target', 'replacement'], properties: { target: { type: 'string' }, replacement: { type: 'string' } } } },",
                "    behaviorTest: { type: 'string' }",
                "  }",
                "};",
                "const models = ['qwen2.5-coder:14b-instruct-q4_K_M', 'qwen2.5-coder:14b', 'qwen2.5-coder:7b'];",
                "let lastErr = 'no model succeeded';",
                "for (const model of models) {",
                "  try {",
                "    const res = await fetch('http://127.0.0.1:11434/api/generate', {",
                "      method: 'POST',",
                "      headers: { 'Content-Type': 'application/json' },",
                "      body: JSON.stringify({ model, prompt, format: schema, stream: false, keep_alive: 0, options: { temperature: 0.15, num_ctx: 12288, num_predict: 3200 } })",
                "    });",
                "    if (!res.ok) { lastErr = `HTTP ${res.status}`; continue; }",
                "    const data = await res.json();",
                "    const obj = JSON.parse(data.response || '{}');",
                "    if (Array.isArray(obj.edits) && obj.edits.length > 0) {",
                "      const b64 = zlib.deflateRawSync(Buffer.from(JSON.stringify(obj), 'utf8')).toString('base64');",
                "      process.stdout.write('__GZ_CONV__:' + b64 + ':__END__');",
                "      process.exit(0);",
                "    }",
                "    lastErr = 'empty edits';",
                "  } catch (e) { lastErr = e.message; }",
                "}",
                "console.error(lastErr);",
                "process.exit(1);"
            ].join('\n');

            const runRes = await sbx.run({
                backend: 'remote_machine_a',
                files: { 'prompt.txt': prompt, 'infer.mjs': inferScript },
                command: 'node infer.mjs',
                timeoutMs: 90_000
            });
            if (runRes?.success) {
                const gz = String(runRes.stdout || '').match(/__GZ_CONV__:([A-Za-z0-9+/=]+):__END__/);
                if (gz) {
                    return JSON.parse(zlib.inflateRawSync(Buffer.from(gz[1], 'base64')).toString('utf8'));
                }
            }
        }

        const localBrain = this.max?.agentBrain || this.max?.brain;
        if (!localBrain?.think) {
            throw new Error('Station 3 Builder could not reach Machine A RTX 14B or local MAX brain');
        }
        const fb = await localBrain.think(prompt, { tier: 'code', temperature: 0.15, maxTokens: 4000 });
        const txt = String(fb?.text || '').trim();
        const s = txt.indexOf('{');
        const e = txt.lastIndexOf('}');
        if (s === -1 || e <= s) throw new Error('Station 3 fallback returned non-JSON output');
        return JSON.parse(txt.slice(s, e + 1));
    }

    // ─── Stations 1 -> 2 -> 3 -> 4 -> 5 Full Conveyor Item Execution ──────
    async runConveyorItem({
        filePath,
        instruction = '',
        hintFindings = [],
        maxRounds = 3,
        autoApply = true,
        notify = false
    } = {}) {
        const conveyorId = `conv_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`;
        const startedAt = Date.now();
        const trace = {
            conveyorId,
            filePath,
            startedAt: new Date(startedAt).toISOString(),
            stations: {
                station1_xray: null,
                station2_donor: null,
                station3_builds: [],
                station4_crashtests: [],
                station5_shipper: null
            }
        };

        // Station 1: X-Ray Scout
        const xray = await this.xrayTarget(filePath, hintFindings);
        trace.stations.station1_xray = {
            success: xray.success,
            totalLines: xray.totalLines || 0,
            defectCount: xray.defects?.length || 0,
            defects: xray.defects || [],
            error: xray.error || null
        };
        if (!xray.success) {
            return { success: false, conveyorId, stage: 'station1_xray', error: xray.error, trace };
        }

        // Station 2: MAX Organ Donor
        const donor = this.extractDonorBlueprint(xray, instruction);
        trace.stations.station2_donor = {
            domain: donor.domain,
            donorFiles: donor.donorFiles,
            guidance: donor.guidance
        };

        let feedback = null;
        let finalUpgrade = null;
        let somaReviewReentries = 0;
        const totalCap = Math.max(1, Math.min(4, Number(maxRounds) || 3));

        for (let round = 1; round <= totalCap; round++) {
            // Station 3: RTX 5070 14B Builder
            let buildSpec;
            try {
                buildSpec = await this.synthesizeAtBuilderStation(xray, donor, {
                    customInstruction: instruction,
                    feedback
                });
                trace.stations.station3_builds.push({
                    round,
                    rationale: buildSpec.rationale || '',
                    editCount: Array.isArray(buildSpec.edits) ? buildSpec.edits.length : 0,
                    hasTest: Boolean(buildSpec.behaviorTest)
                });
            } catch (err) {
                trace.stations.station3_builds.push({ round, error: err.message });
                if (round < totalCap) {
                    feedback = { fromStation: 3, stage: 'synthesis', error: err.message };
                    continue;
                }
                finalUpgrade = { success: false, stage: 'station3_builder', error: err.message };
                break;
            }

            // Station 4a: Pre-lint generated test script before spinning up remote staging
            if (buildSpec.behaviorTest) {
                const testLint = lintSourceCode('__conveyor_verify.mjs', String(buildSpec.behaviorTest));
                if (testLint.count > 0 && round < totalCap) {
                    const msg = testLint.errors.slice(0, 3).map(e => `L${e.line}: ${e.message}`).join('; ');
                    trace.stations.station4_crashtests.push({ round, passed: false, stage: 'test_lint_gate', error: msg });
                    feedback = {
                        fromStation: 4,
                        stage: 'test_lint_gate',
                        error: `Generated __conveyor_verify.mjs failed ESLint: ${msg}`,
                        previousEdits: buildSpec.edits,
                        previousTest: buildSpec.behaviorTest
                    };
                    continue;
                }
            }

            // Station 4b + Station 5: Crash-Test in Machine A Staging + SOMA Queen Review + Atomic Ship
            const testFiles = buildSpec.behaviorTest
                ? { '__conveyor_verify.mjs': String(buildSpec.behaviorTest) }
                : {};
            const testCommand = buildSpec.behaviorTest ? 'node __conveyor_verify.mjs' : '';

            const res = await this.somaRsi.proposeAndVerify({
                filePath: xray.filePath,
                rationale: buildSpec.rationale || instruction || 'MAX 5-Station Conveyor repair',
                edits: buildSpec.edits,
                testFiles,
                testCommand,
                autoApply,
                notify
            });

            if (res.success) {
                trace.stations.station4_crashtests.push({
                    round,
                    passed: true,
                    staticGate: res.staticGate,
                    durationMs: res.sandboxReceipt?.durationMs || null
                });
                trace.stations.station5_shipper = {
                    shipped: autoApply ? res.status === 'applied' : false,
                    status: res.status,
                    proposalId: res.proposalId,
                    peerReview: res.peerReview
                };
                finalUpgrade = res;
                break;
            }

            // Station 5 Code-Review Re-Entry: SOMA Queen critiqued Draft #1 -> loop back to Station 3 once!
            if (res.stage === 'soma_peer_consent' && somaReviewReentries < 1 && round < totalCap) {
                somaReviewReentries++;
                const somaCritique = res.error || res.peerReview?.rationale || res.peerReview?.reason || 'Harden security/containment invariants requested by SOMA review';
                console.log(`[Conveyor] 🔄 Station 5 SOMA Code-Review critique on ${xray.filePath} -> returning to Station 3 Builder: "${somaCritique}"`);
                trace.stations.station4_crashtests.push({ round, passed: true, note: 'Passed sandbox; returned by Station 5 SOMA peer review for hardening' });
                feedback = {
                    fromStation: 5,
                    stage: 'soma_peer_review_critique',
                    error: `SOMA Queen peer review requested changes before merge: ${somaCritique}`,
                    previousEdits: buildSpec.edits,
                    previousTest: buildSpec.behaviorTest
                };
                continue;
            }

            trace.stations.station4_crashtests.push({
                round,
                passed: false,
                stage: res.stage || 'gate',
                error: res.error || 'Verification failed'
            });
            finalUpgrade = res;

            if (round < totalCap && res.stage !== 'soma_peer_consent') {
                feedback = {
                    fromStation: 4,
                    stage: res.stage || 'sandbox_gate',
                    error: res.error || JSON.stringify(res.staticGate || {}),
                    previousEdits: buildSpec.edits,
                    previousTest: buildSpec.behaviorTest
                };
            } else {
                break;
            }
        }

        trace.completedAt = new Date().toISOString();
        trace.durationMs = Date.now() - startedAt;
        trace.success = Boolean(finalUpgrade?.success);
        this._persistReceipt(conveyorId, trace);

        return {
            success: Boolean(finalUpgrade?.success),
            conveyorId,
            filePath: xray.filePath,
            proposalId: finalUpgrade?.proposalId || null,
            status: finalUpgrade?.status || null,
            stage: finalUpgrade?.stage || null,
            staticGate: finalUpgrade?.staticGate || null,
            peerReview: finalUpgrade?.peerReview || null,
            error: finalUpgrade?.error || null,
            durationMs: trace.durationMs,
            trace
        };
    }

    // ─── Run Conveyor Belt Across Queue ───────────────────────────────────
    async runBelt({
        dirs = ['arbiters', 'cognitive', 'core'],
        maxUpgrades = 1,
        maxCandidates = 3,
        targetFilter = null,
        autoApply = true,
        notify = true
    } = {}) {
        const scan = await this.scanConveyorQueue({ dirs, limit: 15 });
        const eligible = scan.queue.filter(item =>
            !item.onCooldown && (!targetFilter || item.filePath.includes(targetFilter))
        );

        if (eligible.length === 0) {
            return {
                success: true,
                processed: 0,
                upgraded: 0,
                message: 'No eligible SOMA modules queued on the conveyor belt',
                queue: scan.queue
            };
        }

        const goalUpgrades = Math.max(1, Number(maxUpgrades) || 1);
        const capCandidates = Math.max(goalUpgrades, Number(maxCandidates) || goalUpgrades * 3);
        const runs = [];
        let upgraded = 0;

        for (const item of eligible.slice(0, capCandidates)) {
            if (upgraded >= goalUpgrades) break;
            console.log(`[Conveyor] 🏭 Station 1->5 belt starting on ${item.filePath} (score=${item.score}, defects=${item.defectCount})...`);
            const res = await this.runConveyorItem({
                filePath: item.filePath,
                hintFindings: item.defects.map(d => ({ line: d.line, text: d.message })),
                autoApply,
                notify
            });
            this._setCooldown(item.filePath, { failed: !res.success });
            if (res.success) {
                upgraded++;
                console.log(`[Conveyor] ✅ Shipped ${item.filePath} (${res.proposalId})`);
            } else {
                console.warn(`[Conveyor] ⚠️ Belt item ${item.filePath} halted at ${res.stage}: ${res.error} (48h+ backoff set)`);
            }
            runs.push(res);
        }

        return {
            success: upgraded > 0,
            processed: runs.length,
            upgraded,
            runs
        };
    }

    _persistReceipt(conveyorId, trace) {
        try {
            fs.mkdirSync(this.ledgerDir, { recursive: true });
            const outPath = path.join(this.ledgerDir, `${conveyorId}.json`);
            fs.writeFileSync(outPath, JSON.stringify(trace, null, 2), 'utf8');
        } catch {}
    }

    listRuns(limit = 10) {
        try {
            if (!fs.existsSync(this.ledgerDir)) return [];
            const files = fs.readdirSync(this.ledgerDir)
                .filter(f => f.startsWith('conv_') && f.endsWith('.json'))
                .sort()
                .slice(-limit)
                .reverse();
            return files.map(f => JSON.parse(fs.readFileSync(path.join(this.ledgerDir, f), 'utf8')));
        } catch {
            return [];
        }
    }
}

export function createSomaConveyorTool(max) {
    const getSwarm = () => max?.somaConveyor || new SomaConveyorSwarm(max);
    return {
        name: 'soma_conveyor',
        description: `Run MAX's 5-Station SOMA Repair Conveyor Belt ([1. X-Ray Scout] -> [2. MAX Organ Donor] -> [3. RTX 5070 14B Builder] -> [4. Staging Crash-Tester] -> [5. SOMA Peer-Review & Atomic Shipper]).
Actions:
  - xray: { filePath } or { dirs, limit } -> run Station 1 X-Ray (16-rule ESLint + non-abstract stub scan) on SOMA
  - run_item: { filePath, instruction, maxRounds, autoApply } -> pass one specific SOMA module down all 5 stations
  - run_belt: { dirs, maxUpgrades, maxCandidates, targetFilter, autoApply } -> automatically process the top queued SOMA modules down the assembly line
  - history: { limit } -> list persisted 5-station conveyor run receipts`,
        actions: {
            xray: (args = {}) => args.filePath
                ? getSwarm().xrayTarget(args.filePath)
                : getSwarm().scanConveyorQueue(args),
            run_item: (args = {}) => getSwarm().runConveyorItem(args),
            run_belt: (args = {}) => getSwarm().runBelt(args),
            history: (args = {}) => ({ success: true, runs: getSwarm().listRuns(args.limit) })
        }
    };
}

export default SomaConveyorSwarm;
