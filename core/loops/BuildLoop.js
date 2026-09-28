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

import fs   from 'fs/promises';
import path from 'path';
import { codingVerification, commandSucceeded } from '../CodingVerification.js';

// Where SOMA lives — override with SOMA_ROOT env var if you move it
const SOMA_ROOT = process.env.SOMA_ROOT
    || path.join(process.env.USERPROFILE || process.env.HOME || '', 'Desktop', 'SOMA');

export class BuildLoop {
    async run(goal, max) {
        console.log(`\n[BuildLoop] 🏗️  "${goal.title}"`);

        // ── Phase 1: Research ─────────────────────────────────────────────
        const research = await this._research(goal, max);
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
                max.outcomes?.record({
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

        // ── Phase 4: Execute with real tool calls ─────────────────────────
        let execResult = await this._execute(goal, finalPlan, research, max);
        console.log(`  [BuildLoop] ⚡ Execution complete (${execResult.modifiedFiles?.length ?? 0} files changed)`);

        // ── Phase 5: Test-driven iteration — run tests, fix failures, repeat ─
        const testResult = await this._runTestLoop(goal, execResult, max);
        if (testResult) execResult = testResult;

        // ── Phase 6: Verify ───────────────────────────────────────────────
        const verified = await this._verify(goal, execResult, max);
        console.log(`  [BuildLoop] ${verified ? '✅' : '⚠️ '} Verification: ${verified ? 'passed' : 'unclear'}`);

        max.outcomes?.record({
            agent:   'BuildLoop',
            action:  `build:${goal.type}`,
            context: { title: goal.title, plan: finalPlan.slice(0, 120) },
            result:  execResult.summary,
            success: verified,
            reward:  verified ? 0.9 : 0.3
        });

        // Push outcome to SOMA's memory so SOMA knows what MAX has been building
        if (max.soma?.available) {
            const mem = `MAX build: "${goal.title}" — ${verified ? 'succeeded' : 'partial'}. ` +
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

        return { goal: goal.title, success: verified, summary: execResult.summary, toolResults: execResult.toolResults || [],
            verification: { ...(execResult.testVerification || {}), passed: verified } };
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

        // SOMA context: if working on SOMA code, inject CLAUDE.md architecture
        const isSomaTask = goalText.toLowerCase().includes('soma')
            || Object.keys(fileContents).some(f => f.toLowerCase().includes('soma'));

        if (isSomaTask) {
            try {
                const claudeMd = await fs.readFile(path.join(SOMA_ROOT, 'CLAUDE.md'), 'utf8');
                fileContents['SOMA/CLAUDE.md'] = claudeMd.slice(0, 4000);
                console.log(`  [BuildLoop] 🧠 SOMA context loaded`);
            } catch { /* SOMA not mounted or CLAUDE.md missing */ }
        }

        return fileContents;
    }

    // ── Phase 2: Generate a concrete implementation plan ─────────────────
    async _draft(goal, research, max) {
        const codeBlock = Object.entries(research)
            .filter(([k]) => k !== 'SOMA/CLAUDE.md')
            .map(([p, c]) => `FILE: ${p}\n\`\`\`\n${c}\n\`\`\``)
            .join('\n\n');

        const brain = max.agentBrain || max.brain;
        const result = await brain.think(
            `Generate a concrete implementation plan for this engineering goal.\n\n` +
            `GOAL: ${goal.title}\n` +
            (goal.description ? `DETAILS: ${goal.description}\n\n` : '\n') +
            (codeBlock ? `RELEVANT CODE:\n${codeBlock}\n\n` : '') +
            `Describe step-by-step: which files change, what exactly changes, and why. Be specific.`,
            { temperature: 0.3, maxTokens: 900, tier: 'smart' }
        );

        return result.text;
    }

    // ── Phase 4: Execute — MAX actually calls tools to implement the plan ─
    // This is the critical phase. Uses taskThink() so the LLM runs in the
    // full agentic loop and calls file.grep/read/patch/write for real.
    // brain.think() would just describe what to do — taskThink() does it.
    async _execute(goal, plan, research, max) {
        const goalText = goal.title + ' ' + (goal.description || '');
        const isSomaTask = goalText.toLowerCase().includes('soma')
            || Object.keys(research).some(f => f.toLowerCase().includes('soma'));

        const codeContext = Object.entries(research)
            .filter(([k]) => k !== 'SOMA/CLAUDE.md')
            .map(([p, c]) => `FILE: ${p}\n${c.slice(0, 1500)}`)
            .join('\n\n');

        const somaNote = isSomaTask
            ? `\n\nSOMA files are at ${SOMA_ROOT}. Use absolute paths for all SOMA edits.` +
              (research['SOMA/CLAUDE.md']
                  ? `\n\nSOMA ARCHITECTURE (summary):\n${research['SOMA/CLAUDE.md'].slice(0, 1500)}`
                  : '')
            : '';

        const prompt =
            `You are executing an engineering task. Use your tools to implement the changes — ` +
            `DO NOT describe what you would do, actually DO it with TOOL: calls.\n\n` +
            `GOAL: ${goal.title}\n` +
            (goal.description ? `DETAILS: ${goal.description}\n\n` : '\n') +
            `APPROVED PLAN:\n${plan}\n\n` +
            (codeContext ? `CURRENT CODE:\n${codeContext}\n\n` : '') +
            somaNote + '\n\n' +
            `TOOL CALL FORMAT (follow exactly):\n` +
            `• Creating a NEW file:\n` +
            `  TOOL:file:write:{"filePath":"<path>","content":"<full file content>"}\n` +
            `• Modifying an EXISTING file:\n` +
            `  TOOL:file:patch:{"filePath":"<path>","anchor":"<exact code to replace>","content":"<replacement code>"}\n` +
            `• Reading a file:\n` +
            `  TOOL:file:read:{"filePath":"<path>"}\n` +
            `• Searching code:\n` +
            `  TOOL:file:grep:{"pattern":"<text>","filePattern":".js"}\n\n` +
            `FILE EDITING RULES (follow exactly):\n` +
            `• Modifying an EXISTING file → ALWAYS use file:patch (anchor-based, auto-reverts on syntax error)\n` +
            `• Creating a NEW file → use file:write\n` +
            `• NEVER use file:write on an existing file — it overwrites everything, destroying code\n` +
            `• NEVER skip wiring: if you create a new file, you must also patch it into its loader/importer\n` +
            `WORKFLOW: file:grep to find exact anchor text → file:patch to insert/replace → file:grep to verify.\n` +
            `When finished, output: "DONE: [one paragraph describing exactly what was changed and where]"`;

        console.log(`  [BuildLoop] 🤖 Executing via agentic think loop...`);
        const isEco = process.env.MAX_ECO_MODE === 'true' || process.env.MAX_CLUSTER_ROLE === 'worker';
        const maxTokens = isEco ? 2048 : 4096;
        const result = await max.executeAgenticThink(prompt, {
            temperature: 0.15, maxTokens, tier: 'code', goal, jobId: goal.jobId,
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

        // Notify SOMA if we touched SOMA files and SOMA is online
        const somaFiles = modifiedFiles.filter(f => f.toLowerCase().includes('soma'));
        if (somaFiles.length > 0 && max.soma?.available) {
            for (const f of somaFiles) {
                console.log(`  [BuildLoop] 📡 Notifying SOMA: ${path.basename(f)} changed`);
                await max.soma.notifyFileChanged(f).catch(() => {});
            }
        }

        return { success: result.success === true, state: result.state, summary: result.text || result.response || '', modifiedFiles,
            toolResults: result.toolResults || [], evidence: result.evidence || [] };
    }

    // ── Test-driven iteration — detect test cmd, run, fix failures, repeat ─
    async _runTestLoop(goal, execResult, max) {
        // If no files were touched, skip testing to conserve CPU
        if (!execResult.modifiedFiles || execResult.modifiedFiles.length === 0) {
            return execResult;
        }

        // Check if any modified files are code files (.js, .mjs, .cjs, .ts)
        const hasCodeFiles = execResult.modifiedFiles.some(f => /\.[mc]?[jt]sx?$/i.test(f));
        if (!hasCodeFiles) {
            return execResult;
        }

        const MAX_RETRIES = 2;
        const testCmd = await this._detectTestCommand(goal, execResult, max);
        if (!testCmd) return execResult;

        let lastExec = execResult;
        for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
            console.log(`  [BuildLoop] 🧪 Test run ${attempt}/${MAX_RETRIES}: ${testCmd}`);
            const testRun = await this._runChecked(testCmd, max).catch(() => null);
            if (!testRun) return { ...lastExec, success: false, testVerification: { passed: false, command: testCmd, error: 'Test runner returned no result' } };

            const passed = commandSucceeded(testRun);
            if (passed) {
                console.log(`  [BuildLoop] ✅ Tests passed on attempt ${attempt}`);
                return { ...lastExec, testVerification: { passed: true, command: testCmd, exitCode: testRun.code ?? testRun.exitCode } };
            }

            const failures = (testRun.stdout + '\n' + testRun.stderr).slice(0, 2000);
            console.log(`  [BuildLoop] ❌ Tests failed — re-running execute with failure context`);

            if (attempt === MAX_RETRIES) break;

            // Feed failures back as a correction step
            const fixGoal = {
                ...goal,
                title: `Fix test failures: ${goal.title}`,
                description: `Tests failed with:\n${failures}\n\nFix the code so all tests pass.`
            };
            lastExec = await this._execute(fixGoal, lastExec.summary, {}, max);
        }

        console.log(`  [BuildLoop] ⚠️  Tests still failing after ${MAX_RETRIES} attempts`);
        return { ...lastExec, success: false, testVerification: { passed: false, command: testCmd, error: 'Tests still failing after bounded retries' } };
    }

    async _detectTestCommand(goal, execResult, max) {
        if (goal.testCommand) return goal.testCommand;
        if (goal.verifyCommand && goal.verifyCommand.includes('test')) return goal.verifyCommand;

        // In eco mode or cluster worker mode, run unit tests to keep laptop cool and quiet
        const isEco = process.env.MAX_ECO_MODE === 'true' || process.env.MAX_CLUSTER_ROLE === 'worker';
        if (isEco) {
            return 'npm run test:unit';
        }

        try {
            const pkgRaw = await fs.readFile(path.join(process.cwd(), 'package.json'), 'utf8');
            const pkg = JSON.parse(pkgRaw);
            if (pkg.scripts?.['test:unit']) return 'npm run test:unit';
            if (pkg.scripts?.test && !pkg.scripts.test.includes('no test')) return 'npm test';
        } catch {}

        try { await fs.access(path.join(process.cwd(), 'jest.config.js')); return 'npx jest --passWithNoTests'; } catch {}
        try { await fs.access(path.join(process.cwd(), 'vitest.config.js')); return 'npx vitest run'; } catch {}
        return null;
    }

    // ── Phase 6: Verify — check git diff + optional verifyCommand ─────────
    async _verify(goal, execResult, max) {
        if (execResult.success !== true || execResult.testVerification?.passed === false) return false;
        if (!codingVerification(execResult.toolResults || []).passed) return false;
        if (!execResult.toolResults?.some(r => r.success === true)) return false;
        // Nothing modified → fail fast (unless summary says it was already correct)
        if (execResult.modifiedFiles?.length === 0) {
            const alreadyDone = /already|no change|nothing to|up.to.date/i.test(execResult.summary || '');
            if (!alreadyDone) return false;
        }

        // If goal has an explicit shell verify command, run it
        if (goal.verifyCommand) {
            const r = await this._runChecked(goal.verifyCommand, max);
            return commandSucceeded(r);
        }

        // Completion is grounded in receipts, never a model's YES vote or
        // unrelated pre-existing dirty files in git status.
        return true;
    }

    // Shell policy is enforced centrally by MAX's ToolRegistry wrapper.
    async _runChecked(command, max, cwd = process.cwd()) {
        return max.tools.execute('shell', 'run', { command, cwd });
    }

    _extractFilePaths(text) {
        const raw = text.match(
            /(?:\.\/|\.\.\/|\/|[A-Za-z]:[\\/])(?:[\w\-. /\\]+[\\/])*[\w\-]+\.\w{1,6}/g
        ) || [];
        return [...new Set(raw)].filter(p => !p.startsWith('http'));
    }
}
