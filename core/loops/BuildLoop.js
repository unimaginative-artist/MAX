// ═══════════════════════════════════════════════════════════════════════════
// BuildLoop.js — adversarial engineering cycle (real execution)
//
// Phases:
//   1. Research  — grep + read relevant files; inject SOMA context if needed
//   2. Draft     — brain generates a concrete implementation plan
//   3. Debate    — DebateEngine adversarially challenges the plan
//   4. Refine    — if MODIFY, apply verdict conditions to the plan
//   5. Execute   — max.executeAgenticThink() → LLM calls file.patch/write/replace for real
//   6. Verify    — git diff evidence + optional verifyCommand
// ═══════════════════════════════════════════════════════════════════════════

import { runEngineering, reviewCandidate, engineering, candidatePath } from '../EngineeringWorkspace.js';
import { DevinBuildLoop } from '../DevinBuildLoop.js';
import fs   from 'fs/promises';
import path from 'path';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { codingVerification, commandSucceeded } from '../CodingVerification.js';

const execFileAsync = promisify(execFile);

// Legacy fallback only when SOMA is co-located; Machine A SOMA routes via soma_conveyor / soma_rsi
const SOMA_ROOT = process.env.SOMA_ROOT
    || path.join(process.env.USERPROFILE || process.env.HOME || '', 'Desktop', 'SOMA');

export class BuildLoop {
    constructor(config = {}) {
        this.workspaceRoot = config.workspaceRoot || null;
    }

    _resolveRoot(max) {
        return path.resolve(engineering.getStore()?.dir || this.workspaceRoot || max?.workspaceRoot || process.cwd());
    }

    _isTestOnlyGoal(goal) {
        const text = `${goal?.title || ''} ${goal?.description || ''}`;
        return goal?.type === 'testing'
            || goal?.source === 'test_scanner'
            || /\b(?:improve test coverage|create unit test|write unit test|add unit test)\b/i.test(text);
    }

    _isAllowedTestDeltaPath(relPath) {
        const norm = String(relPath || '').replace(/\\/g, '/');
        return /^test\/unit\/.+\.(?:test|spec)\.[mc]?[jt]sx?$/i.test(norm);
    }

    async run(goal, max) {
        const root = this._resolveRoot(max);
        if (!max._autonomyPolicyInstalled) {
            if (max.jobStore?.db) throw Error('Engineering requires the tool policy');
            return this._run(goal,max);
        }
        if (goal.tdd) {
            if (goal.tdd.suites?.some(s=>s.kind !== 'jest' || !s.paths?.length ||
                s.paths.some(p=>!/^test[\w./-]*\.js$/.test(p) && !/^[\w-]+\.test\.js$/.test(p))))
                throw Error('Structured goals require named Jest test paths');
            const review = (files,ctx)=>reviewCandidate(max,goal,files,ctx);
            return new DevinBuildLoop(max,{repoRoot:root,review}).executeTddCycle({...goal.tdd,task:goal.title});
        }
        return runEngineering(max,root,goal,()=>this._run({...goal,promoteToSoma:false},max));
    }

    async _run(goal, max) {
        console.log(`\n[BuildLoop] 🏗️  "${goal.title}"`);
        const rootDir = this._resolveRoot(max);

        // Fast Reactive Coding Path: targeted single-file & unit-test goals skip the 5-LLM-call
        // upfront debate overhead and run directly through the 4-tool ReactiveCodingLoop.
        const mentionedPaths = this._extractFilePaths(goal.title);
        const isTargetedCodingGoal = Boolean(max?.codingLoop)
            && !goal.useFullDebate
            && (this._isTestOnlyGoal(goal) || mentionedPaths.length > 0);
        if (isTargetedCodingGoal) {
            console.log(`  [BuildLoop] ⚡ Routing targeted coding goal through 4-tool ReactiveCodingLoop`);
            let taskText = goal.description && goal.description !== goal.title
                ? `${goal.title}\n\n${goal.description}`
                : goal.title;
            let verifyCmd = goal.verifyCommand || goal.testCommand || null;
            if (this._isTestOnlyGoal(goal) && mentionedPaths.length > 0) {
                const srcRel = mentionedPaths[0].replace(/\\/g, '/');
                const m = srcRel.match(/^(core|tools|server|memory)\/(.+)\.[mc]?js$/i);
                const testTarget = m ? `test/unit/${m[1].toLowerCase()}/${m[2]}.test.js` : null;
                if (testTarget) {
                    taskText = `Create a new Jest unit test file at ${testTarget} that tests ${srcRel}. First read ${srcRel} (read-only — do NOT edit or patch ${srcRel}), then create ${testTarget} with TOOL:file:write.`;
                    if (!verifyCmd) {
                        verifyCmd = `node --experimental-vm-modules node_modules/jest/bin/jest.js "${testTarget}" --runInBand --forceExit`;
                    }
                }
            }
            const rcl = await max.codingLoop.run(taskText, {
                cwd: rootDir,
                requiresEdit: true,
                verifyCommand: verifyCmd
            });
            return {
                goal: goal.title,
                success: rcl.success === true,
                state: rcl.success ? 'completed' : 'failed',
                reason: rcl.reason,
                summary: rcl.finalResponse || `ReactiveCodingLoop ${rcl.reason}`,
                modifiedFiles: rcl.modifiedFiles || [],
                toolResults: rcl.receipts || [],
                evidence: (rcl.modifiedFiles || []).map(f => `Modified: ${f}`)
            };
        }

        // ── Phase 1: Research ─────────────────────────────────────────────
        const research = await this._research(goal, max);
        for (const name of this._extractFilePaths(goal.title).slice(0,3)) {
            const impact = max.graph?.getImpact?.(name);
            if (impact) research['Dependency impact for '+name] = JSON.stringify(impact).slice(0,1200);
        }
        console.log(`  [BuildLoop] 📖 Research: ${Object.keys(research).length} files read`);

        // ── Phase 2: Draft implementation plan ───────────────────────────
        const draft = await this._draft(goal, research, max);
        console.log(`  [BuildLoop] 📝 Draft plan ready`);

        // ── Phase 3: Adversarial debate ───────────────────────────────────
        let finalPlan = draft;

        // Try SOMA 3-role Engineering Swarm first if available, else local DebateEngine
        let verdict = null;
        if (max.soma?.available && typeof max.tools?.execute === 'function' && (typeof max.tools.has !== 'function' || max.tools.has('soma'))) {
            try {
                console.log(`  [BuildLoop] 🐝 Querying SOMA Engineering Swarm debate...`);
                const swarmRes = await max.tools.execute('soma', 'swarm_debate', {
                    plan: draft,
                    target: goal.title
                });
                if (swarmRes?.success && swarmRes.debate) {
                    const d = swarmRes.debate;
                    verdict = {
                        recommendation: d.recommendation || (d.approved ? 'APPROVE' : (d.rejected ? 'REJECT' : 'MODIFY')),
                        confidence: d.confidence ?? 0.85,
                        reasoning: d.reasoning || d.summary || JSON.stringify(d),
                        conditions: d.conditions || d.requiredChanges || null
                    };
                    console.log(`  [BuildLoop] 🐝 SOMA Swarm Verdict: ${verdict.recommendation} (confidence: ${(verdict.confidence * 100).toFixed(0)}%)`);
                }
            } catch (err) {
                console.warn(`  [BuildLoop] SOMA Swarm debate query failed, falling back to local: ${err.message}`);
            }
        }

        if (!verdict && max.debate) {
            console.log(`  [BuildLoop] ⚔️  Running local adversarial debate...`);
            const debateResult = await max.debate.debate({
                title:       `Implementation plan: "${goal.title}"`,
                description: `Proposed approach:\n${draft}`,
                stakes:      'medium'
            });
            verdict = debateResult.verdict;
            console.log(`  [BuildLoop] 📋 Verdict: ${verdict.recommendation} (confidence: ${(verdict.confidence * 100).toFixed(0)}%)`);
        }

        if (verdict) {
            if (verdict.recommendation === 'REJECT' && verdict.confidence >= 0.75) {
                console.log(`  [BuildLoop] ❌ Plan rejected — ${verdict.reasoning?.slice(0, 80)}`);
                if (!engineering.getStore()) max.outcomes?.record({
                    agent: 'BuildLoop', action: 'build:rejected',
                    context: { title: goal.title },
                    result: verdict.reasoning, success: false, reward: -0.1
                });
                return {
                    goal:    goal.title,
                    success: false,
                    summary: `Build plan rejected by adversarial review: ${verdict.reasoning}`
                };
            }

            if ((verdict.recommendation === 'MODIFY' || verdict.recommendation === 'REJECT') && verdict.conditions) {
                console.log(`  [BuildLoop] 🔧 Refining plan per debate conditions...`);
                const refined = await max.brain.think(
                    `Refine this implementation plan based on required changes.\n\n` +
                    `ORIGINAL PLAN:\n${draft}\n\n` +
                    `REQUIRED CHANGES:\n${verdict.conditions}\n\n` +
                    `Return only the improved plan. Be specific and concrete.`,
                    { temperature: 0.2, maxTokens: 700, tier: 'smart' }
                );
                finalPlan = refined.text;
            }
        }

        // ── Snapshot workspace BEFORE any mutating tool call ──────────────
        const snapshot = await this._captureWorkspaceSnapshot(rootDir);
        let execResult = {
            success: false,
            summary: '',
            modifiedFiles: [],
            toolResults: [],
            evidence: []
        };
        let verified = false;
        let rolledBack = false;
        let integrityReport = { ok: true, deltaPaths: [] };

        try {
            // ── Phase 4: Execute with real tool calls ─────────────────────
            execResult = await this._execute(goal, finalPlan, research, max);
            integrityReport = await this._evaluateWorkspaceIntegrity(goal, snapshot, rootDir);
            execResult.modifiedFiles = [...new Set([...(execResult.modifiedFiles || []), ...integrityReport.deltaPaths])];
            console.log(`  [BuildLoop] ⚡ Execution complete (${execResult.modifiedFiles.length} files changed)`);

            if (!integrityReport.ok) {
                console.warn(`  [BuildLoop] 🛡️ Integrity violation: ${integrityReport.reason} — rolling back workspace`);
                await this._rollbackWorkspaceSnapshot(snapshot, rootDir);
                rolledBack = true;
                execResult = {
                    ...execResult,
                    success: false,
                    summary: `Rolled back due to repository integrity violation: ${integrityReport.reason}`,
                    integrityViolation: integrityReport.reason
                };
            } else {
                // ── Phase 5: Test-driven iteration ────────────────────────
                const testResult = await this._runTestLoop(goal, execResult, max, snapshot, rootDir);
                if (testResult) execResult = testResult;

                integrityReport = await this._evaluateWorkspaceIntegrity(goal, snapshot, rootDir);
                execResult.modifiedFiles = [...new Set([...(execResult.modifiedFiles || []), ...integrityReport.deltaPaths])];

                if (!integrityReport.ok) {
                    console.warn(`  [BuildLoop] 🛡️ Post-test integrity violation: ${integrityReport.reason} — rolling back workspace`);
                    await this._rollbackWorkspaceSnapshot(snapshot, rootDir);
                    rolledBack = true;
                    execResult = {
                        ...execResult,
                        success: false,
                        summary: `Rolled back due to repository integrity violation: ${integrityReport.reason}`,
                        integrityViolation: integrityReport.reason
                    };
                } else {
                    // ── Phase 6: Verify ───────────────────────────────────
                    verified = await this._verify(goal, execResult, max, integrityReport.deltaPaths);
                    if (!verified && integrityReport.deltaPaths.length > 0) {
                        console.warn(`  [BuildLoop] ↩️ Verification failed — rolling back ${integrityReport.deltaPaths.length} uncommitted workspace change(s)`);
                        await this._rollbackWorkspaceSnapshot(snapshot, rootDir);
                        rolledBack = true;
                    }
                }
            }
        } catch (err) {
            console.error(`  [BuildLoop] 💥 Unhandled execution error: ${err.message} — rolling back workspace`);
            await this._rollbackWorkspaceSnapshot(snapshot, rootDir).catch(() => {});
            throw err;
        }

        console.log(`  [BuildLoop] ${verified ? '✅' : '⚠️ '} Verification: ${verified ? 'passed' : (rolledBack ? 'failed (rolled back cleanly)' : 'failed')}`);

        if (!engineering.getStore()) max.outcomes?.record({
            agent:   'BuildLoop',
            action:  `build:${goal.type}`,
            context: { title: goal.title, plan: finalPlan.slice(0, 120) },
            result:  execResult.summary,
            success: verified,
            reward:  verified ? 0.9 : -0.1
        });

        // Push outcome to SOMA's memory so SOMA knows what MAX has been building
        if (!engineering.getStore() && max.soma?.available) {
            const mem = `MAX build: "${goal.title}" — ${verified ? 'succeeded' : 'rolled back / failed'}. ` +
                        (execResult.summary || '').slice(0, 300);
            max.soma.remember(mem, { source: 'MAX_BuildLoop', success: verified }).catch(() => {});
        }

        // ── Phase 7: Promotion Gate (Workshop-to-Production Pipeline) ────────
        if (verified && goal.promoteToSoma === true && max.soma?.available && execResult.modifiedFiles?.length > 0) {
            const somaFiles = execResult.modifiedFiles.filter(f => f.toLowerCase().includes('soma'));
            for (const sf of somaFiles) {
                try {
                    const norm = sf.replace(/\\/g, '/');
                    const rel = norm.includes('/SOMA/') ? norm.split('/SOMA/')[1] : path.basename(sf);
                    const content = await fs.readFile(sf, 'utf8');
                    console.log(`  [BuildLoop] 🚀 Promoting verified workshop change "${rel}" to Machine A Main SOMA...`);
                    const promResult = await max.soma.promoteToMainSoma({
                        relativePath: rel,
                        content,
                        rationale: `Goal verified: ${goal.title}`
                    });
                    if (promResult.success) {
                        console.log(`  [BuildLoop] 🏆 Promoted ${rel} to Machine A Main SOMA!`);
                    }
                } catch (e) {
                    console.warn(`  [BuildLoop] ⚠️ SOMA promotion skipped for ${sf}: ${e.message}`);
                }
            }
        }

        return {
            goal: goal.title,
            success: verified,
            rolledBack,
            summary: execResult.summary,
            toolResults: execResult.toolResults || [],
            verification: {
                ...(execResult.testVerification || {}),
                passed: verified,
                rolledBack,
                integrityViolation: execResult.integrityViolation || null
            }
        };
    }

    // ── Phase 1: Research — grep + read relevant files ────────────────────
    async _research(goal, max) {
        const fileContents = {};
        const goalText = goal.title + ' ' + (goal.description || '');

        // Grep for keywords — finds real files rather than guessing paths
        const keywords = goalText
            .split(/\s+/)
            .filter(w => w.length > 4 && /^[a-zA-Z]/.test(w))
            .slice(0, 4)
            .join('|');

        if (keywords) {
            try {
                const grepResult = await max.tools.execute('file', 'grep', {
                    pattern:    keywords,
                    filePattern: '.js',
                    maxResults: 20,
                    ignoreCase: true
                });
                const files = [...new Set((grepResult?.matches || []).map(m => m.file))].slice(0, 5);
                for (const f of files) {
                    const r = await max.tools.execute('file', 'read', { filePath: f, maxLines: 200 }).catch(() => null);
                    if (r?.content) fileContents[f] = r.content.slice(0, 3000);
                }
            } catch { /* non-fatal */ }
        }

        // Also read any explicitly mentioned file paths
        for (const filePath of this._extractFilePaths(goalText).slice(0, 4)) {
            if (fileContents[filePath]) continue;
            const r = await max.tools.execute('file', 'read', { filePath }).catch(() => null);
            if (r?.content) fileContents[filePath] = r.content.slice(0, 3000);
        }

        // SOMA context: on Machine B, SOMA lives across LAN on Machine A (inspect via sandbox:inspect_soma)
        const isSomaTask = goalText.toLowerCase().includes('soma')
            || Object.keys(fileContents).some(f => f.toLowerCase().includes('soma'));

        if (isSomaTask) {
            let loadedLocal = false;
            try {
                const claudeMd = await fs.readFile(path.join(SOMA_ROOT, 'CLAUDE.md'), 'utf8');
                fileContents['SOMA/CLAUDE.md'] = claudeMd.slice(0, 4000);
                loadedLocal = true;
                console.log(`  [BuildLoop] 🧠 Local SOMA context loaded`);
            } catch { /* SOMA lives remotely on Machine A */ }

            if (!loadedLocal && typeof max.tools?.execute === 'function' && (!max.tools.has || max.tools.has('sandbox'))) {
                const targetMatch = goalText.match(/\b((?:arbiters|core|server)\/[\w\-./]+\.[mc]?js)\b/);
                if (targetMatch) {
                    const remoteRead = await max.tools.execute('sandbox', 'inspect_soma', {
                        filePath: targetMatch[1],
                        startLine: 1,
                        endLine: 220
                    }).catch(() => null);
                    if (remoteRead?.success && remoteRead.content) {
                        fileContents[`SOMA_REMOTE:${targetMatch[1]}`] = remoteRead.content.slice(0, 3500);
                        console.log(`  [BuildLoop] 🧠 Remote Machine-A SOMA context loaded (${targetMatch[1]})`);
                    }
                }
            }
        }

        return fileContents;
    }

    // ── Phase 2: Generate a concrete implementation plan ─────────────────
    async _draft(goal, research, max) {
        const isTestOnly = this._isTestOnlyGoal(goal);
        const codeBlock = Object.entries(research)
            .filter(([k]) => k !== 'SOMA/CLAUDE.md')
            .map(([p, c]) => `FILE: ${p}\n\`\`\`\n${c}\n\`\`\``)
            .join('\n\n');

        const scopeDirective = isTestOnly
            ? `\nSCOPE CONSTRAINT: This is a TEST-CREATION goal. Plan ONLY new/updated unit test file(s) under test/unit/... — NEVER modify core/, tools/, or server/ production files.\n`
            : '';

        const brain = max.agentBrain || max.brain;
        const result = await brain.think(
            `Generate a concrete implementation plan for this engineering goal.\n\n` +
            `GOAL: ${goal.title}\n` +
            (goal.description ? `DETAILS: ${goal.description}\n\n` : '\n') +
            scopeDirective +
            (codeBlock ? `RELEVANT CODE:\n${codeBlock}\n\n` : '') +
            `Describe step-by-step: which files change, what exactly changes, and why. Be specific.`,
            { temperature: 0.3, maxTokens: 900, tier: 'smart' }
        );

        return result.text;
    }

    // ── Phase 4: Execute — MAX actually calls tools to implement the plan ─
    async _execute(goal, plan, research, max) {
        const goalText = goal.title + ' ' + (goal.description || '');
        const isTestOnly = this._isTestOnlyGoal(goal);
        const isSomaTask = goalText.toLowerCase().includes('soma')
            || Object.keys(research).some(f => f.toLowerCase().includes('soma'));

        const codeContext = Object.entries(research)
            .filter(([k]) => k !== 'SOMA/CLAUDE.md')
            .map(([p, c]) => `FILE: ${p}\n${c.slice(0, 1500)}`)
            .join('\n\n');

        let localSomaExists = false;
        if (isSomaTask) {
            localSomaExists = await fs.access(SOMA_ROOT).then(() => true).catch(() => false);
        }

        const somaNote = isSomaTask
            ? (localSomaExists
                ? `\n\nSOMA files are at ${SOMA_ROOT}. Use surgical patches only.`
                : `\n\nSOMA runs remotely on Machine A (192.168.1.254). DO NOT write local SOMA files on Machine B — ` +
                  `inspect via TOOL:sandbox:inspect_soma:{"filePath":"<relPath>"} and upgrade via ` +
                  `TOOL:soma_conveyor:run_item:{"filePath":"<relPath>"} or TOOL:soma_rsi:upgrade.`) +
              (research['SOMA/CLAUDE.md']
                  ? `\n\nSOMA ARCHITECTURE (summary):\n${research['SOMA/CLAUDE.md'].slice(0, 1500)}`
                  : '')
            : '';

        const testScopeNote = isTestOnly
            ? `\nSTRICT TEST-ONLY SCOPE (enforced with automatic rollback):\n` +
              `• Create or update ONLY unit test files under test/unit/... (for example: test/unit/core/<Name>.test.js)\n` +
              `• NEVER modify, overwrite, rename, move, or archive any file in core/, tools/, server/, memory/, agents/, or archive/\n` +
              `• NEVER place *.test.js files inside core/ or tests/ — always use test/unit/...\n`
            : '';

        const prompt =
            `You are executing an engineering task. Use your tools to implement the changes — ` +
            `DO NOT describe what you would do, actually DO it with TOOL: calls.\n\n` +
            `GOAL: ${goal.title}\n` +
            (goal.description ? `DETAILS: ${goal.description}\n\n` : '\n') +
            `APPROVED PLAN:\n${plan}\n\n` +
            (codeContext ? `CURRENT CODE:\n${codeContext}\n\n` : '') +
            somaNote +
            testScopeNote + '\n\n' +
            `TOOL CALL FORMAT (follow exactly):\n` +
            `• Creating a NEW file:\n` +
            `  TOOL:file:write:{"filePath":"<path>","content":"<full file content>"}\n` +
            `• Modifying an EXISTING file (surgical block replacement):\n` +
            `  TOOL:file:patch:{"filePath":"<path>","blocks":[{"find":"<exact existing lines>","replace":"<updated lines>"}]}\n` +
            `• Reading a file:\n` +
            `  TOOL:file:read:{"filePath":"<path>"}\n` +
            `• Searching code:\n` +
            `  TOOL:file:grep:{"pattern":"<text>","filePattern":".js"}\n\n` +
            `FILE EDITING RULES (follow exactly):\n` +
            `• Modifying an EXISTING file → ALWAYS use file:patch with blocks (auto-reverts on syntax or truncation error)\n` +
            `• Creating a NEW file → use file:write (e.g. TOOL:file:write:{"filePath":"test/unit/core/Example.test.js","content":"..."})\n` +
            `• NEVER use file:write or shell commands to overwrite or move an existing source file\n` +
            `• NEVER skip wiring: if you create a new non-test module, patch it into its loader/importer\n` +
            `WORKFLOW: file:read / file:grep to inspect exact lines → file:patch to update → verify.\n` +
            `When finished, output: "DONE: [one paragraph describing exactly what was changed and where]"`;

        console.log(`  [BuildLoop] 🤖 Executing via agentic think loop...`);
        const isEco = process.env.MAX_ECO_MODE === 'true' || process.env.MAX_CLUSTER_ROLE === 'worker';
        const maxTokens = isEco ? 2048 : 4096;
        const adaptive = goal?._adaptive || null;
        const effectivePrompt = adaptive?.tactic
            ? `ADAPTIVE ESCALATION (Tier ${adaptive.tier}, tactic=${adaptive.tactic}, cause=${adaptive.failureClass || 'retry'}): Change strategy to directly address the failure before editing.\n\n${prompt}`
            : prompt;
        const result = await max.executeAgenticThink(effectivePrompt, {
            temperature: 0.15, maxTokens, tier: 'code', goal, jobId: goal.jobId,
            think: adaptive ? Boolean(adaptive.think) : undefined,
            adaptiveTier: adaptive?.tier,
            source: goal.source, channelId: goal.channelId, messageId: goal.messageId,
            approvalTimeoutMs: goal.source === 'discord' ? 300_000 : 30_000
        });

        // Extract which files were modified from tool calls
        const toolCallsMade = Array.isArray(result.toolCallsMade) ? result.toolCallsMade : [];
        const modifiedFiles = [...new Set(
            toolCallsMade
                .filter(t => typeof t === 'string' && /TOOL:file:(write|replace|patch)/.test(t))
                .map(t => { const m = t.match(/"filePath"\s*:\s*"([^"]+)"/); return m?.[1]; })
                .filter(Boolean)
        )];

        const toolResults = Array.isArray(result.toolResults) ? [...result.toolResults] : [];
        // Rescue test-only runs where the model emitted `FILE: test/unit/...test.js` code instead of TOOL:file:write
        if (isTestOnly && modifiedFiles.length === 0 && typeof max?.tools?.execute === 'function') {
            const rawOut = String(result.text || result.response || '');
            const fencedMatch = rawOut.match(/(?:^|\r?\n)\s*FILE:\s*(test\/unit\/[^\s\r\n]+\.(?:test|spec)\.[mc]?[jt]sx?)\s*\r?\n```[a-zA-Z0-9_-]*\r?\n([\s\S]+?)\r?\n```/i);
            const plainMatch = !fencedMatch
                ? rawOut.match(/(?:^|\r?\n)\s*FILE:\s*(test\/unit\/[^\s\r\n]+\.(?:test|spec)\.[mc]?[jt]sx?)\s*\r?\n([\s\S]+)$/i)
                : null;
            const fileMatch = fencedMatch || plainMatch;
            if (fileMatch) {
                const candidatePath = fileMatch[1].trim().replace(/\\/g, '/');
                const candidateCode = fileMatch[2].trim();
                if (this._isAllowedTestDeltaPath(candidatePath) && candidateCode.length >= 20) {
                    const writeRes = await max.tools.execute('file', 'write', {
                        filePath: candidatePath,
                        content: `${candidateCode}\n`
                    }).catch(err => ({ success: false, error: err.message }));
                    toolResults.push({ tool: 'file', action: 'write', filePath: candidatePath, success: writeRes?.success === true, result: writeRes });
                    if (writeRes?.success === true) {
                        modifiedFiles.push(candidatePath);
                    }
                }
            }
        }

        // Notify SOMA if we touched SOMA files and SOMA is online
        const somaFiles = modifiedFiles.filter(f => f.toLowerCase().includes('soma'));
        if (!engineering.getStore() && somaFiles.length > 0 && max.soma?.available) {
            for (const f of somaFiles) {
                console.log(`  [BuildLoop] 📡 Notifying SOMA: ${path.basename(f)} changed`);
                await max.soma.notifyFileChanged(f).catch(() => {});
            }
        }

        return {
            success: result.success === true,
            state: result.state,
            summary: result.text || result.response || '',
            modifiedFiles,
            toolResults,
            evidence: result.evidence || []
        };
    }

    // ── Test-driven iteration — detect test cmd, run, fix failures, repeat ─
    async _runTestLoop(goal, execResult, max, snapshot = null, rootDir = process.cwd()) {
        if (!execResult.modifiedFiles || execResult.modifiedFiles.length === 0) {
            return execResult;
        }

        const hasCodeFiles = execResult.modifiedFiles.some(f => /\.[mc]?[jt]sx?$/i.test(f));
        if (!hasCodeFiles) {
            return execResult;
        }

        const MAX_RETRIES = 2;
        let lastExec = execResult;

        for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
            const testCmd = await this._detectTestCommand(goal, lastExec, max, rootDir);
            if (!testCmd) return lastExec;

            console.log(`  [BuildLoop] 🧪 Test run ${attempt}/${MAX_RETRIES}: ${testCmd}`);
            const testRun = await this._runChecked(testCmd, max, rootDir).catch(() => null);
            if (!testRun) {
                return {
                    ...lastExec,
                    success: false,
                    testVerification: { passed: false, command: testCmd, error: 'Test runner returned no result' }
                };
            }

            const passed = commandSucceeded(testRun);
            if (passed) {
                console.log(`  [BuildLoop] ✅ Tests passed on attempt ${attempt}`);
                const postVerifyReceipts = [];
                for (const rawFile of (lastExec.modifiedFiles || [])) {
                    const fullPath = candidatePath(rawFile) || (path.isAbsolute(rawFile) ? rawFile : path.join(rootDir, rawFile));
                    const diskContent = await fs.readFile(fullPath, 'utf8').catch(() => null);
                    if (typeof diskContent === 'string') {
                        postVerifyReceipts.push({
                            tool: 'file',
                            action: 'read',
                            success: true,
                            params: { filePath: rawFile },
                            result: { path: fullPath, content: diskContent, truncated: false }
                        });
                    }
                }
                postVerifyReceipts.push({
                    tool: 'shell',
                    action: 'run',
                    success: true,
                    params: { command: testCmd },
                    result: { ...testRun, command: testCmd }
                });
                max.adaptiveReasoning?.recordOutcome?.({
                    intent: 'code_modification',
                    complexity: 0.65,
                    initialTier: goal?._adaptive?.tier ?? 1,
                    finalTier: attempt > 1 ? Math.min(3, (goal?._adaptive?.tier ?? 1) + (attempt - 1)) : (goal?._adaptive?.tier ?? 1),
                    escalations: attempt - 1,
                    failureClass: null,
                    passed: true,
                    latencyMs: 0
                });
                return {
                    ...lastExec,
                    toolResults: [...(lastExec.toolResults || []), ...postVerifyReceipts],
                    testVerification: { passed: true, command: testCmd, exitCode: testRun.code ?? testRun.exitCode }
                };
            }

            const failures = ((testRun.stdout || '') + '\n' + (testRun.stderr || '')).slice(0, 2000);
            console.log(`  [BuildLoop] ❌ Tests failed — ${attempt < MAX_RETRIES ? 're-running execute with failure context' : 'stopping retries'}`);

            if (attempt === MAX_RETRIES) {
                max.adaptiveReasoning?.recordOutcome?.({
                    intent: 'code_modification',
                    complexity: 0.65,
                    initialTier: goal?._adaptive?.tier ?? 1,
                    finalTier: Math.min(3, (goal?._adaptive?.tier ?? 1) + (attempt - 1)),
                    escalations: attempt - 1,
                    failureClass: 'test_failure',
                    passed: false,
                    latencyMs: 0
                });
                break;
            }

            const adapt = max.adaptiveReasoning?.nextAdaptation?.({
                currentTier: goal?._adaptive?.tier ?? 1,
                failureReason: failures,
                escalationsUsed: attempt - 1,
                maxEscalations: MAX_RETRIES - 1
            }) || null;
            if (adapt?.shouldRetry) {
                console.log(`  [BuildLoop] 🧠 Adaptive escalation → Tier ${adapt.nextTier} (tactic: ${adapt.tactic}, cause: ${adapt.failureClass})`);
            }

            const scopeReminder = this._isTestOnlyGoal(goal)
                ? `\nIMPORTANT: Fix ONLY the unit test file under test/unit/... — DO NOT modify any production file in core/, tools/, or server/.`
                : '';

            const fixGoal = {
                ...goal,
                _adaptive: adapt?.shouldRetry
                    ? { tier: adapt.nextTier, think: adapt.think, tactic: adapt.tactic, failureClass: adapt.failureClass }
                    : goal._adaptive,
                title: `Fix test failures: ${goal.title}`,
                description: `Tests failed with:\n${failures}\n\nFix the issue so all tests pass.${scopeReminder}`
            };
            const retryExec = await this._execute(fixGoal, lastExec.summary, {}, max);
            const mergedFiles = [...new Set([...(lastExec.modifiedFiles || []), ...(retryExec.modifiedFiles || [])])];
            lastExec = {
                ...retryExec,
                modifiedFiles: mergedFiles,
                toolResults: [...(lastExec.toolResults || []), ...(retryExec.toolResults || [])]
            };

            if (snapshot) {
                const retryIntegrity = await this._evaluateWorkspaceIntegrity(goal, snapshot, rootDir);
                if (!retryIntegrity.ok) {
                    return {
                        ...lastExec,
                        success: false,
                        integrityViolation: retryIntegrity.reason,
                        testVerification: { passed: false, command: testCmd, error: retryIntegrity.reason }
                    };
                }
            }
        }

        console.log(`  [BuildLoop] ⚠️  Tests still failing after ${MAX_RETRIES} attempts`);
        return {
            ...lastExec,
            success: false,
            testVerification: { passed: false, error: 'Tests still failing after bounded retries' }
        };
    }

    async _detectTestCommand(goal, execResult, max, rootDir = process.cwd()) {
        if (goal.testCommand) return goal.testCommand;
        if (goal.verifyCommand && goal.verifyCommand.includes('test')) return goal.verifyCommand;

        // Prefer fast targeted Jest run on newly created/edited unit tests + matching module tests
        const jestBin = path.join(rootDir, 'node_modules', 'jest', 'bin', 'jest.js');
        const hasJestBin = await fs.access(jestBin).then(() => true).catch(() => false);
        if (hasJestBin && Array.isArray(execResult?.modifiedFiles) && execResult.modifiedFiles.length > 0) {
            const candidateTests = new Set();
            for (const rawFile of execResult.modifiedFiles) {
                const rel = path.isAbsolute(rawFile)
                    ? path.relative(rootDir, rawFile).replace(/\\/g, '/')
                    : String(rawFile).replace(/\\/g, '/');
                if (/^test\/unit\/.+\.(?:test|spec)\.[mc]?[jt]sx?$/i.test(rel)) {
                    const exists = await fs.access(path.join(rootDir, rel)).then(() => true).catch(() => false);
                    if (exists) candidateTests.add(rel);
                } else {
                    const m = rel.match(/^(core|tools|server|memory)\/([\w\-]+)\.[mc]?js$/i);
                    if (m) {
                        const mapped = `test/unit/${m[1].toLowerCase()}/${m[2]}.test.js`;
                        const exists = await fs.access(path.join(rootDir, mapped)).then(() => true).catch(() => false);
                        if (exists) candidateTests.add(mapped);
                    }
                }
            }
            if (candidateTests.size > 0 && candidateTests.size <= 6) {
                const quoted = [...candidateTests].map(p => `"${p}"`).join(' ');
                return `node --experimental-vm-modules node_modules/jest/bin/jest.js ${quoted} --runInBand --forceExit`;
            }
        }

        const isEco = process.env.MAX_ECO_MODE === 'true' || process.env.MAX_CLUSTER_ROLE === 'worker';
        if (isEco) {
            return 'npm run test:unit';
        }

        try {
            const pkgRaw = await fs.readFile(path.join(rootDir, 'package.json'), 'utf8');
            const pkg = JSON.parse(pkgRaw);
            if (pkg.scripts?.['test:unit']) return 'npm run test:unit';
            if (pkg.scripts?.test && !pkg.scripts.test.includes('no test')) return 'npm test';
        } catch { /* ignore */ }

        try { await fs.access(path.join(rootDir, 'jest.config.js')); return 'npx jest'; } catch { /* ignore */ }
        try { await fs.access(path.join(rootDir, 'vitest.config.js')); return 'npx vitest run'; } catch { /* ignore */ }
        return null;
    }

    // ── Phase 6: Verify — check receipts + physical delta + optional verifyCommand ─
    async _verify(goal, execResult, max, deltaPaths = []) {
        if (execResult.success !== true || execResult.testVerification?.passed === false) return false;
        if (!codingVerification(execResult.toolResults || []).passed) return false;
        if (!execResult.toolResults?.some(r => r.success === true)) return false;

        const effectivePaths = [...new Set([...(execResult.modifiedFiles || []), ...(deltaPaths || [])])];

        // Test-only goals MUST produce a verified unit test under test/unit/... that passed its test run
        if (this._isTestOnlyGoal(goal)) {
            const hasAllowedTestFile = effectivePaths.some(p => this._isAllowedTestDeltaPath(p));
            if (!hasAllowedTestFile) return false;
            if (execResult.testVerification?.passed !== true) return false;
        } else if (effectivePaths.length === 0) {
            // Never accept generic "No changes were made" as completion unless an explicit verifyCommand passes
            const alreadyDone = /\b(?:already implemented|already exists|already up[- ]to[- ]date)\b/i.test(execResult.summary || '');
            if (!alreadyDone || !goal.verifyCommand) return false;
        }

        if (goal.verifyCommand) {
            const r = await this._runChecked(goal.verifyCommand, max, this._resolveRoot(max));
            return commandSucceeded(r);
        }

        return true;
    }

    // ── Workspace Snapshot, Integrity Evaluation & Atomic Rollback ────────
    async _captureWorkspaceSnapshot(rootDir) {
        const gitDirExists = await fs.access(path.join(rootDir, '.git')).then(() => true).catch(() => false);
        if (gitDirExists) {
            try {
                const entries = await this._readGitStatusEntries(rootDir);
                const preUntracked = new Set();
                const preDirtyBuffers = new Map();
                for (const entry of entries) {
                    if (entry.untracked) {
                        preUntracked.add(entry.relPath);
                    } else {
                        const buf = await fs.readFile(path.join(rootDir, entry.relPath)).catch(() => null);
                        preDirtyBuffers.set(entry.relPath, buf);
                    }
                }
                return { mode: 'git', rootDir, preUntracked, preDirtyBuffers };
            } catch { /* fall through to filesystem snapshot if git binary unavailable */ }
        }

        const files = await this._snapshotDirectoryFiles(rootDir);
        return { mode: 'fs', rootDir, files };
    }

    async _readGitStatusEntries(rootDir) {
        const { stdout } = await execFileAsync('git', ['status', '--porcelain=v1', '-uall'], {
            cwd: rootDir,
            windowsHide: true,
            maxBuffer: 10 * 1024 * 1024
        });
        const entries = [];
        for (const rawLine of stdout.split(/\r?\n/)) {
            if (!rawLine || rawLine.length < 4) continue;
            const status = rawLine.slice(0, 2);
            let relPart = rawLine.slice(3).trim();
            if (relPart.includes(' -> ')) {
                const [oldPart, newPart] = relPart.split(' -> ');
                const cleanOld = oldPart.replace(/^"|"$/g, '').replace(/\\/g, '/');
                const cleanNew = newPart.replace(/^"|"$/g, '').replace(/\\/g, '/');
                entries.push({ status: 'D ', relPath: cleanOld, untracked: false });
                entries.push({ status: '??', relPath: cleanNew, untracked: true });
                continue;
            }
            relPart = relPart.replace(/^"|"$/g, '').replace(/\\/g, '/');
            entries.push({
                status,
                relPath: relPart,
                untracked: status === '??'
            });
        }
        return entries;
    }

    async _snapshotDirectoryFiles(rootDir) {
        const map = new Map();
        const skipDirs = new Set(['.git', 'node_modules', '.max', 'dist']);
        const walk = async (dir) => {
            const entries = await fs.readdir(dir, { withFileTypes: true }).catch(() => []);
            for (const e of entries) {
                const full = path.join(dir, e.name);
                if (e.isDirectory()) {
                    if (!skipDirs.has(e.name)) await walk(full);
                } else if (e.isFile()) {
                    const rel = path.relative(rootDir, full).replace(/\\/g, '/');
                    const buf = await fs.readFile(full).catch(() => null);
                    if (buf !== null) map.set(rel, buf);
                }
            }
        };
        await walk(rootDir);
        return map;
    }

    async _computeWorkspaceDelta(snapshot, rootDir) {
        const createdFiles = [];
        const touchedTracked = [];
        const touchedDirty = [];

        if (snapshot.mode === 'git') {
            const entries = await this._readGitStatusEntries(rootDir);
            const seenCurrent = new Set();
            for (const entry of entries) {
                seenCurrent.add(entry.relPath);
                if (entry.untracked) {
                    if (!snapshot.preUntracked.has(entry.relPath)) {
                        createdFiles.push(entry.relPath);
                    }
                } else if (!snapshot.preDirtyBuffers.has(entry.relPath)) {
                    touchedTracked.push(entry.relPath);
                } else {
                    const prevBuf = snapshot.preDirtyBuffers.get(entry.relPath);
                    const curBuf = await fs.readFile(path.join(rootDir, entry.relPath)).catch(() => null);
                    const same = (prevBuf === null && curBuf === null)
                        || (Buffer.isBuffer(prevBuf) && Buffer.isBuffer(curBuf) && prevBuf.equals(curBuf));
                    if (!same) touchedDirty.push(entry.relPath);
                }
            }
            for (const [relPath, prevBuf] of snapshot.preDirtyBuffers.entries()) {
                if (!seenCurrent.has(relPath)) {
                    const curBuf = await fs.readFile(path.join(rootDir, relPath)).catch(() => null);
                    const same = (prevBuf === null && curBuf === null)
                        || (Buffer.isBuffer(prevBuf) && Buffer.isBuffer(curBuf) && prevBuf.equals(curBuf));
                    if (!same) touchedDirty.push(relPath);
                }
            }
        } else {
            const currentFiles = await this._snapshotDirectoryFiles(rootDir);
            for (const [relPath, curBuf] of currentFiles.entries()) {
                if (!snapshot.files.has(relPath)) {
                    createdFiles.push(relPath);
                } else if (!snapshot.files.get(relPath).equals(curBuf)) {
                    touchedDirty.push(relPath);
                }
            }
            for (const relPath of snapshot.files.keys()) {
                if (!currentFiles.has(relPath)) {
                    touchedDirty.push(relPath);
                }
            }
        }

        const deltaPaths = [...new Set([...createdFiles, ...touchedTracked, ...touchedDirty])];
        return { deltaPaths, createdFiles, touchedTracked, touchedDirty };
    }

    async _evaluateWorkspaceIntegrity(goal, snapshot, rootDir) {
        if (!snapshot) return { ok: true, deltaPaths: [] };
        const delta = await this._computeWorkspaceDelta(snapshot, rootDir);
        const { deltaPaths, touchedTracked, touchedDirty } = delta;

        // 1. Test-only goals may ONLY create/edit unit test files under test/unit/...
        if (this._isTestOnlyGoal(goal)) {
            const forbidden = deltaPaths.filter(p => !this._isAllowedTestDeltaPath(p));
            if (forbidden.length > 0) {
                return {
                    ok: false,
                    reason: `Test-only goal modified forbidden path(s): ${forbidden.join(', ')}`,
                    ...delta
                };
            }
        }

        // 2. Misplaced test files inside production directories are forbidden on ALL goals
        const misplaced = deltaPaths.filter(p =>
            /^(?:core|tools|server|memory|agents|archive)\/.*\.(?:test|spec)\.[mc]?[jt]sx?$/i.test(p)
        );
        if (misplaced.length > 0) {
            return {
                ok: false,
                reason: `Misplaced test file(s) inside production directory: ${misplaced.join(', ')}`,
                ...delta
            };
        }

        // 3. Poseidon >15% non-empty line-drop guard (defeats shell mv/echo bypasses too)
        const allowDeletion = goal?.allowDeletion === true
            || /\b(?:delete|remove|deprecate|archive)\b/i.test(goal?.title || '');
        if (!allowDeletion) {
            const countNonEmpty = (txt) => String(txt || '').split('\n').filter(l => l.trim().length > 0).length;
            for (const relPath of [...touchedTracked, ...touchedDirty]) {
                if (!/\.[mc]?[jt]sx?$/i.test(relPath)) continue;
                let beforeText = null;
                if (snapshot.mode === 'git') {
                    if (snapshot.preDirtyBuffers.has(relPath)) {
                        const b = snapshot.preDirtyBuffers.get(relPath);
                        beforeText = b ? b.toString('utf8') : '';
                    } else {
                        const shown = await execFileAsync('git', ['show', `HEAD:${relPath}`], {
                            cwd: rootDir,
                            windowsHide: true,
                            maxBuffer: 10 * 1024 * 1024
                        }).catch(() => null);
                        beforeText = shown?.stdout ?? null;
                    }
                } else if (snapshot.files.has(relPath)) {
                    beforeText = snapshot.files.get(relPath).toString('utf8');
                }
                if (beforeText === null) continue;
                const afterText = await fs.readFile(path.join(rootDir, relPath), 'utf8').catch(() => '');
                const beforeLines = countNonEmpty(beforeText);
                const afterLines = countNonEmpty(afterText);
                if (beforeLines >= 25 && afterLines < Math.floor(beforeLines * 0.85)) {
                    return {
                        ok: false,
                        reason: `Poseidon truncation guard triggered on ${relPath} (${beforeLines} -> ${afterLines} non-empty lines)`,
                        ...delta
                    };
                }
            }
        }

        return { ok: true, ...delta };
    }

    async _rollbackWorkspaceSnapshot(snapshot, rootDir) {
        if (engineering.getStore()) return; // Entire candidate is discarded on exit.
        if (!snapshot) return;
        const { createdFiles, touchedTracked, touchedDirty } = await this._computeWorkspaceDelta(snapshot, rootDir);

        // 1. Delete newly created untracked files & prune newly created empty parent dirs
        for (const relPath of createdFiles) {
            const fullPath = path.join(rootDir, relPath);
            await fs.rm(fullPath, { recursive: true, force: true }).catch(() => {});
            let parent = path.dirname(fullPath);
            while (parent && parent !== rootDir && parent.startsWith(rootDir)) {
                const remaining = await fs.readdir(parent).catch(() => ['__non_empty__']);
                if (remaining.length > 0) break;
                await fs.rmdir(parent).catch(() => {});
                parent = path.dirname(parent);
            }
        }

        // 2. Restore newly touched tracked files from git HEAD
        if (snapshot.mode === 'git' && touchedTracked.length > 0) {
            for (const relPath of touchedTracked) {
                await execFileAsync('git', ['reset', 'HEAD', '--', relPath], { cwd: rootDir, windowsHide: true }).catch(() => {});
                await execFileAsync('git', ['checkout', '--', relPath], { cwd: rootDir, windowsHide: true }).catch(() => {});
            }
        }

        // 3. Restore pre-dirty (or fs-mode) files byte-for-byte
        for (const relPath of touchedDirty) {
            const fullPath = path.join(rootDir, relPath);
            const origBuf = snapshot.mode === 'git'
                ? snapshot.preDirtyBuffers.get(relPath)
                : snapshot.files.get(relPath);
            if (origBuf === null || origBuf === undefined) {
                await fs.rm(fullPath, { force: true }).catch(() => {});
            } else {
                await fs.mkdir(path.dirname(fullPath), { recursive: true });
                await fs.writeFile(fullPath, origBuf);
            }
        }
    }

    // Shell policy is enforced centrally by MAX's ToolRegistry wrapper.
    async _runChecked(command, max, cwd = process.cwd()) {
        return max.tools.execute('shell', 'run', { command, cwd });
    }

    _extractFilePaths(text) {
        const explicit = text.match(
            /(?:(?:\.\/|\.\.\/|\/|[A-Za-z]:[\\/])(?:[\w\-. /\\]+[\\/])*[\w\-]+\.\w{1,6}|(?:core|tools|server|memory|agents|test|scripts)[\\/][\w\-./\\]+\.\w{1,6})/g
        ) || [];
        return [...new Set(explicit)].filter(p => !p.startsWith('http'));
    }
}
