// ═══════════════════════════════════════════════════════════════════════════
// ProjectBuilder.js — Manus-Style Autonomous Green-Field Project Engine
//
// Closed-Loop 4-Stage Pipeline:
//   Stage 1 (Bundle & Static Gate): Multi-file synthesis, real test-assertion
//           check (no empty console.log theatre), and 16-rule ESLint check.
//   Stage 2 (Linux Container Gate): Runs syntax + unit tests inside Machine A's
//           Docker 29.8.1 Linux container (remote_container, --network none),
//           with honest fallback to worktree only if remote Docker is offline.
//   Stage 3 (Live Web Preview Gate): If index.html or previewStartCommand is
//           present, boots an ephemeral localhost preview via sandbox.preview_web
//           and verifies HTTP 200 + non-empty rendered DOM/title.
//   Stage 4 (Self-Heal Loop): Feeds exact ESLint / Linux container / preview
//           errors back into MAX's code brain for up to maxRepairAttempts
//           autonomous repair rounds before persisting .max/projects/<slug>/.
// ═══════════════════════════════════════════════════════════════════════════

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { lintSourceCode } from './SelfCodeInspector.js';
import { SandboxTool, validateSandboxFiles } from '../tools/SandboxTool.js';

const REAL_ASSERTION_RE = /\b(?:assert(?:\.\w+|\s*\()|expect\s*\(|throw\s+new\s+Error\s*\()/;

export function sanitizeProjectSlug(name) {
    const slug = String(name || '')
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48);
    if (!slug) {
        throw new Error('Project name must contain at least one alphanumeric character');
    }
    return slug;
}

export function hasRealTestAssertions(code) {
    return REAL_ASSERTION_RE.test(String(code || ''));
}

function sha256(content) {
    return crypto.createHash('sha256').update(String(content ?? ''), 'utf8').digest('hex');
}

function parseJsonObject(rawText) {
    const str = String(rawText || '').trim();
    const fence = str.match(/```(?:json)?\s*([\s\S]*?)```/i);
    const body = fence ? fence[1].trim() : str;
    const start = body.indexOf('{');
    const end = body.lastIndexOf('}');
    if (start === -1 || end === -1 || end <= start) {
        throw new Error('Brain response did not contain a JSON object');
    }
    return JSON.parse(body.slice(start, end + 1));
}

export class ProjectBuilder {
    constructor(max = null, options = {}) {
        this.max = max;
        this.projectsRoot = path.resolve(options.projectsRoot || path.join(process.cwd(), '.max', 'projects'));
        this.sandboxActions = options.sandboxActions || max?.tools?.get?.('sandbox')?.actions || SandboxTool.actions;
        this.preferredBackend = options.preferredBackend || 'remote_container';
        this.fallbackBackend = options.fallbackBackend || 'worktree';
        this.maxRepairAttempts = Math.max(0, Math.min(5, Number(options.maxRepairAttempts ?? 3)));
    }

    _getSandbox() {
        return this.sandboxActions || this.max?.tools?.get?.('sandbox')?.actions || SandboxTool.actions;
    }

    _getBrain() {
        const brain = (this.max?.agentBrain && this.max.agentBrain._ready !== false)
            ? this.max.agentBrain
            : this.max?.brain;
        if (!brain?.think) {
            throw new Error('MAX code brain is unavailable to synthesize or repair project files');
        }
        return brain;
    }

    _resolveProjectDir(slug) {
        const target = path.resolve(this.projectsRoot, slug);
        const rel = path.relative(this.projectsRoot, target);
        if (rel.startsWith('..') || path.isAbsolute(rel)) {
            throw new Error(`Project slug escapes projectsRoot: ${slug}`);
        }
        return target;
    }

    async _synthesizeInitialBundle({ slug, spec, includeWeb = false }) {
        const brain = this._getBrain();
        const prompt = [
            'You are MAX building a complete, zero-dependency, production-clean green-field Node.js ESM project.',
            `Project Slug: ${slug}`,
            `Specification: ${spec}`,
            `Include Web UI (index.html): ${includeWeb ? 'YES — include a clean, self-contained index.html with interactive UI' : 'OPTIONAL (include index.html if specification is a web app/dashboard)'}`,
            '',
            'STRICT REQUIREMENTS:',
            '1. Use ONLY Node.js v22 built-in modules (node:fs, node:http, node:crypto, node:assert/strict, etc.) and vanilla HTML/CSS/JS — zero external npm dependencies required to run.',
            '2. Include "test.mjs" using `import assert from "node:assert/strict";` that thoroughly tests the real exported functions/logic and exits 0 on pass or throws on failure.',
            '3. Every JS/MJS file must be clean ESM with zero undeclared variables and zero placeholder/TODO stubs.',
            '4. Return ONLY valid JSON in this exact shape:',
            '{"summary":"one concise sentence","testCommand":"node test.mjs","files":{"src/index.mjs":"...","test.mjs":"...","index.html":"..."}}'
        ].join('\n');

        const res = await brain.think(prompt, {
            tier: 'code',
            temperature: 0.15,
            maxTokens: 6500,
            skipInlineTools: true
        });
        const parsed = parseJsonObject(res?.text || res?.response || '');
        if (!parsed.files || typeof parsed.files !== 'object' || Object.keys(parsed.files).length === 0) {
            throw new Error('Brain synthesis returned no files');
        }
        return {
            summary: String(parsed.summary || `Built ${slug}`).trim(),
            testCommand: String(parsed.testCommand || 'node test.mjs').trim(),
            files: parsed.files
        };
    }

    async _repairWithBrain({ slug, spec, files, failureStage, errorDetails, attempt }) {
        const brain = this._getBrain();
        const serializedFiles = Object.entries(files)
            .map(([rel, content]) => `--- FILE: ${rel} ---\n${content}`)
            .join('\n\n');

        const prompt = [
            `You are MAX repairing green-field project "${slug}" (Repair Attempt ${attempt}).`,
            `Specification: ${spec || slug}`,
            `Failed Stage: ${failureStage}`,
            `Exact Error / Diagnostics:\n${String(errorDetails).slice(0, 2500)}`,
            '',
            'CURRENT PROJECT FILES:',
            serializedFiles,
            '',
            'Fix the root cause without removing features or weakening tests. "test.mjs" MUST contain real `assert` checks.',
            'Return ONLY valid JSON containing the full updated contents of every modified or added file:',
            '{"rationale":"what fixed the failure","updatedFiles":{"path/to/file.mjs":"full corrected file content"}}'
        ].join('\n');

        const res = await brain.think(prompt, {
            tier: 'code',
            temperature: 0.1,
            maxTokens: 6500,
            skipInlineTools: true
        });
        const parsed = parseJsonObject(res?.text || res?.response || '');
        if (!parsed.updatedFiles || typeof parsed.updatedFiles !== 'object' || Object.keys(parsed.updatedFiles).length === 0) {
            throw new Error('Brain repair returned no updatedFiles');
        }
        return {
            rationale: String(parsed.rationale || 'Applied automated repair').trim(),
            updatedFiles: parsed.updatedFiles
        };
    }

    _runStage1StaticValidation(rawFiles, slug, testCommand) {
        const files = validateSandboxFiles(rawFiles);

        if (!files['package.json']) {
            files['package.json'] = JSON.stringify({
                name: slug,
                version: '0.1.0',
                private: true,
                type: 'module',
                scripts: { test: testCommand || 'node test.mjs' }
            }, null, 2) + '\n';
        }

        const testFiles = Object.keys(files).filter(f => /(?:^|\/)(?:test|.*(?:\.test|\.spec))\.[cm]?js$/i.test(f));
        if (testFiles.length === 0) {
            return {
                passed: false,
                files,
                stage: 'static_gate',
                error: 'Project bundle is missing a test file (e.g. "test.mjs"). Every built project must include executable tests.'
            };
        }

        const hasAssertions = testFiles.some(tf => hasRealTestAssertions(files[tf]));
        if (!hasAssertions) {
            return {
                passed: false,
                files,
                stage: 'static_gate',
                error: `Test file(s) [${testFiles.join(', ')}] contain no real assertions (assert / expect / throw new Error). Empty console.log tests are rejected.`
            };
        }

        for (const [rel, content] of Object.entries(files)) {
            if (!/\.(?:js|mjs|cjs)$/i.test(rel)) continue;
            const isBrowserScript = /^(?:public|web|client|ui)\//i.test(rel);
            const lint = lintSourceCode(isBrowserScript ? `Browser_${rel}` : rel, content);
            if (lint.count > 0) {
                const e = lint.errors[0];
                return {
                    passed: false,
                    files,
                    stage: 'eslint_gate',
                    error: `ESLint error in ${rel} at line ${e.line}: ${e.message}`
                };
            }
        }

        return { passed: true, files, testFiles };
    }

    async _runStage2ContainerTests(files, testCommand, requestedBackend) {
        const sbx = this._getSandbox();
        const jsFiles = Object.keys(files).filter(f => /\.(?:js|mjs|cjs)$/i.test(f));
        const syntaxPart = jsFiles.map(f => `node --check "${f}"`).join(' && ');
        const fullCmd = syntaxPart ? `${syntaxPart} && ${testCommand}` : testCommand;

        let res = await sbx.run({
            backend: requestedBackend || this.preferredBackend,
            files,
            command: fullCmd,
            allowNetwork: false,
            timeoutMs: 60_000
        });

        // Honest fallback ONLY when remote_container / container runtime itself is unavailable/unreachable
        if (!res.success && (res.available === false || /dispatch failed|credentials missing|HTTP 5\d\d|ECONNREFUSED|abort/i.test(res.error || ''))) {
            if ((requestedBackend || this.preferredBackend) !== this.fallbackBackend) {
                res = await sbx.run({
                    backend: this.fallbackBackend,
                    files,
                    command: fullCmd,
                    timeoutMs: 60_000
                });
            }
        }

        return res;
    }

    async _runStage3WebPreview(files, { previewStartCommand = '', previewPath = '/', requiredText = '' } = {}) {
        const hasWeb = Boolean(files['index.html'] || previewStartCommand);
        if (!hasWeb) {
            return { skipped: true, passed: true };
        }

        const sbx = this._getSandbox();
        const preview = await sbx.preview_web({
            files,
            startCommand: previewStartCommand || undefined,
            urlPath: previewPath || '/',
            waitReadyMs: 8000
        });

        if (!preview.success || preview.httpStatus !== 200) {
            return {
                skipped: false,
                passed: false,
                preview,
                error: preview.error || `Web preview returned HTTP ${preview.httpStatus}`
            };
        }

        const combinedText = `${preview.title || ''} ${preview.renderedText || ''}`.trim();
        if (!combinedText) {
            return {
                skipped: false,
                passed: false,
                preview,
                error: 'Web preview rendered an empty page (no title or visible DOM text)'
            };
        }

        if (requiredText && !combinedText.toLowerCase().includes(String(requiredText).toLowerCase())) {
            return {
                skipped: false,
                passed: false,
                preview,
                error: `Web preview did not contain required text "${requiredText}" (rendered: "${combinedText.slice(0, 200)}")`
            };
        }

        return {
            skipped: false,
            passed: true,
            preview: {
                httpStatus: preview.httpStatus,
                browserRendered: preview.browserRendered,
                title: preview.title,
                renderedExcerpt: String(preview.renderedText || '').slice(0, 500)
            }
        };
    }

    async buildProject({
        name,
        spec = '',
        files = null,
        testCommand = 'node test.mjs',
        includeWeb = false,
        previewStartCommand = '',
        previewPath = '/',
        requiredText = '',
        backend = null,
        maxRepairAttempts = null,
        notify = false
    } = {}) {
        const slug = sanitizeProjectSlug(name || spec.slice(0, 32) || 'project');
        const maxRepairs = maxRepairAttempts !== null
            ? Math.max(0, Math.min(5, Number(maxRepairAttempts)))
            : this.maxRepairAttempts;

        let workingFiles;
        let resolvedTestCmd = String(testCommand || 'node test.mjs').trim();
        let summary = spec || `Built project ${slug}`;

        if (files && typeof files === 'object' && Object.keys(files).length > 0) {
            workingFiles = { ...files };
        } else {
            if (!spec || !String(spec).trim()) {
                return { success: false, error: 'Either spec or files must be provided to buildProject' };
            }
            const initial = await this._synthesizeInitialBundle({ slug, spec, includeWeb });
            workingFiles = initial.files;
            resolvedTestCmd = initial.testCommand || resolvedTestCmd;
            summary = initial.summary || summary;
        }

        const repairHistory = [];
        let lastFailure = null;

        for (let attempt = 0; attempt <= maxRepairs; attempt++) {
            if (attempt > 0 && lastFailure) {
                try {
                    const repair = await this._repairWithBrain({
                        slug,
                        spec: spec || summary,
                        files: workingFiles,
                        failureStage: lastFailure.stage,
                        errorDetails: lastFailure.error,
                        attempt
                    });
                    const validatedPatch = validateSandboxFiles(repair.updatedFiles);
                    workingFiles = { ...workingFiles, ...validatedPatch };
                    repairHistory.push({
                        attempt,
                        stage: lastFailure.stage,
                        rationale: repair.rationale,
                        updatedFiles: Object.keys(validatedPatch)
                    });
                } catch (repairErr) {
                    return {
                        success: false,
                        slug,
                        stage: lastFailure.stage,
                        attempts: attempt,
                        repairHistory,
                        error: `Verification failed at ${lastFailure.stage} (${lastFailure.error}) and automated repair failed: ${repairErr.message}`
                    };
                }
            }

            // Stage 1: Static & Bundle Gate
            const stage1 = this._runStage1StaticValidation(workingFiles, slug, resolvedTestCmd);
            workingFiles = stage1.files;
            if (!stage1.passed) {
                lastFailure = { stage: stage1.stage, error: stage1.error };
                continue;
            }

            // Stage 2: Container / Sandbox Execution Gate
            const stage2 = await this._runStage2ContainerTests(workingFiles, resolvedTestCmd, backend);
            if (!stage2.success) {
                const detail = [stage2.error, stage2.stderr, stage2.stdout].filter(Boolean).join('\n').trim();
                lastFailure = { stage: 'container_test_gate', error: detail || 'Sandbox tests exited non-zero' };
                continue;
            }

            // Stage 3: Web Preview & DOM Render Gate
            const stage3 = await this._runStage3WebPreview(workingFiles, {
                previewStartCommand,
                previewPath,
                requiredText
            });
            if (!stage3.passed) {
                lastFailure = { stage: 'web_preview_gate', error: stage3.error };
                continue;
            }

            // All gates green! Persist project + BUILD_RECEIPT.json to .max/projects/<slug>/
            const projectDir = this._resolveProjectDir(slug);
            await fs.mkdir(projectDir, { recursive: true });

            const sha256Manifest = {};
            for (const [rel, content] of Object.entries(workingFiles)) {
                const fullDest = path.resolve(projectDir, rel);
                const relCheck = path.relative(projectDir, fullDest);
                if (relCheck.startsWith('..') || path.isAbsolute(relCheck)) {
                    throw new Error(`Refusing out-of-bounds write: ${rel}`);
                }
                await fs.mkdir(path.dirname(fullDest), { recursive: true });
                await fs.writeFile(fullDest, content, 'utf8');
                sha256Manifest[rel] = sha256(content);
            }

            const receipt = {
                slug,
                summary,
                projectDir: projectDir.replace(/\\/g, '/'),
                createdAt: new Date().toISOString(),
                attempts: attempt + 1,
                repairedCount: repairHistory.length,
                repairHistory,
                verification: {
                    passed: true,
                    eslintPassed: true,
                    backendUsed: stage2.backend,
                    runtime: stage2.runtime || null,
                    dockerVersion: stage2.dockerVersion || null,
                    host: stage2.host || 'local',
                    testCommand: resolvedTestCmd,
                    testStdout: String(stage2.stdout || '').trim().slice(0, 1500),
                    durationMs: stage2.durationMs,
                    webPreview: stage3.skipped ? null : stage3.preview
                },
                files: Object.keys(workingFiles),
                sha256Manifest
            };

            const receiptPath = path.join(projectDir, 'BUILD_RECEIPT.json');
            await fs.writeFile(receiptPath, JSON.stringify(receipt, null, 2), 'utf8');

            if (notify && this.max?.notifier?.sendReceipt) {
                await this.max.notifier.sendReceipt({
                    title: `Project Built & Verified: ${slug}`,
                    status: 'completed',
                    summary: `${summary} | Backend: ${stage2.backend}${stage2.dockerVersion ? ` (Docker ${stage2.dockerVersion})` : ''} | Files: ${Object.keys(workingFiles).length} | Repairs: ${repairHistory.length}`,
                    dm: false
                }).catch(() => {});
            }

            return {
                success: true,
                exitCode: 0,
                code: 0,
                ...receipt
            };
        }

        return {
            success: false,
            exitCode: 1,
            code: 1,
            slug,
            stage: lastFailure?.stage || 'unknown',
            attempts: maxRepairs + 1,
            repairHistory,
            error: `Project failed verification after ${maxRepairs + 1} attempt(s) at ${lastFailure?.stage}: ${lastFailure?.error}`
        };
    }

    listProjects() {
        try {
            if (!existsSync(this.projectsRoot)) return [];
            const entries = readdirSync(this.projectsRoot, { withFileTypes: true });
            const out = [];
            for (const ent of entries) {
                if (!ent.isDirectory()) continue;
                const receiptPath = path.join(this.projectsRoot, ent.name, 'BUILD_RECEIPT.json');
                if (existsSync(receiptPath)) {
                    try {
                        const r = JSON.parse(readFileSync(receiptPath, 'utf8'));
                        out.push({
                            slug: r.slug,
                            summary: r.summary,
                            projectDir: r.projectDir,
                            createdAt: r.createdAt,
                            backendUsed: r.verification?.backendUsed,
                            filesCount: r.files?.length || 0
                        });
                    } catch {}
                }
            }
            return out.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
        } catch {
            return [];
        }
    }
}

export function createProjectTool(max) {
    const getBuilder = () => max?.projectBuilder || new ProjectBuilder(max);
    return {
        name: 'project',
        description: `Manus-style autonomous green-field project builder. Synthesizes multi-file apps/tools/dashboards, runs ESLint + unit tests inside Machine A's Linux Docker 29.8.1 container, verifies web UI rendering via preview_web, auto-repairs runtime bugs, and saves verified builds to .max/projects/<slug>/.
Actions:
  - build: { name, spec, files, testCommand, includeWeb, previewStartCommand, requiredText, notify }
  - list: {} -> list verified projects in .max/projects/`,
        actions: {
            build: (args = {}) => getBuilder().buildProject(args),
            list: () => ({ success: true, projects: getBuilder().listProjects() })
        }
    };
}

export default ProjectBuilder;
