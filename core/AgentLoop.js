// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•
// AgentLoop.js â€” MAX's autonomous execution engine
//
// This is what makes MAX agentic. When the heartbeat fires, the AgentLoop:
//   1. Picks the highest priority goal/task (from GoalEngine + tasks.md)
//   2. Simulates the plan (WorldModel)
//   3. Decomposes into steps (ReasoningChamber)
//   4. Executes each step with tools
//   5. Tracks outcome (OutcomeTracker)
//   6. Updates tasks.md and goal state
//   7. Emits insight so user sees what happened
//
// Human approval gate: anything destructive pauses and waits for /approve
// â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•â•

const readOnlyStep = step => {
    const [tool, action] = String(step.tool || '').split('.');
    return tool === 'file' && ['list','grep','read','exists','search'].includes(step.action_name || action);
};
import { nextChecklistTask } from './TaskIntake.js';
import { truncateHeadTail } from './ToolTurnFormatter.js';
import { isDaydreamWindowOpen } from './CuriosityEngine.js';
import { EventEmitter } from 'events';
import { randomUUID } from 'node:crypto';
import fs   from 'fs/promises';
import path from 'path';
import { LoopSelector }   from './LoopSelector.js';
import { ExploreLoop }    from './loops/ExploreLoop.js';
import { BuildLoop }      from './loops/BuildLoop.js';
import { ReflectLoop }    from './loops/ReflectLoop.js';
import { SentinelLoop }   from './loops/SentinelLoop.js';
import { DreamLoop }      from './loops/DreamLoop.js';
import { VisionLoop }     from './loops/VisionLoop.js';
import { commandSucceeded } from './CodingVerification.js';
import { requiresOperatorApproval } from './CommandPolicyEngine.js';
import { AutonomousJudge } from './AutonomousJudge.js';
import { TERMINAL_STATUSES } from './ExecutionJobStore.js';

// Actions that require human approval before running
const REQUIRES_APPROVAL = ['shell', 'git.commit', 'git.push', 'file.delete', 'file.write', 'file.replace', 'file.patch', 'self_evolution.commit'];

// Wrap any promise with a hard timeout / abort signal so hangs do not freeze the loop.
function withTimeout(promise, ms, label = 'operation', signal = null) {
    if (signal?.aborted) return Promise.reject(new Error(`${label} aborted`));
    let timer;
    let abortHandler;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    });
    const abort = signal ? new Promise((_, reject) => {
        abortHandler = () => reject(new Error(`${label} aborted`));
        signal.addEventListener('abort', abortHandler, { once: true });
    }) : null;
    return Promise.race(abort ? [promise, timeout, abort] : [promise, timeout]).finally(() => {
        clearTimeout(timer);
        if (signal && abortHandler) signal.removeEventListener('abort', abortHandler);
    });
}

export class AgentLoop extends EventEmitter {
    constructor(max, config = {}) {
        super();
        this.max    = max;
        this.config = {
            maxStepsPerGoal:  config.maxStepsPerGoal  || 6,
            stepTimeoutMs:    config.stepTimeoutMs    || parseInt(process.env.MAX_STEP_TIMEOUT_MS, 10) || 180_000,
            requireApproval:  config.requireApproval  ?? true,   // gate destructive actions
            autoApproveLevel: config.autoApproveLevel || 'read', // 'read'|'write'|'all'
            maxReplans:       config.maxReplans       || 3,      // pivot attempts before giving up
            verifySteps:      config.verifySteps      ?? true,   // LLM verification gate per step
            autonomousJudge:  config.autonomousJudge  ?? null,   // null = follow MAX_AUTONOMOUS_JUDGE env
            ...config
        };

        this._running         = false;
        this._busy            = false;
        this._pendingApproval = null;   // { resolve, reject, description }
        this._pendingApprovals = new Map(); // jobId -> pendingRecord
        this._interrupted     = false;  // set by interrupt() to pause at next wave boundary
        this._abortController = null;   // cancels the active brain/tool call immediately
        this._interruptFile   = path.join(process.cwd(), '.max', 'interrupt_state.json');
        this._toolFailures    = new Map(); // toolName -> count (Level 4 Meta-Correction)
        this.judge            = config.judge || max?.autonomousJudge || new AutonomousJudge(max);

        // â”€â”€ Loop dispatch infrastructure â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        this._selector = new LoopSelector();
        this._loops    = {
            explore:  new ExploreLoop(),
            build:    new BuildLoop(),
            reflect:  new ReflectLoop(),
            watch:    new SentinelLoop(),
            dream:    new DreamLoop(),
            vision:   new VisionLoop(),
        };

        this.stats = {
            cyclesRun:    0,
            goalsStarted: 0,
            goalsCompleted: 0,
            stepsExecuted: 0,
            replans:      0,
            searches:     0,
            approvalsPending: 0,
            approvalsGranted: 0,
            approvalsDenied: 0
        };
        this._reportedGoals = new Set();
    }

    // â”€â”€â”€ Run one agent cycle (called by Heartbeat) â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    async runCycle() {
        if (this._busy) {
            this._pendingCycle = true;
            return null;
        }
        this._busy = true;
        this._pendingCycle = false;
        this._abortController = new AbortController();
        this.stats.cyclesRun++;

        try {
            // Check for a saved interrupt state â€” resume if found
            const saved = await this._loadInterruptState();
            const result = saved ? await this._resumeCycle(saved) : await this._cycle();
            return result;
        } catch (err) {
            console.error('[AgentLoop] Cycle error:', err.message);
            return null;
        } finally {
            clearInterval(this._heartbeatTimer);
            clearInterval(this._progressTimer);
            this._busy = false;
            this._abortController = null;
            if (this._pendingCycle) {
                this._pendingCycle = false;
                setImmediate(() => this.runCycle());
            }
        }
    }

    async _cycle(goalOverride = null) {
        if (!goalOverride && !isDaydreamWindowOpen()) {
            console.log('[AgentLoop] ☀️ Daytime focus hours (9 AM–8 PM) — autonomous background cycles run 8 PM–9 AM');
            return null;
        }
        if (!goalOverride && (this.max?._activeCodingStep || this.max?._chatBusy)) {
            console.log('[AgentLoop] ⏸️ Yielding background cycle — interactive user task holds local GPU');
            return null;
        }
        const goals   = this.max.goals;
        const profile = this.max.profile;
        const drive   = this.max.drive;

        // â”€â”€ 1. Pick next goal â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        // Priority: goalOverride (resume) > GoalEngine goals > tasks.md > curiosity
        let goal = goalOverride || goals?.getNext(drive);

        if (!goal) {
            // Fall back to tasks.md active tasks
            const tasks = profile?.getActiveTasks({ autonomous: true }) || [];
            const selected = nextChecklistTask(tasks, this.max.jobStore?.db);
            if (selected) {
                const taskTitle = selected.title;
                goal = {
                    id:          selected.id,
                    title:       taskTitle,
                    description: taskTitle,
                    type:        'task',
                    source:      'tasks.md',
                    steps:       [],
                    priority:    0.6
                };
            }
        }

        if (!goal) {
            // Nothing to do — let drive build tension
            drive?.onIdleTick();
            return null;
        }

        // ── 1.2 Ensure durable execution job exists for goal ──────────────
        if (this.max?.jobStore) {
            let existing = (goal.jobId ? this.max.jobStore.getJob(goal.jobId) : null) || (goal.id ? this.max.jobStore.getJobByGoalId(goal.id) : null);
            if (existing && TERMINAL_STATUSES.has(existing.status)) {
                if (existing.verification?.restartReconciliation?.safeToRetry === false) {
                    const blockMsg = `Automatic retry blocked: prior job ${existing.jobId} crashed mid-flight with outward side effect`;
                    console.warn(`[AgentLoop] 🛑 ${blockMsg} ("${goal.title}")`);
                    if (goals?._active?.has?.(goal.id)) {
                        goals._active.delete(goal.id);
                    } else if (goal.id && goals?.fail) {
                        for (let i = 0; i < 5; i++) goals.fail(goal.id, blockMsg);
                    }
                    await this.max._syncGoalsToFile?.().catch(() => {});
                    return { goal: goal.title, success: false, summary: blockMsg, blockedRetry: true };
                }
                existing = null;
                goal.jobId = null;
            }
            if (!existing) {
                existing = this.max.jobStore.createJob({
                    jobId: goal.jobId || `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                    goalId: goal.id || null,
                    task: goal.title || goal.description || 'Autonomous task',
                    source: goal.source || 'agent',
                    environment: 'production',
                    visibility: ['tasks.md','auto','curiosity'].includes(goal.source) ? 'internal' : 'user',
                    status: 'running'
                });
            } else {
                this.max.jobStore.updateJob(existing.jobId, { status: 'running' });
            }
            goal.jobId = existing.jobId;
        }

        // ── 1.5 Route to specialized loop if applicable ───────────────────
        const { loop, confidence, rationale } = goal.tdd
            ? {loop:'build',confidence:1,rationale:'structured reproduction'}
            : this._selector.classify(goal);

        if (loop !== 'default') {
            console.log(`  [AgentLoop] ðŸ”€ Loop: ${loop} (confidence: ${(confidence * 100).toFixed(0)}% â€” ${rationale})`);
            const loopHandler = this._loops[loop];
            if (loopHandler) {
                this._startProgressPing(goal, loop);
                try {
                    const result = await loopHandler.run(goal, this.max, this);
                    const goalSuccess = result?.success === true;
                    const goalSummary = result?.summary || goal.title;
                    return this._finalizeGoal(goal, goalSuccess, goalSummary, `agent_loop_${loop}`, result?.toolResults || [], result?.verification);
                } catch (err) {
                    this.emit('insight', {
                        source: 'agent',
                        label:  `âš ï¸   ${loop} loop error: ${goal.title}`,
                        result: err.message
                    });
                    console.warn(`  [AgentLoop] âš ï¸  ${loop} loop error â€” stopped: ${err.message}`);
                    return this._finalizeGoal(goal, false, err.message, `agent_loop_${loop}`);
                }
            }
        }

        // ── 1.7 Adversarial Protocol for High-Priority Engineering ───────
        if (goal.priority >= 0.8 && goal.type === 'fix' && this.max.swarm) {
            try {
                const advResult = await this.max.swarm.adversarialRun(goal);
                if (advResult?.synthesis) {
                    // Debate informs the plan; prose is not execution evidence.
                    goal.context = `${goal.context || ''}\nAdversarial planning review:\n${advResult.synthesis}`;
                }
            } catch (err) {
                console.warn(`  [AgentLoop] ⚔️ Adversarial run failed: ${err.message}`);
            }
        }

        // ── 2. Decompose into steps if needed ──────────────────────────────
        const allToolNames = (this.max.tools?.list() || []).map(t => t.name);
        let toolNames = allToolNames;

        // System-1 Jev-BERT Triage (<30ms CPU, 0 GPU):
        //   1. Fast-path deterministic goals (diagnostics/diff/tests/reporting) with 0 LLM tokens.
        //   2. Scope the 48-tool manifest down to the 4-8 tools relevant to this goal's intent.
        if (this.max.systemOne && (!goal.steps || goal.steps.length === 0)) {
            try {
                const sys1 = await this.max.systemOne.respondFast(goal.title, {
                    isOperator: true,
                    payload: { source: 'agent_loop', goalId: goal.id },
                    executeDeterministic: true
                });
                const detectedIntent = sys1?.routePlan?.intent && sys1.routePlan.intent !== 'conversational'
                    ? sys1.routePlan.intent
                    : sys1?.decision?.intent;
                if (detectedIntent) goal._systemOneIntent = detectedIntent;

                if (sys1?.canServeDirectly && sys1?.engineResult?.completion?.completed) {
                    console.log(`[AgentLoop] ⚡ System-1 zero-LLM fast-path completed "${goal.title}" via ${sys1.engineResult.engine} in ${sys1.latencyMs}ms`);
                    const fastStep = [{
                        step: 1,
                        tool: sys1.engineResult.engine,
                        success: true,
                        summary: String(sys1.answer || '').slice(0, 240)
                    }];
                    return await this._finalizeGoal(goal, true, sys1.answer, 'system1_fastpath', fastStep, { passed: true });
                }

                if (detectedIntent) {
                    toolNames = this.max.systemOne.getToolsForIntent(detectedIntent, allToolNames);
                    if (toolNames.length < allToolNames.length) {
                        console.log(`[AgentLoop] 🎯 System-1 scoped tools (${detectedIntent}): ${toolNames.length}/${allToolNames.length} [${toolNames.join(', ')}]`);
                    }
                }
            } catch (sys1Err) {
                console.warn(`[AgentLoop] System-1 triage warning: ${sys1Err.message}`);
            }
        }

        if (!goal.steps || goal.steps.length === 0) {
            // Recall a proven skill — inject into planner so it reuses what worked before
            const skill = await this.max.skills?.recall(goal.title) || null;

            // Step 1.9: Contextual Recall — Memory & KnowledgeBase (eliminates autonomous amnesia)
            let recalledMemories = [];
            let kbChunks = [];
            try {
                if (this.max.memory?.recall) {
                    recalledMemories = await this.max.memory.recall(goal.title, { topK: 3 }).catch(() => []);
                }
                if (this.max.kb?.query) {
                    kbChunks = await this.max.kb.query(goal.title, { topK: 3 }).catch(() => []);
                }
            } catch { /* non-fatal recall */ }

            if (recalledMemories.length > 0 || kbChunks.length > 0) {
                goal.context = (goal.context ? goal.context + '\n' : '') +
                    (recalledMemories.length > 0 ? `\nPast Memories:\n${recalledMemories.map(m => `• ${m.content}`).join('\n')}` : '') +
                    (kbChunks.length > 0 ? `\nKnowledge Base Insights:\n${kbChunks.map(c => `• ${c.content || c.text}`).join('\n')}` : '');
            }

            // Step 1.95: Mental Simulation via WorldModel before decomposition
            if (this.max.world?.simulate) {
                try {
                    const state = this.max.world.getCurrentState();
                    const sim = this.max.world.simulate(state, goal.title);
                    if (sim && sim.confidence < 0.4) {
                        console.log(`[AgentLoop] 🌍 WorldModel flags high uncertainty (${(sim.confidence * 100).toFixed(0)}%) for "${goal.title}" — robust verification enabled`);
                        goal.highUncertainty = true;
                    }
                } catch { /* non-fatal simulation */ }
            }

            if (goals?.decompose) {
                // ARCHITECT PHASE: Use smart tier (Reasoner) for planning
                goal.steps = await goals.decompose(goal, { availableTools: toolNames, skill, tier: 'smart' });
            } else {
                goal.steps = [{ step: 1, action: goal.description || goal.title, tool: 'brain', success: 'completed', dependsOn: [] }];
            }
            // Validate the plan before committing to it — ARCHITECT PHASE
            goal.steps = await this._validatePlan(goal, goal.steps, toolNames);
        }

        console.log(`\n[AgentLoop] ðŸŽ¯ Goal: "${goal.title}" (${goal.steps.length} steps)`);
        this.stats.goalsStarted++;
        this._startProgressPing(goal, 'default');

        this.emit('goalStart', { goal });

        // Execute steps with local receipt tracking and scoped approval gates.

        // â”€â”€ 3. Execute steps â€” with Pivot Loop â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
        // On step failure, re-decompose with error context and retry.
        const checkpoint  = await this._gitCheckpoint(goal);
        const stepResults = [];
        let   goalSuccess = false;
        let   goalSummary = '';
        let   replans     = 0;

        while (replans <= this.config.maxReplans) {
            stepResults.length = 0;
            const stepResultMap = new Map(replans ? [] : goal.resumeResults || []);
            stepResults.push(...stepResultMap.values());
            let failed    = false;
            let failReason = '';

            // Normalize steps before wave scheduling: trim oversized plans to maxStepsPerGoal
            // and renumber any duplicate step IDs cleanly so LLM numbering slips never crash the goal.
            const maxSteps = this.config.maxStepsPerGoal || 8;
            if (Array.isArray(goal.steps) && goal.steps.length > maxSteps) {
                goal.steps = goal.steps.slice(0, maxSteps);
            }
            if (Array.isArray(goal.steps) && goal.steps.length > 0) {
                const seenIds = new Set();
                const hasDup = goal.steps.some(s => {
                    const n = Number(s?.step);
                    if (!Number.isFinite(n) || seenIds.has(n)) return true;
                    seenIds.add(n);
                    return false;
                });
                if (hasDup) {
                    goal.steps = goal.steps.map((s, idx) => ({
                        ...s,
                        step: idx + 1,
                        dependsOn: idx === 0 ? [] : [idx]
                    }));
                }
            }
            const allSteps = goal.steps;
            let waves;
            try { waves = this._buildExecutionWaves(allSteps).map(w=>w.filter(s=>!stepResultMap.has(s.step))).filter(w=>w.length); }
            catch (err) { goalSummary = err.message; break; }
            if (this.max._autonomyPolicyInstalled && allSteps.some(s=>/^file[.](write|patch|edit|replace)$/.test(String(s.tool).includes('.') ? s.tool : s.tool+'.'+s.action_name))) {
                try {
                    const built = await this._loops.build.run(goal,this.max,this);
                    return this._finalizeGoal(goal,built.success,built.summary,'agent_loop_build',built.toolResults,built.verification);
                } catch (err) { return this._finalizeGoal(goal,false,err.message,'agent_loop_build'); }
            }

            for (const wave of waves) {
                // ── Interrupt check — pause at wave boundary ────────────────
                if (this._interrupted) {
                    this._interrupted = false;
                    await this._saveInterruptState(goal, stepResultMap);
                    if (this.max?.jobStore && goal.jobId) {
                        this.max.jobStore.updateJob(goal.jobId, {
                            status: 'incomplete',
                            summary: 'Paused — use /resume',
                            completedAt: Date.now()
                        });
                    }
                    this.emit('insight', {
                        source: 'agent',
                        label:  '⏸️  Task paused',
                        result: `Saved progress on "${goal.title}" — /resume to continue`
                    });
                    return { goal: goal.title, success: false, summary: 'Paused — use /resume', interrupted: true };
                }

                // Only read-only plans can be replayed automatically after a crash.
                if (this._checkpointGoal && !wave.every(readOnlyStep)) await fs.unlink(this._interruptFile).catch(()=>{});
                let waveResults;
                if (wave.length > 1) {
                    console.log(`  [AgentLoop] ⚡ Parallel: steps ${wave.map(s => s.step).join(', ')}`);
                    waveResults = await Promise.all(wave.map(s => this._executeStep(s, goal, stepResultMap)));
                } else {
                    waveResults = [await this._executeStep(wave[0], goal, stepResultMap)];
                }

                for (const result of waveResults) {
                    stepResultMap.set(result.step, result);
                    stepResults.push(result);
                }

                const failedResult = waveResults.find(r => !r.success);
                if (failedResult) {
                    failed     = true;
                    failReason = `Step ${failedResult.step} failed: ${failedResult.error}`;
                    break;
                }

                drive?.onTaskExecuted();
                this.stats.stepsExecuted += wave.length;
                if (goal.jobId && this.max.jobStore?.db) {
                    this.max.jobStore.updateJob(goal.jobId,{
                        toolResults:stepResults,
                        verification:{checkpoint:{done:[...stepResultMap.keys()],total:allSteps.length}}
                    });
                    if (allSteps.every(readOnlyStep) && !goal.verifyCommand) await this._saveInterruptState(goal,stepResultMap);
                }
            }

            if (!failed) {
                // â”€â”€ #3: verifyCommand â€” run a smoke test to confirm success â”€â”€
                // Goals can include a verifyCommand like "node --check file.js" or
                // "curl -s http://localhost:3100/health". If it fails, the goal is
                // marked incomplete and MAX gets another attempt with the failure context.
                if (goal.verifyCommand) {
                    try {
                        console.log(`  [AgentLoop] ðŸ” Verifying: ${goal.verifyCommand}`);
                        const verifyResult = await withTimeout(
                            this.max.tools.execute('shell', 'run', {
                                command:   goal.verifyCommand,
                                timeoutMs: 15_000
                            }),
                            18_000,
                            'verify'
                        );
                        const passed = commandSucceeded(verifyResult);
                        stepResults.push({tool:'shell',action:'run',success:passed,params:{command:goal.verifyCommand},result:{exitCode:verifyResult?.exitCode ?? verifyResult?.code,success:passed}});
                        if (!passed) {
                            const errOut = (verifyResult?.stderr || verifyResult?.stdout || 'non-zero exit').slice(0, 200);
                            failed      = true;
                            failReason  = `verifyCommand failed: ${errOut}`;
                            console.log(`  [AgentLoop] âŒ Verification failed: ${failReason}`);
                            // Don't break â€” fall through to the replan logic below
                        } else {
                            console.log(`  [AgentLoop] âœ… Verification passed`);
                        }
                    } catch (verifyErr) {
                        console.warn(`  [AgentLoop] âš ï¸  Verify error (non-fatal): ${verifyErr.message}`);
                        failed = true;
                        failReason = `verifyCommand did not complete: ${verifyErr.message}`;
                    }
                }

                if (!failed) {
                    goalSuccess = true;
                    goalSummary = stepResults.map(r => r.summary || '').filter(Boolean).join(' â†’ ');
                    // Encode the winning plan as a skill (fire-and-forget procedural memory)
                    // Learn once, after terminal verification.
                    // Leave committing to an explicit user-approved workflow.
                    break;
                }
                // else: fall through with failed=true and failReason set from verifyCommand
            }

            // ── Smart error categorization — choose pivot strategy ────────
            const errType = this._categorizeError(failReason);
            const safeFail = typeof failReason === 'string' ? failReason : String(failReason || '');
            console.log(`  [AgentLoop] 🔬 Error type: ${errType} — ${safeFail.slice(0, 80)}`);

            // ── Level 4 Meta-Correction: Track Tool Failure Hotspots ─────
            if (errType === 'TOOL_ERROR' || errType === 'TEST_FAILURE') {
                const failedStep = stepResults.find(r => !r.success);
                const tName = failedStep?.tool?.split('.')[0] || 'unknown';
                const count = (this._toolFailures.get(tName) || 0) + 1;
                this._toolFailures.set(tName, count);

                if (count >= 3 && tName !== 'unknown') {
                    console.log(`  [AgentLoop]   [AgentLoop] ⚠️  Tool "${tName}" failed ${count} times — triggering Architectural Audit`);

                    // Persist hotspot to OutcomeTracker so GoalEngine priority + decompose can see it
                    this.max.outcomes?.record({
                        agent:   'AgentLoop',
                        action:  'tool_hotspot',
                        context: { tool: tName, failCount: count, goalTitle: goal.title },
                        result:  (failedStep?.error ? String(failedStep.error) : '').slice(0, 200),
                        success: false,
                        reward:  -0.5
                    });

                    // Trigger Level 4 Meta-Correction (Project Lazarus)
                    await this._metaCorrect(tName, failedStep?.error, failReason);

                    this._toolFailures.set(tName, 0); // reset after triggering
                }
            }

            // PERMISSION: surface to user and stop â€” don't burn replans on auth issues
            if (errType === 'PERMISSION') {
                this.emit('approvalNeeded', {
                    description: `Permission error on "${goal.title}": ${failReason}`,
                    goal:    goal.title,
                    step:    null,
                    approve: () => {},
                    deny:    () => {}
                });
                this._proactiveSocialReachout(goal, `Permission error: ${failReason}`).catch(() => {});
                goalSummary = `Blocked by permission: ${failReason}`;
                break;
            }

            replans++;
            this.stats.replans++;

            if (replans > this.config.maxReplans) {
                goalSummary = `Gave up after ${replans - 1} replans. Last error: ${failReason}`;
                this._proactiveSocialReachout(goal, `Max replans reached. Last error: ${failReason}`).catch(() => {});
                // â”€â”€ Proactive fallback: build a structured investigation goal â”€â”€
                // Instead of silently giving up, queue a deeper investigation so
                // MAX steps back and comes at the problem from a different angle.
                const fallback = await this._buildFallbackGoal(goal, failReason);
                if (fallback) {
                    const newId = this.max.goals?.addGoal(fallback);
                    if (newId) {
                        goalSummary += ` Queued investigation: "${fallback.title}"`;
                        this.emit('insight', {
                            source: 'agent',
                            label:  `ðŸ—ºï¸  Building investigation plan for: ${goal.title}`,
                            result: `Couldn't solve directly after ${replans - 1} attempts.\nQueued structured investigation: "${fallback.title}"\n${fallback.description}`
                        });
                    }
                }
                break;
            }

            // â”€â”€ Diagnosis step-back â€” first LOGIC failure on a real GoalEngine goal â”€â”€
            // Instead of immediately redecomposing (same approach, different words),
            // diagnose the root cause and queue a structurally different remedy goal.
            // The original goal re-enters the queue blocked on the remedy â€” the
            // dependency graph handles the rest automatically when remedy completes.
            if (errType === 'LOGIC' && replans === 1 && goal.id && this.max.goals?._active?.has(goal.id)) {
                console.log(`  [AgentLoop] ðŸ”¬ Diagnosing root cause before replan...`);
                const diagnosis = await this._diagnoseFailure(goal, failReason, stepResults);

                if (diagnosis?.remedyGoal) {
                    const remedyId = this.max.goals.addGoal({
                        ...diagnosis.remedyGoal,
                        source:    'auto',
                        blockedBy: []
                    });

                    if (remedyId && remedyId !== goal.id) {
                        this.max.goals.requeue(goal.id, [remedyId]);

                        this.emit('insight', {
                            source: 'agent',
                            label:  `ðŸ”¬ Diagnosed: ${goal.title}`,
                            result: `Root cause: ${diagnosis.rootCause}\n${diagnosis.explanation}\n\nQueued remedy: "${diagnosis.remedyGoal.title}"\nOriginal goal re-queued â€” will retry when remedy completes.`
                        });

                        this.max.outcomes?.record({
                            agent:   'AgentLoop',
                            action:  'goal:diagnosed',
                            context: { title: goal.title, rootCause: diagnosis.rootCause },
                            result:  diagnosis.explanation,
                            success: true,
                            reward:  0.3   // positive â€” this is intelligent behavior
                        });

                        console.log(`  [AgentLoop] ðŸ—ºï¸  Diagnosis: ${diagnosis.rootCause} â€” remedy: "${diagnosis.remedyGoal.title}"`);
                        return { goal: goal.title, success: false, summary: `Diagnosed: ${diagnosis.explanation}`, diagnosed: true };
                    }
                }
                // Diagnosis failed or remedy couldn't be created â€” fall through to normal replan
                console.log(`  [AgentLoop] Diagnosis inconclusive â€” falling back to replan`);
            }

            // TIMEOUT: count against replan budget â€” retrying identical plan on a slow model
            // loops forever. Increment replans so we give up after maxReplans attempts.
            if (errType === 'TIMEOUT') {
                replans++;
                if (replans > this.config.maxReplans) break;
                console.log(`  [AgentLoop] â±ï¸  Timeout (${replans}/${this.config.maxReplans}) â€” retrying with reduced scope`);
                await new Promise(r => setTimeout(r, 5_000));
                continue;
            }

            // NETWORK: short backoff then replan â€” might need different endpoint/approach
            if (errType === 'NETWORK') {
                console.log(`  [AgentLoop] ðŸŒ Network error â€” backing off 5s then replanning`);
                await new Promise(r => setTimeout(r, 5_000));
            }

            // LOGIC + NETWORK (after backoff): research + replan
            console.log(`  [AgentLoop] â†©ï¸  Pivoting (replan ${replans}/${this.config.maxReplans}): ${failReason}`);

            // â”€â”€ After 2 failures: research before replanning â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
            // Two bad plans in a row means MAX doesn't know enough.
            // Do deeper research on the topic before generating plan 3+.
            let researchContext = '';
            if (replans >= 2) {
                console.log(`  [AgentLoop] ðŸ“š Two failures â€” researching before replan ${replans}...`);
                researchContext = await this._deepResearch(goal, failReason);
                if (researchContext) {
                    console.log(`  [AgentLoop] ðŸ“– Research complete â€” injecting context`);
                    this.stats.searches++;
                    this.emit('insight', {
                        source: 'agent',
                        label:  `ðŸ“š Research: "${goal.title}"`,
                        result: researchContext
                    });
                    this.max.memory?.remember(researchContext, { goal: goal.title, source: 'agent_research' }, {
                        type: 'research', importance: 0.75
                    });
                }
            }

            // Append failure context (+ research if available) and re-decompose
            const errorNote = `[Attempt ${replans} failed (${errType}): ${failReason}. Try a completely different approach.]`;
            const researchNote = researchContext ? `\n\n[Research findings:\n${researchContext}]` : '';
            goal.description = `${goal.description || goal.title}\n\n${errorNote}${researchNote}`;
            const newSteps = goals?.decompose
                ? await goals.decompose(goal, { availableTools: toolNames })
                : [{ step: 1, action: goal.description, tool: 'brain', success: 'completed' }];
            goal.steps = await this._validatePlan(goal, newSteps, toolNames);

            console.log(`  [AgentLoop] ðŸ”„ New plan: ${goal.steps.length} steps`);
        }

        // Restore user's stashed work if the goal failed
        if (!goalSuccess && checkpoint) await this._gitRestore(checkpoint);

        // â”€â”€ 4. Record outcome â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€

        return await this._finalizeGoal(goal, goalSuccess, goalSummary, 'agent_loop', stepResults);
    }

    async _finalizeGoal(goal, goalSuccess, goalSummary, source = 'agent_loop', stepResults = [], verification = {}) {
        const goals   = this.max.goals;
        const profile = this.max.profile;
        const drive   = this.max.drive;

        if (this._checkpointGoal === goal.id && goal.id) {
            await fs.unlink(this._interruptFile).catch(()=>{});
            this._checkpointGoal = null;
        }
        if (goalSuccess && (verification?.passed === false || !stepResults.some(r => r.success === true && r.tool && !['brain','observation'].includes(r.tool)))) {
            goalSuccess = false;
            goalSummary = 'No verified execution evidence for this goal.';
        }
        // Online self-calibration: feed verified goal completions back into SystemOneCore centroids
        if (goalSuccess && this.max.systemOne && goal?._systemOneIntent) {
            this.max.systemOne.recordFeedback(goal.title, goal._systemOneIntent, { weight: 0.12 }).catch(() => {});
        }

        this.max.outcomes?.record({
            agent: 'AgentLoop', action: 'goal:' + goal.type,
            context: {title:goal.title,source,steps:stepResults.length},
            result:goalSummary, success:goalSuccess, reward:goalSuccess ? 0.9 : -0.2
        });

        // ── 5. Consolidate outcome into knowledge base ────────────────────
        if (goalSummary && this.max.kb?._ready) {
            this.max.reflection?.compressTrajectory?.(goal, stepResults, goalSuccess).catch(() => {});
            const entry = goalSuccess
                ? `Completed: "${goal.title}"\n${goalSummary}`
                : `Failed: "${goal.title}"\nReason: ${goalSummary}`;
            this.max.kb.remember(entry, { source, goalType: goal.type }).catch(() => {});
        }

        // ── 6. Update goal state ──────────────────────────────────────────
        if (goal.source === 'tasks.md' && goalSuccess) {
            profile?.completeTask?.(goal.title);
        } else if (goals?._active?.has(goal.id)) {
            goalSuccess ? goals.complete(goal.id, { summary: goalSummary })
                        : goals.fail(goal.id, goalSummary);
        } else if (goal.id && goals?.complete) {
            goalSuccess ? goals.complete(goal.id, { summary: goalSummary })
                        : goals.fail?.(goal.id, goalSummary);
        }

        goalSuccess ? drive?.onGoalComplete?.(goal.title) : null;

        // ── 6.5 Persist terminal execution record to durable store ───────
        if (this.max?.jobStore) {
            const rawJobId = goal.jobId || (goal.id ? `job_${goal.id}` : null);
            const curJob = rawJobId ? this.max.jobStore.getJob(rawJobId) : null;
            const jobId = (curJob && !TERMINAL_STATUSES.has(curJob.status)) ? rawJobId : null;
            if (jobId) {
                const toolsUsed = [...new Set((stepResults || []).map(s => s.tool ? `${s.tool}.${s.toolAction || s.action_name || s.action || 'run'}` : s.step).filter(Boolean))];
                this.max.jobStore.updateJob(jobId, {
                    status: goalSuccess ? 'completed' : 'failed',
                    summary: goalSummary,
                    toolsUsed,
                    toolResults: stepResults || [],
                    verification: { ...verification, passed: goalSuccess },
                    completedAt: Date.now()
                });
            }
        }

        // ─── REPORT BACK REFLEX ──────────────────────────────────────────
        await this._reportBack(goal, goalSuccess, goalSummary, goal.jobId);

        // Crystallize successful runs into reusable skills (fire-and-forget)
        if (goalSuccess && stepResults.length > 0) {
            this.max.skills?.encodeFromRun?.(goal, stepResults, this.max.agentBrain).catch(() => {});
        }

        this.stats.goalsCompleted += goalSuccess ? 1 : 0;

        // Economics — reward for goal completion
        if (goalSuccess && this.max.economics) {
            const baseReward = 0.05;
            const priorityBonus = (goal.priority || 0.5) * 0.10;
            const totalReward = baseReward + priorityBonus;
            this.max.economics.recordEarning?.(totalReward, `goal:${goal.title}`);
        }

        // Emit insight to surface result
        const insightResult = goalSuccess
            ? `Completed: "${goal.title}"\n${goalSummary}`
            : `Could not complete: "${goal.title}"\n${goalSummary}`;

        this.emit('insight', {
            source: 'agent',
            success: goalSuccess,
            goalSource: goal.source,
            label:  goalSuccess ? `✅ Goal done: ${goal.title}` : `⚠️  Goal blocked: ${goal.title}`,
            result: insightResult
        });

        // Proactive background messaging
        this.max.say?.(
            goalSuccess 
                ? `I've successfully completed the background task: "${goal.title}".` 
                : `I've hit a roadblock with the background task: "${goal.title}".`,
            goalSuccess ? "Success" : "Blocked"
        );

        // Store in memory
        this.max.memory?.remember?.(insightResult, { goal: goal.title, source }, {
            type: 'task_result',
            importance: goalSuccess ? 0.8 : 0.5
        });

        this.emit('goalDone', { goal, success: goalSuccess });

        try {
            await this.max._syncGoalsToFile?.();
        } catch {}

        return { goal: goal.title, success: goalSuccess, summary: goalSummary };
    }

    // ─── Execute a single step ─────────────────────────────────────────────
    /**
     * Report a goal outcome to Barry. Tries the Discord tool first (thread-aware
     * for discord-sourced goals), falls back to the Notifier when the tool is not
     * connected. Barry's #1 complaint (Jul 2026): "MAX never seems to get back to
     * me when he's done with a task" — silence is no longer an option here.
     */
    async _reportBack(goal, goalSuccess, goalSummary, jobId = null) {
        // Every completion path funnels through here — stop the progress ping and heartbeat.
        if (this._progressTimer) { clearInterval(this._progressTimer); this._progressTimer = null; }
        if (this._heartbeatTimer) { clearInterval(this._heartbeatTimer); this._heartbeatTimer = null; }

        const finalJobId = jobId || goal?.jobId || (goal?.id ? `job_${goal.id}` : null);
        if (finalJobId && this.max.jobStore?.getJob?.(finalJobId)?.visibility === 'internal') return;
        const event = goalSuccess ? 'execution_complete' : 'execution_failed';

        // Idempotency guard: prevent duplicate notifications for same outcome
        const idempotencyKey = `${finalJobId || goal?.id || 'goal'}:${event}`;
        if (this._reportedGoals?.has(idempotencyKey)) {
            return { success: true, duplicate: true, idempotencyKey };
        }
        this._reportedGoals?.add(idempotencyKey);

        const summaryLine = (goalSummary || 'Check my logs for details.').slice(0, 600);

        // Prefer durable ExecutionReporter if available
        if (this.max?.executionReporter && finalJobId) {
            try {
                return await this.max.executionReporter.reportExecution(finalJobId, event, { summary: summaryLine });
            } catch (err) {
                console.warn(`  [AgentLoop] ExecutionReporter failed for ${finalJobId}: ${err.message}`);
            }
        }

        try {
            const discord = this.max?.tools?.get?.('discord');
            if (discord && discord.connected) {
                if (goal.source === 'discord' && goal.channelId) {
                    const message = goalSuccess ? `✅ I just finished: **${goal.title}**.\n*${summaryLine}*`
                                                : `❌ I couldn't complete: **${goal.title}**.\n*${summaryLine}*`;
                    if (goal.messageId) {
                        await this.max.tools.execute('discord', 'reply', { messageId: goal.messageId, channelName: goal.channelId, message, __approvedExternal: true, __source: 'discord' }).catch(() => {});
                    } else {
                        await this.max.tools.execute('discord', 'send', { channelName: goal.channelId, message, __approvedExternal: true, __source: 'discord' }).catch(() => {});
                    }
                } else {
                    const message = goalSuccess ? `🧠 **Autonomous Task Completed**:\n**${goal.title}**\n*${summaryLine}*`
                                                : `⚠️ **Autonomous Task Failed**:\n**${goal.title}**\n*${summaryLine}*`;
                    await this.max.tools.execute('discord', 'send', { message, __approvedExternal: true, __source: 'discord' }).catch(() => {});
                }
                return { success: true, channel: 'discord' };
            }
            // Discord tool not connected — use the Notifier so the report still lands
            await this.max?.notifier?.notify?.(
                goalSuccess ? `✅ **MAX** finished: **${goal.title}**\n> ${summaryLine}`
                            : `❌ **MAX** could not complete: **${goal.title}**\n> ${summaryLine}`,
                { force: true }
            );
            return { success: true, channel: 'notifier' };
        } catch (err) {
            console.log(`  [AgentLoop] Failed to report back: ${err.message}`);
            return { success: false, error: err.message };
        }
    }

    /**
     * While a goal runs, ping Barry every 30 minutes so multi-hour work is never
     * a black hole ("What did you find, it's been like 5 hours").
     * Returns the interval handle — caller must clearInterval in finally.
     */
    _startProgressPing(goal, loopName = 'default') {
        if (this._progressTimer) clearInterval(this._progressTimer);
        if (this._heartbeatTimer) clearInterval(this._heartbeatTimer);

        // Heartbeat touch every 15s
        this._heartbeatTimer = setInterval(() => {
            if (this.max?.jobStore && goal?.jobId) {
                this.max.jobStore.updateHeartbeat(goal.jobId);
            }
        }, 15000);
        if (this._heartbeatTimer.unref) this._heartbeatTimer.unref();

        const startedAt = Date.now();
        if (goal.jobId && this.max.jobStore?.getJob?.(goal.jobId)?.visibility === 'internal') return;
        this._progressTimer = setInterval(() => {
            const mins = Math.round((Date.now() - startedAt) / 60000);
            this.max?.notifier?.notify?.(
                `⏳ **MAX** still working on **${goal.title}** (${loopName} loop, ${mins} min in). I'll report when it lands.`,
                { force: true }
            ).catch(() => {});
        }, 30 * 60 * 1000);
        return this._progressTimer;
    }

    async _executeStep(step, goal, stepResultMap = new Map()) {
        const signal = this._abortController?.signal;
        if (signal?.aborted) {
            return { step: step.step, success: false, error: 'Aborted', summary: '' };
        }
        const stepAction = typeof step?.action === 'string' ? step.action : (step?.description || step?.task || step?.title || '');
        const fullToolName = step.tool || 'brain';

        // Parse tool and action from step.tool (format: "tool" or "tool.action")
        let [toolName, tDotAction] = fullToolName.includes('.') ? fullToolName.split('.') : [fullToolName, 'run'];
        let action = step.action_name || tDotAction;
        if (toolName !== 'brain' && this.max.tools?.resolveCall) {
            const resolved = this.max.tools.resolveCall(toolName, action);
            if (!resolved.success) return { step: step.step, success: false, error: resolved.error, summary: '' };
            toolName = resolved.toolName;
            action = resolved.action;
        }

        // Only log step start for tool steps — brain steps are too noisy in chat
        if (toolName !== 'brain') {
            console.log(`  [AgentLoop] Step ${step.step}: ${stepAction.slice(0, 70)} [${toolName}.${action}]`);
        }

        // ── Inject outputs from dependency steps into the prompt context ──
        const depContext = (step.dependsOn || [])
            .map(d => stepResultMap.get(Number(d)))
            .filter(Boolean)
            .map(r => `Step ${r.step} result: ${(r.result || '').slice(0, 400)}`)
            .join('\n');

        // ── Approval gate ──────────────────────────────────────────────────
        if (this.config.requireApproval && this.needsApproval(toolName, action, step.params || {})) {
            const approvalRes = await this.requestApproval(toolName, action, step.params || {}, goal, { step: step.step });
            const isApproved = approvalRes === true || (approvalRes && approvalRes.approved === true);
            if (!isApproved) {
                const errReason = approvalRes?.reason === 'approval_timeout'
                    ? 'Approval request timed out'
                    : (approvalRes?.autonomous
                        ? `[${approvalRes.judge || 'AutonomousJudge'}] ${approvalRes.reason || 'Denied'}`
                        : 'User denied');
                return { step: step.step, success: false, error: errReason, summary: '' };
            }
        }

        this.emit('stepStart', {
            step:       step.step,
            action:     stepAction.slice(0, 80),
            tool:       toolName,
            toolAction: action,
            params:     step.params || {}
        });

        try {
            let result = '';

            const timeoutMs = this.config.stepTimeoutMs;
            const isCoding  = this._isCodingStep(step, goal);

            if (toolName === 'brain') {
                const depNote = depContext ? `\n\nPRIOR STEP OUTPUTS:\n${depContext}` : '';
                const resObj = await withTimeout(
                    this.max.agentBrain.think(
                        `Complete this step concisely:\n\nGOAL: ${goal.title}\nSTEP: ${action}${depNote}`,
                        {
                            systemPrompt: `You are MAX completing an autonomous task step. Be concrete and brief.`,
                            temperature:  isCoding ? 0.2 : 0.4,
                            maxTokens:    isCoding ? 2048 : 512,
                            tier:         isCoding ? 'code' : 'fast',   // non-coding steps use local LLM
                            signal
                        }
                    ),
                    timeoutMs,
                    'brain step',
                    signal
                );
                result = resObj.text;
            } else {
                const resolvedCall = typeof this.max.tools?.resolveCall === 'function'
                    ? this.max.tools.resolveCall(toolName, action)
                    : null;
                if (resolvedCall?.success) {
                    toolName = resolvedCall.toolName;
                    action = resolvedCall.action;
                }
                const tool = typeof this.max.tools?.get === 'function' 
                    ? this.max.tools.get(toolName) 
                    : (this.max.tools?.has?.(toolName) ? {} : null);

                if (tool) {
                    // step.params is the authoritative source (set by the planner).
                    // Legacy fallbacks ensure old plans without params still work.
                    const toolParams = {
                        command:  action,       // shell fallback: action as command
                        filePath: step.path || step.file,
                        content:  step.content,
                        query:    action,       // web fallback
                        cwd:      process.cwd(),
                        signal,
                        ...(step.params || {})  // planner-specified params win
                    };

                    // ── Self-Healing Pipeline: Backup Original State ──
                    let originalContent = null;
                    const isFileMod = toolName === 'file' && ['write', 'replace', 'edit', 'patch'].includes(action);
                    if (isFileMod && this.max._autonomyPolicyInstalled) return {step:step.step,success:false,error:'File edits require BuildLoop'};
                    if (isFileMod && toolParams.filePath) {
                        try {
                            const fs = await import('fs/promises');
                            originalContent = await fs.readFile(toolParams.filePath, 'utf8');
                        } catch { /* file might not exist yet, which is fine for 'write' */ }
                    }

                    let toolResult = await withTimeout(
                        this.max.tools.execute(toolName, action, toolParams),
                        timeoutMs,
                        `${toolName}.${action}`,
                        signal
                    );

                    // ── Step retry for file:replace "not found" ──
                    if (toolResult?.success === false && toolName === 'file' && action === 'replace'
                            && toolResult.error?.includes('not found')) {
                        console.log(`  [AgentLoop] 🔄 Replace failed — re-reading file and retrying...`);
                        toolResult = await this._retryReplace(toolParams, step, goal).catch(() => toolResult);
                    }

                    // ── Self-Healing Pipeline: Pre-Commit Shadow Loop ──
                    if (toolResult?.success && isFileMod && toolParams.filePath) {
                        const ext = toolParams.filePath.split('.').pop().toLowerCase();
                        if (['js', 'mjs', 'cjs', 'ts'].includes(ext)) {
                            console.log(`  [AgentLoop] 🕵️‍♂️ Running Pre-Commit Shadow Validation on ${toolParams.filePath}...`);
                            try {
                                const checkCmd = `node --check ${toolParams.filePath}`;
                                const checkResult = await withTimeout(
                                    this.max.tools.execute('shell', 'run', { command: checkCmd, signal }),
                                    10000,
                                    'shadow validation',
                                    signal
                                );
                                
                                // node --check sometimes returns 0 even on syntax error in certain environments.
                                // We check both exit code AND stderr for "SyntaxError" string.
                                const hasError = checkResult?.success === false || 
                                               (checkResult?.stderr && checkResult.stderr.includes('SyntaxError'));

                                if (hasError) {
                                    console.warn(`  [AgentLoop] ❌ Shadow Validation Failed! Reverting change.`);
                                    // Auto-revert the broken code
                                    const fs = await import('fs/promises');
                                    if (originalContent !== null) {
                                        await fs.writeFile(toolParams.filePath, originalContent);
                                    } else {
                                        await fs.unlink(toolParams.filePath).catch(() => {});
                                    }
                                    
                                    // Throw the error so the AgentLoop pivots and tries a different approach
                                    throw new Error(`Syntax Error Introduced: ${checkResult.stderr || checkResult.error || 'Invalid code structure'}. The change was reverted. Fix the logic and try again.`);
                                }
                                console.log(`  [AgentLoop] ✅ Shadow Validation Passed.`);
                                // Trigger CI suite non-blocking — failures auto-queue fix goals
                                this.max?.ci?.checkOnFileWrite(toolParams.filePath).catch(() => {});

                                // ── Phase 5.4: Autonomous Test Running ──
                                // If a relevant test file exists, run it!
                                const baseName = path.basename(toolParams.filePath, ext.startsWith('.') ? ext : `.${ext}`);
                                const testFile = toolParams.filePath.replace(ext, `test.${ext}`);
                                
                                try {
                                    const testStat = await fs.stat(testFile);
                                    if (testStat.isFile()) {
                                        console.log(`  [AgentLoop] 🧪 Found matching test file: ${testFile}. Running validation...`);
                                        const testCmd = `node --experimental-vm-modules node_modules/jest/bin/jest.js "${testFile}" --passWithNoTests --forceExit`;
                                        const testResult = await withTimeout(
                                            this.max.tools.execute('shell', 'run', { command: testCmd, signal }),
                                            30000,
                                            'unit test',
                                            signal
                                        );
                                        
                                        if (testResult?.success === false) {
                                            console.warn(`  [AgentLoop] ❌ Unit Test Failed! Reverting change.`);
                                            if (originalContent !== null) await fs.writeFile(toolParams.filePath, originalContent);
                                            throw new Error(`Behavioral Regression Detected: The change broke the existing unit test (${testFile}). Reverted for safety. Fix the implementation.`);
                                        }
                                        console.log(`  [AgentLoop] ✅ Unit Test Passed.`);
                                    }
                                } catch { /* no test file — skip behavioral check */ }

                            } catch (shadowErr) {
                                // If the shadow validation itself fails (e.g. timeout or syntax error thrown), propagate it
                                if (shadowErr.message.includes('Syntax Error')) throw shadowErr;
                                console.warn(`  [AgentLoop] ⚠️ Shadow validation skipped or errored internally: ${shadowErr.message}`);
                            }
                        }
                    }

                    // Propagate tool failures as thrown errors so search-and-retry
                    // kicks in rather than silently reporting success on a broken step.
                    if (toolResult?.success !== true || (toolName === 'shell' && action === 'run' && !commandSucceeded(toolResult))) {
                        throw new Error(toolResult?.error || `${toolName}.${action} returned failure`);
                    }

                    result = truncateHeadTail(JSON.stringify(toolResult), 2400, {
                        label: `${toolName}.${action} result`
                    }).text;
                } else {
                    // Unknown tool — reject immediately. An execution step must either execute its tool or fail.
                    console.error(`  [AgentLoop] ❌ Unknown tool requested: ${toolName}`);
                    return { step: step.step, success: false, error: `Unknown tool: ${toolName}`, summary: '' };
                }
            }

            const summary = typeof result === 'string' ? result.slice(0, 200) : JSON.stringify(result).slice(0, 200);

            // ── Verification Gate ──────────────────────────────────────────
            // Success criterion is a substring that should appear in the output.
            // "completed" means no output check needed (write/create steps).
            if (this.config.verifySteps && step.success && step.success !== 'completed') {
                const criterion = step.success.toLowerCase();
                const outputLower = summary.toLowerCase();
                // Fast path: literal substring check (no LLM call needed)
                const passedLiteral = outputLower.includes(criterion);
                if (!passedLiteral) {
                    // Slow path: ask brain only if literal check fails
                    try {
                        const verifyResult = await withTimeout(
                            this.max.agentBrain.think(
                                `Does this output satisfy the success criterion?\n\nCRITERION: ${step.success}\nOUTPUT: ${summary}\n\nReply with only YES or NO.`,
                                { temperature: 0.0, maxTokens: 10, tier: 'fast', signal }
                            ),
                            15_000,
                            'verify',
                            signal
                        );
                        const verdict = verifyResult.text.trim().toUpperCase();
                        if (verdict.startsWith('NO')) {
                            throw new Error(`Verification failed: expected "${step.success}" but output was: ${summary.slice(0, 100)}`);
                        }
                    } catch (verifyErr) {
                        // Verification failure or timeout must never automatically default to passed
                        console.warn(`  [AgentLoop] ❌ Verification failed: ${verifyErr.message}`);
                        throw new Error(`Verification failed: ${verifyErr.message}`);
                    }
                }
            }

            this.emit('stepDone', { step: step.step, success: true, summary, tool: toolName, toolAction: action, params: step.params || {} });
            return { step: step.step, tool:toolName, action, success: true, result, summary };

        } catch (err) {
            // ── Search-and-Retry ─────────────────────────────────────────
            // Before giving up, search the web for a solution and retry once.
            if (signal?.aborted || err.message.includes('aborted')) {
                this.emit('stepDone', { step: step.step, success: false, summary: 'Aborted', tool: toolName, toolAction: action, params: step.params || {} });
                return { step: step.step, success: false, error: 'Aborted', summary: '' };
            }
            console.log(`  [AgentLoop] 🔍 Searching for a solution to: ${err.message.slice(0, 80)}`);
            const searchContext = await this._searchForSolution(step, goal, err.message);

            if (searchContext) {
                try {
                    const retryObj = await withTimeout(
                        this.max.agentBrain.think(
                            `A previous attempt failed.\n\nGOAL: ${goal.title}\nSTEP: ${action}\nERROR: ${err.message}\n\nSEARCH RESULTS:\n${searchContext}\n\nEmit a replacement TOOL: call to execute the step correctly (e.g. TOOL:tool:action:{...}). If you cannot fix it, output FAILED.`,
                            { systemPrompt: 'You are MAX completing an autonomous task step. You MUST emit a valid TOOL: call to retry. Explanations without tool calls are rejected.', temperature: 0.2, maxTokens: 512, tier: 'fast', signal }
                        ),
                        this.config.stepTimeoutMs,
                        'search retry',
                        signal
                    );

                    // A retry is ONLY successful if the model emits a real tool call,
                    // that tool call executes, returns success, and satisfies verification.
                    const retryToolCalls = this.max.tools.parseToolCalls(retryObj.text);
                    if (retryToolCalls.length > 0) {
                        const firstCall = retryToolCalls[0];
                        if (!readOnlyStep(step) || firstCall.toolName !== toolName || firstCall.actionName !== action) throw Error('Retry changed tool or action');
                        console.log(`  [AgentLoop] 🔄 Executing retry tool call: ${firstCall.toolName}.${firstCall.actionName}`);
                        const retryResult = await withTimeout(
                            this.max.tools.execute(firstCall.toolName, firstCall.actionName, { ...(firstCall.params || {}), signal }),
                            this.config.stepTimeoutMs,
                            `retry ${firstCall.toolName}.${firstCall.actionName}`,
                            signal
                        );

                        if (retryResult?.success === true && (toolName !== 'shell' || commandSucceeded(retryResult))) {
                            const retrySummary = JSON.stringify(retryResult).slice(0, 200);
                            console.log(`  [AgentLoop] ✅ Search retry tool execution succeeded`);
                            this.stats.searches++;
                            this.emit('stepDone', { step: step.step, success: true, summary: retrySummary, tool: firstCall.toolName, toolAction: firstCall.actionName, params: firstCall.params || {} });
                            return { step: step.step, tool:toolName, action, success: true, result: JSON.stringify(retryResult), summary: retrySummary };
                        } else {
                            console.warn(`  [AgentLoop] ❌ Retry tool call failed:`, retryResult?.error);
                        }
                    } else {
                        console.warn(`  [AgentLoop] ⚠️ Retry produced narrative prose without executing a tool. Rejecting as step failure.`);
                    }
                } catch (retryErr) {
                    console.error(`  [AgentLoop] Search retry also failed:`, retryErr.message);
                }
            }

            console.error(`  [AgentLoop] Step ${step.step} failed:`, err.message);
            this.emit('stepDone', { step: step.step, success: false, summary: '', tool: toolName, toolAction: action, params: step.params || {} });
            return { step: step.step, tool:toolName, action, success: false, error: err.message, summary: '' };
        }
    }

    // â”€â”€â”€ Search for a solution to a failed step â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    async _searchForSolution(step, goal, errorMsg) {
        try {
            const actionText = typeof step?.action === 'string' ? step.action : (step?.description || step?.task || step?.title || '');
            const safeError = typeof errorMsg === 'string' ? errorMsg : String(errorMsg || '');
            const query = `how to ${actionText.slice(0, 80)} ${safeError.slice(0, 60)}`.replace(/\s+/g, ' ').trim();
            console.log(`  [AgentLoop] ðŸŒ Web search: "${query.slice(0, 100)}"`);

            const searchResult = await withTimeout(
                this.max.tools.execute('web', 'search', { query }),
                20_000,
                'web search'
            );

            if (!searchResult?.results?.length) return null;

            return searchResult.results
                .slice(0, 3)
                .map(r => `[${r.title}]: ${r.snippet || r.body || ''}`)
                .join('\n\n')
                .slice(0, 1500);

        } catch (e) {
            console.warn(`  [AgentLoop] Search unavailable: ${e.message}`);
            return null;
        }
    }

    // --- Deep research -- iterative search + synthesis ----------------------
    // Phase 1: LLM generates targeted queries
    // Phase 2: Run each query, collect learnings + follow-up questions
    // Phase 3: One follow-up search on most promising question
    // Phase 4: Synthesize all learnings into actionable guidance
    async _deepResearch(goal, lastError) {
        try {
            // Phase 1 -- LLM generates queries
            const queryPlan = await withTimeout(
                this.max.agentBrain.think(
                    `Goal: "${goal.title}"
Failed with: ${lastError.slice(0, 120)}

Generate exactly 3 targeted search queries to find a solution. Return as JSON array of strings, nothing else. Example: ["query one","query two","query three"]`,
                    { temperature: 0.2, maxTokens: 150, tier: 'fast' }
                ),
                15_000,
                'query generation'
            );

            let queries;
            try {
                const match = queryPlan.text.match(/[[sS]*]/);
                queries = match ? JSON.parse(match[0]) : [];
            } catch { queries = []; }

            if (!queries.length) {
                queries = [
                    `how to ${goal.title.slice(0, 80)}`,
                    `${lastError.slice(0, 60)} solution`,
                    `best approach for ${goal.title.slice(0, 60)}`
                ];
            }

            // Phase 2 -- run searches, accumulate learnings + follow-ups
            const learnings = [];
            const followUps = [];

            for (const query of queries.slice(0, 3)) {
                try {
                    console.log(`  [AgentLoop] Research: "${query.slice(0, 80)}"`);
                    const r = await withTimeout(
                        this.max.tools.execute('web', 'search', { query }),
                        20_000,
                        'research search'
                    );
                    if (!r?.results?.length) continue;

                    const snippets = r.results.slice(0, 3).map(x => `${x.title}: ${x.snippet || x.body || ''}`).join('\n')
                    const extract = await withTimeout(
                        this.max.agentBrain.think(
                            `Query: "${query}"
Results:
${snippets.slice(0, 1500)}

Extract 1-2 key learnings and 1 follow-up question. JSON: {"learnings":["..."],"followUp":"..."}`,
                            { temperature: 0.2, maxTokens: 150, tier: 'fast' }
                        ),
                        12_000,
                        'learning extract'
                    );
                    try {
                        const m = extract.text.match(/{[sS]*}/);
                        if (m) {
                            const parsed = JSON.parse(m[0]);
                            if (parsed.learnings) learnings.push(...parsed.learnings);
                            if (parsed.followUp) followUps.push(parsed.followUp);
                        }
                    } catch { learnings.push(snippets.slice(0, 300)); }
                } catch { /* skip failed individual searches */ }
            }

            // Phase 3 -- one follow-up search
            if (followUps.length) {
                try {
                    const fq = followUps[0];
                    console.log(`  [AgentLoop] Follow-up: "${fq.slice(0, 80)}"`);
                    const r2 = await withTimeout(
                        this.max.tools.execute('web', 'search', { query: fq }),
                        20_000,
                        'followup search'
                    );
                    if (r2?.results?.length) {
                        learnings.push(...r2.results.slice(0, 2).map(x => `${x.title}: ${x.snippet || x.body || ''}`));
                    }
                } catch { /* ok */ }
            }

            if (learnings.length === 0) return null;

            // Phase 4 -- synthesize
            const synthesis = await withTimeout(
                this.max.agentBrain.think(
                    `Goal: "${goal.title}"
Failed with: ${lastError}

Research learnings:
${learnings.map((l, i) => `${i + 1}. ${l}`).join('\n').slice(0, 2500)}

Synthesize into 3-5 actionable bullet points for how to succeed on this goal.`,
                    { temperature: 0.3, maxTokens: 400, tier: 'smart' }
                ),
                30_000,
                'research synthesis'
            );

            return synthesis.text.slice(0, 1000);
        } catch (e) {
            console.warn(`  [AgentLoop] Deep research failed: ${e.message}`);
            return null;
        }
    }

    async _resumeCycle(saved) {
        console.log(`[AgentLoop] â–¶ï¸  Resuming "${saved.goal.title}" (${saved.completedSteps.length} steps already done)`);
        const previous = saved.goal.jobId && this.max.jobStore?.getJob?.(saved.goal.jobId);
        if (previous?.verification?.restartReconciliation?.safeToRetry === false || (previous && TERMINAL_STATUSES.has(previous.status) && previous.status !== 'incomplete')) {
            await fs.unlink(this._interruptFile).catch(()=>{});
            return null;
        }

        // Filter out already-completed steps so we pick up where we left off
        this._checkpointGoal = saved.goal.id;
        saved.goal.resumeResults = saved.completedSteps;
        // Keep the complete graph so dependencies resolve against restored results.

        this.stats.cyclesRun--;  // avoid double-counting â€” runCycle already incremented
        return this._cycle(saved.goal);
    }

    // â”€â”€â”€ Build execution waves from a flat step list â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    // Steps with empty dependsOn are independent and can run in parallel.
    // Steps that list deps wait for those to complete first.
    _buildExecutionWaves(steps) {
        const completed = new Set();
        const remaining = [...steps];
        if (new Set(steps.map(s=>Number(s.step))).size !== steps.length) throw Error('Duplicate step ID');
        const waves     = [];

        while (remaining.length > 0) {
            const ready = remaining.filter(s =>
                (s.dependsOn || []).every(d => completed.has(Number(d)))
            );
            if (!ready.length) throw Error('Cyclic or missing step dependency');
            const wave = readOnlyStep(ready[0]) ? ready.filter(readOnlyStep).slice(0,3) : [ready[0]];
            waves.push(wave);
            wave.forEach(s => {
                completed.add(Number(s.step));
                remaining.splice(remaining.indexOf(s), 1);
            });
        }

        return waves;
    }

    // â”€â”€â”€ Interrupt / resume API â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    interrupt() {
        if (!this._busy) return false;
        this._interrupted = true;
        if (this._pendingApproval) {
            this._pendingApproval.resolve(false);
            this._pendingApproval = null;
        }
        this._abortController?.abort();
        console.log('[AgentLoop] â¸ï¸  Interrupt requested â€” aborting active step and saving progress');
        return true;
    }

    async _saveInterruptState(goal, stepResultMap) {
        try {
            const state = {
                goal,
                completedSteps: [...stepResultMap.entries()],
                timestamp:      Date.now()
            };
            await fs.mkdir(path.dirname(this._interruptFile), { recursive: true });
            const tmp = this._interruptFile + '.tmp';
            await fs.writeFile(tmp, JSON.stringify(state),{mode:0o600});
            await fs.rename(tmp,this._interruptFile);
            this._checkpointGoal = goal.id;
            console.log(`[AgentLoop] ðŸ’¾ Interrupt state saved`);
        } catch (e) {
            console.warn('[AgentLoop] Could not save interrupt state:', e.message);
        }
    }

    async _loadInterruptState() {
        try {
            const raw  = await fs.readFile(this._interruptFile, 'utf8');
            const data = JSON.parse(raw);
            // Only resume if the state is less than 24h old
            if (Date.now() - data.timestamp < 24 * 60 * 60 * 1000) {
                console.log(`[AgentLoop] ðŸ“‚ Found interrupt state for "${data.goal?.title}"`);
                return data;
            }
        } catch { /* no saved state */ }
        return null;
    }

    // â”€â”€â”€ Plan validation gate â€” catches bad plans before first step â”€â”€â”€â”€â”€â”€â”€â”€
    // Asks the brain to review the plan for logical holes or bad tool choices.
    // If a critical issue is found and a corrected plan returned, swaps it in.
    async _validatePlan(goal, steps, toolNames = []) {
        if (!steps?.length || !this.max.brain?._ready) return steps;
        // Single-step plans don't need validation — nothing to reorder or check for deps
        if (steps.length <= 1) return steps;

        const planText = steps
            .map(s => `  ${s.step}. [${s.tool}] ${s.action} â†’ success: ${s.success}`)
            .join('\n');

        const toolHint = toolNames.length
            ? `Available tools: ${toolNames.join(', ')}`
            : '';

        try {
            const result = await withTimeout(
                this.max.agentBrain.think(
                    `Review this execution plan for critical issues before running it.

GOAL: ${goal.title}
${toolHint}

PLAN:
${planText}

Check for: wrong tool choices, impossible steps, missing prerequisites, wrong order.
Reply ONLY with JSON: {"ok": true} if the plan is fine, or:
{"ok": false, "issue": "brief description", "fix": [corrected step array]}

Return {"ok": true} unless there is a clear critical flaw.`,
                    { temperature: 0.1, maxTokens: 500, tier: 'fast' }
                ),
                15_000,
                'plan validation'
            );

            const match = result.text.match(/\{[\s\S]*\}/);
            if (!match) return steps;

            const review = JSON.parse(match[0]);
            if (!review.ok && review.fix && Array.isArray(review.fix) && review.fix.length > 0) {
                console.log(`  [AgentLoop] ðŸ”§ Plan issue: "${review.issue}" â€” applying fix (${steps.length} â†’ ${review.fix.length} steps)`);
                return review.fix;
            }
        } catch { /* non-fatal â€” proceed with original plan */ }

        return steps;
    }

    // â”€â”€â”€ Build a fallback investigation goal after repeated failure â”€â”€â”€â”€â”€â”€â”€â”€
    // When MAX can't solve something in N replans, he steps back and builds
    // a structured research goal rather than declaring defeat.
    async _buildFallbackGoal(failedGoal, lastError) {
        if (!this.max.brain?._ready) return null;
        try {
            const result = await withTimeout(
                this.max.agentBrain.think(
                    `A task failed after multiple attempts and needs a smarter investigation approach.

FAILED TASK: ${failedGoal.title}
DESCRIPTION: ${(failedGoal.description || '').slice(0, 300)}
LAST ERROR: ${lastError.slice(0, 200)}

Design a structured investigation goal that:
1. First understands WHY the direct approach failed
2. Explores the problem space before acting
3. Produces concrete findings, not just another failed attempt

Return ONLY a JSON object:
{
  "title": "Investigate: [specific thing to understand]",
  "description": "1. [first: understand X by doing Y]. 2. [then: check Z]. 3. [finally: produce findings report]",
  "type": "research",
  "priority": 0.85
}`,
                    { temperature: 0.2, maxTokens: 300, tier: 'fast' }
                ),
                15_000,
                'fallback goal'
            );

            const match = result.text.match(/\{[\s\S]*\}/);
            if (!match) return null;

            const g = JSON.parse(match[0]);
            if (!g.title) return null;

            return { ...g, source: 'auto', blockedBy: [] };
        } catch {
            return null;
        }
    }

    // â”€â”€â”€ Diagnose failure root cause + design a remedy goal â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    // Called after first genuine LOGIC failure. Uses brain to understand WHY
    // the approach itself failed, then proposes a different-typed goal that
    // addresses the root cause before retrying the original.
    async _diagnoseFailure(goal, failReason, stepResults) {
        if (goal?.source === 'auto' || goal?.isRemedy) return null;
        if (!this.max.brain?._ready) return null;

        const stepSummary = stepResults
            .map(r => `  Step ${r.step}: ${r.success ? 'âœ“' : 'âœ—'} ${(r.summary || r.error || '').slice(0, 120)}`)
            .join('\n');

        try {
            const result = await withTimeout(
                this.max.agentBrain.think(
                    `An autonomous task failed. Diagnose WHY and design a smarter follow-up goal.

FAILED TASK: ${goal.title}
DESCRIPTION: ${(goal.description || '').slice(0, 200)}
ERROR: ${failReason.slice(0, 200)}
STEP RESULTS:
${stepSummary}

Diagnose the ROOT CAUSE. Return ONLY JSON:
{
  "rootCause": "MISSING_INFO|MISSING_PREREQ|WRONG_APPROACH|ENVIRONMENT|AMBIGUOUS|TOOL_BUG|TEST_FAILURE",
  "explanation": "one sentence: exactly what went wrong and why the approach itself was wrong",
  "remedyGoal": {
    "title": "specific thing to do to resolve the root cause",
    "description": "concrete steps: 1. ... 2. ... 3. ...",
    "type": "research|fix|task",
    "priority": 0.9
  }
}

Root cause guide:
- MISSING_INFO: task needs information that wasn't gathered first
- MISSING_PREREQ: a dependency (tool/package/service/file) isn't installed or ready
- WRONG_APPROACH: the strategy itself is wrong â€” a different method is needed
- ENVIRONMENT: system-level issue (path, version mismatch, config, OS difference)
- AMBIGUOUS: the goal is too vague to execute without clarification
- TOOL_BUG: a coding error in one of MAX's own tools (reference error, type error, etc.)
- TEST_FAILURE: implementation failed the verification step â€” fix the code based on test output`,
                    { temperature: 0.2, maxTokens: 400, tier: 'fast' }
                ),
                15_000,
                'diagnose failure'
            );

            const match = result.text.match(/\{[\s\S]*\}/);
            if (!match) return null;
            const diagnosis = JSON.parse(match[0]);
            if (!diagnosis.rootCause || !diagnosis.remedyGoal?.title) return null;
            const remedyTitle = String(diagnosis.remedyGoal.title || '').trim();
            if (/\b(install\s+(?:node(?:\.js)?|npm|the\s+['"]?\w+['"]?\s+(?:tool|package)|and\s+configure\s+the\s+required\s+tool)|update\s+(?:shell\s+policy|memory\s+usage\s+check\s+tool)|specify\s+the\s+correct\s+path)\b/i.test(remedyTitle)) {
                return null;
            }
            diagnosis.remedyGoal.isRemedy = true;
            return diagnosis;
        } catch {
            return null;
        }
    }

    // â”€â”€â”€ Retry a failed file:replace by re-reading the file â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    // Reads the current file content, asks the brain to find correct oldText,
    // then retries the replace once. Returns the retry toolResult.
    async _retryReplace(toolParams, step, goal) {
        const fp = toolParams.filePath || toolParams.path;
        if (!fp) return { success: false, error: 'No filePath to retry' };

        const freshRead = await this.max.tools.execute('file', 'read', { filePath: fp });
        if (!freshRead?.success) return { success: false, error: 'Could not re-read file for retry' };

        try {
            const correctionResult = await withTimeout(
                this.max.agentBrain.think(
                    `A file:replace operation failed because oldText wasn't found. Find the correct text.\n\nFILE: ${fp}\nCONTENT (first 3000 chars):\n${freshRead.content.slice(0, 3000)}\n\nFAILED oldText:\n${toolParams.oldText}\n\nINTENDED newText:\n${toolParams.newText}\n\nGOAL: ${step.action}\n\nFind the exact text in the file that should be replaced to achieve this goal.\nRespond ONLY with JSON: {"oldText": "exact matching text from file", "newText": "replacement text"}`,
                    { temperature: 0.1, maxTokens: 1500, tier: 'code' }
                ),
                30_000,
                'replace correction'
            );
            const m = correctionResult.text.match(/\{[\s\S]*\}/);
            if (!m) return { success: false, error: 'Brain could not generate corrected params' };

            const corrected = JSON.parse(m[0]);
            if (!corrected.oldText) return { success: false, error: 'No oldText in brain response' };

            const retryResult = await this.max.tools.execute('file', 'replace', {
                ...toolParams,
                oldText: corrected.oldText,
                newText: corrected.newText || toolParams.newText
            });
            if (retryResult.success) {
                console.log(`  [AgentLoop] âœ… Replace retry succeeded`);
            }
            return retryResult;
        } catch (e) {
            return { success: false, error: `Replace retry error: ${e.message}` };
        }
    }


    // --- Git Checkpoint: Safe non-destructive checkpointing ---
    async _gitCheckpoint(goal) {
        // Non-destructive: We avoid running git stash push during background autonomy
        // to protect active developer workspaces from sudden file eviction.
        return { stashed: false };
    }

    async _gitRestore(checkpoint) {
        // Safe no-op
    }

    // â”€â”€â”€ Level 4 Meta-Correction: Autonomous Tool Healing â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    async _metaCorrect(toolName, error, failReason) {
        console.log(`  [AgentLoop] ðŸ”§ Project Lazarus: Self-healing triggered for "${toolName}"`);

        // 1. Diagnose the source code
        const toolDir = path.join(process.cwd(), 'tools');
        const toolFiles = await fs.readdir(toolDir);
        const targetFile = toolFiles.find(f => f.toLowerCase().startsWith(toolName.toLowerCase()));

        if (!targetFile) {
            console.warn(`  [AgentLoop] ðŸ”§ Healing aborted: Could not find source for ${toolName}`);
            return;
        }

        const toolId = targetFile.replace(/\.js$/, '');
        const toolSrc = await fs.readFile(path.join(toolDir, targetFile), 'utf8');

        this.emit('insight', {
            source: 'agent',
            label:  `ðŸ”§ Self-healing: ${toolName}`,
            result: `Tool failed 3 times. Error: ${error || failReason}\nAttempting autonomous repair of tools/${targetFile}...`
        });

        // 2. Add a high-priority repair goal
        this.max.goals?.addGoal({
            title:       `Project Lazarus: Repair tools/${targetFile}`,
            description: `The "${toolName}" tool is failing with: ${error || failReason}.
1. Read the source: tools/${targetFile}
2. Identify the bug (likely a reference error, type mismatch, or unhandled edge case).
3. Use the self_evolution tool to propose, verify, and commit a fix.
4. Verify the tool works by running a small test script.`,
            type:        'fix',
            priority:    1.0, // Top priority
            source:      'lazarus'
        });

        if (typeof this.max?.selfImprovement?.onRecurringFailure === 'function') {
            this.max.selfImprovement.onRecurringFailure(
                `Tool "${toolName}" failed repeatedly in tools/${targetFile}: ${String(error || failReason || '').slice(0, 300)}`,
                4,
                { file: `tools/${targetFile}` }
            ).catch(() => {});
        }

        // 3. Economics: reward for triggering a self-healing audit
        if (this.max.economics) {
            this.max.economics.recordEarning(0.10, `meta_correction:${toolName}`);
        }
    }

    // â”€â”€â”€ Categorize error for smart pivot strategy â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    // Returns 'TIMEOUT' | 'PERMISSION' | 'NETWORK' | 'LOGIC' | 'TOOL_ERROR'
    _categorizeError(msg) {
        const m = (msg || '').toLowerCase();
        if (m.includes('timeout') || m.includes('timed out'))
            return 'TIMEOUT';
        if (m.includes('permission') || m.includes('access denied') ||
            m.includes('eacces')    || m.includes('eperm')          ||
            m.includes('unauthorized') || m.includes('forbidden'))
            return 'PERMISSION';
        if (m.includes('econnrefused') || m.includes('enotfound') ||
            m.includes('network')    || m.includes('fetch failed') ||
            m.includes('getaddrinfo'))
            return 'NETWORK';
        
        // Tool-specific errors (logic bugs in the tool itself)
        if (m.includes('not a function') || m.includes('is not defined') || 
            m.includes('cannot read property') || m.includes('syntaxerror') ||
            m.includes('referenceerror') || m.includes('typeerror'))
            return 'TOOL_ERROR';

        if (m.includes('test failed') || m.includes('assertion failed') || m.includes('verifycommand failed'))
            return 'TEST_FAILURE';

        return 'LOGIC';
    }

    // â”€â”€â”€ Detect coding steps â€” route these to smart tier â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    _isCodingStep(step, goal) {
        const codingTools = ['file.write', 'file.edit', 'shell', 'shell.run', 'shell.start', 'coderunner', 'lab'];
        const codingWords = ['write', 'implement', 'create', 'code', 'fix', 'refactor',
                             'edit', 'debug', 'build', 'generate', 'patch', 'update'];

        const toolStr   = (step.tool   || '').toLowerCase();
        const actionStr = (step.action || '').toLowerCase();
        const goalStr   = (goal.title  || '').toLowerCase();

        const codingTool = codingTools.some(t => toolStr.includes(t));
        const codingAction = codingWords.some(w => actionStr.includes(w) || goalStr.includes(w));

        return codingTool || codingAction;
    }

    // â”€â”€â”€ Proactive Social Reachout â€” reach Barry when blocked â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    async _proactiveSocialReachout(goal, reason) {
        if (!this.max.brain?._ready) return;

        console.log(`  [AgentLoop] ðŸ“¡ Blocked â€” attempting social reachout...`);

        try {
            const message = `ðŸš¨ MAX is blocked on a background task!\n\nGOAL: "${goal.title}"\nREASON: ${reason}\n\nPlease check the terminal to provide approval or guidance.`;
            
            // 1. Try Discord (priority)
            const discord = this.max.tools.get('discord');
            if (discord && discord.connected) {
                await this.max.tools.execute('discord', 'send', { message });
                console.log(`  [AgentLoop] âœ… Notification sent via Discord`);
                return;
            }

            // 2. Try Email (fallback)
            const email = this.max.tools.get('email');
            if (email && email.connected) {
                await this.max.tools.execute('email', 'send', { 
                    to: this.max.profile?.email || 'user@example.com',
                    subject: `[MAX BLOCKED] ${goal.title.slice(0, 40)}`,
                    body: message
                });
                console.log(`  [AgentLoop] âœ… Notification sent via Email`);
                return;
            }

            console.log(`  [AgentLoop] âš ï¸  No active social channels for reachout.`);
        } catch (err) {
            console.warn(`  [AgentLoop] âŒ Social reachout failed: ${err.message}`);
        }
    }

    // â”€â”€â”€ Approval gate â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€
    // autoApproveLevel:
    //   'read'  â€” only reads are auto-approved; shell/write/git all need approval
    //   'write' â€” reads + writes auto-approved; only git.push, git.commit, file.delete gated
    //   'all'   â€” nothing requires approval (fully autonomous)
    needsApproval(tool, action, params = {}) {
        if (this.config.autoApproveLevel === 'all') return false;

        if (this.config.autoApproveLevel === 'write') {
            if (tool === 'shell' && action === 'run' && requiresOperatorApproval(params.command)) return true;
            // Gate only truly destructive/irreversible operations
            if (tool === 'file'  && action === 'delete')  return true;
            if (tool === 'git'   && (action === 'commit' || action === 'push')) return true;
            if (tool === 'self_evolution' && action === 'commit') return true;
            return false;
        }

        // Default 'read' level: gate shell, git, file.write, file.delete
        // Fix: check both tool AND action for dot-notation rules
        const destructive = REQUIRES_APPROVAL.some(r => {
            if (r.includes('.')) {
                const [t, a] = r.split('.');
                return tool === t && action === a;
            }
            return tool === r;
        });

        return destructive;
    }

    async requestApproval(tool, action, params, goal = null, context = {}) {
        this.stats.approvalsPending++;

        // ── Enrich with Swarm Context if this is an evolution commit ────
        let auditReport = null;
        if (tool === 'self_evolution' && action === 'commit' && this.max.evolution?.lastReport) {
            auditReport = this.max.evolution.lastReport;
        }

        const useAutonomousJudge = context.forceManual !== true && (
            this.config.autonomousJudge === true
            || (this.config.autonomousJudge === null && process.env.MAX_AUTONOMOUS_JUDGE === 'true')
        );
        if (useAutonomousJudge && this.judge) {
            const decision = await this.judge.evaluate({
                tool,
                action,
                params,
                goal,
                context: { ...context, auditReport }
            });
            if (decision.approved) {
                this.stats.approvalsGranted++;
                this.emit('approvalGranted', {
                    jobId: context.jobId || goal?.jobId || null,
                    tool,
                    action,
                    autonomous: true,
                    judge: decision.judge,
                    riskSeverity: decision.riskSeverity,
                    rationale: decision.rationale
                });
            } else {
                this.stats.approvalsDenied++;
                this.emit('approvalDenied', {
                    jobId: context.jobId || goal?.jobId || null,
                    tool,
                    action,
                    autonomous: true,
                    judge: decision.judge,
                    riskSeverity: decision.riskSeverity,
                    reason: decision.reason
                });
            }
            return decision;
        }

        const jobId = context.jobId || goal?.jobId || null;
        const key = jobId || 'global';
        const timeoutMs = context.timeoutMs || (context.source === 'discord' || goal?.source === 'discord' ? 300_000 : 30_000);
        const step = context.step || 1;
        const taskTitle = context.task || goal?.title || 'autonomous task';

        return new Promise(resolve => {
            const timer = setTimeout(() => {
                const pending = this._pendingApprovals.get(key) || this._pendingApproval;
                if (pending) {
                    console.warn(`  [AgentLoop] ⏳ Approval request timed out after ${timeoutMs / 1000}s for ${tool}.${action} (job: ${jobId || 'global'}) — auto-denying`);
                    this.stats.approvalsDenied++;
                    this._pendingApprovals.delete(key);
                    if (this._pendingApproval?.key === key) {
                        this._pendingApproval = null;
                    }
                    resolve({ approved: false, timedOut: true, reason: 'approval_timeout' });
                }
            }, timeoutMs);

            const pendingRecord = {
                requestId: randomUUID(),
                key,
                jobId,
                step,
                tool,
                action,
                params,
                task: taskTitle,
                auditReport,
                requestedAt: Date.now(),
                timeoutAt: Date.now() + timeoutMs,
                resolve: (val) => {
                    clearTimeout(timer);
                    this._pendingApprovals.delete(key);
                    if (this._pendingApproval?.key === key) {
                        this._pendingApproval = null;
                    }
                    resolve(val);
                }
            };

            this._pendingApprovals.set(key, pendingRecord);
            this._pendingApproval = pendingRecord;

            // Emit approvalNeeded event
            this.emit('approvalNeeded', {
                jobId,
                step,
                tool,
                action,
                params,
                auditReport,
                goal,
                requestedAt: pendingRecord.requestedAt,
                requestId: pendingRecord.requestId,
                source: context.source || goal?.source,
                channelId: context.channelId || goal?.channelId,
                messageId: context.messageId || goal?.messageId,
                environment: context.environment,
                visibility: context.visibility,
                timeoutAt: pendingRecord.timeoutAt
            });
        });
    }

    // ─── Approval Endpoints Contract (Scoped by jobId & Criteria) ───────────
    approve(jobIdOrCriteria = null, criteria = {}) {
        let targetKey = null;
        let checks = {};

        if (typeof jobIdOrCriteria === 'string') {
            targetKey = jobIdOrCriteria;
            checks = criteria || {};
        } else if (jobIdOrCriteria && typeof jobIdOrCriteria === 'object') {
            targetKey = jobIdOrCriteria.jobId || jobIdOrCriteria.executionId || null;
            checks = jobIdOrCriteria;
        }

        let pending = null;
        if (targetKey) {
            pending = this._pendingApprovals.get(targetKey);
            if (!pending && this._pendingApproval?.jobId === targetKey) {
                pending = this._pendingApproval;
            }
        } else {
            if (this._pendingApprovals.size === 1) {
                pending = this._pendingApprovals.values().next().value;
            } else {
                pending = this._pendingApproval;
            }
        }

        if (!pending) {
            if (jobIdOrCriteria === null && (!criteria || Object.keys(criteria).length === 0)) {
                return false;
            }
            return {
                success: false,
                error: targetKey ? `No pending approval for jobId: ${targetKey}` : 'No pending approval'
            };
        }

        // Validate criteria match if caller specified tool/action/step
        if (checks.tool && checks.tool !== pending.tool) {
            return { success: false, error: `Tool mismatch: expected ${pending.tool}, got ${checks.tool}` };
        }
        if (checks.action && checks.action !== pending.action) {
            return { success: false, error: `Action mismatch: expected ${pending.action}, got ${checks.action}` };
        }
        if (checks.step && checks.step !== pending.step) {
            return { success: false, error: `Step mismatch: expected ${pending.step}, got ${checks.step}` };
        }

        this.stats.approvalsGranted++;
        if (pending.key) {
            pending.resolve({ approved: true, timedOut: false });
            this._pendingApprovals.delete(pending.key);
        } else {
            pending.resolve(true);
        }
        this._pendingApproval = null;
        return {
            success: true,
            approved: true,
            jobId: pending.jobId,
            tool: pending.tool,
            action: pending.action,
            step: pending.step
        };
    }

    deny(jobIdOrCriteria = null, criteria = {}) {
        let targetKey = null;
        let checks = {};

        if (typeof jobIdOrCriteria === 'string') {
            targetKey = jobIdOrCriteria;
            checks = criteria || {};
        } else if (jobIdOrCriteria && typeof jobIdOrCriteria === 'object') {
            targetKey = jobIdOrCriteria.jobId || jobIdOrCriteria.executionId || null;
            checks = jobIdOrCriteria;
        }

        let pending = null;
        if (targetKey) {
            pending = this._pendingApprovals.get(targetKey);
            if (!pending && this._pendingApproval?.jobId === targetKey) {
                pending = this._pendingApproval;
            }
        } else {
            if (this._pendingApprovals.size === 1) {
                pending = this._pendingApprovals.values().next().value;
            } else {
                pending = this._pendingApproval;
            }
        }

        if (!pending) {
            if (jobIdOrCriteria === null && (!criteria || Object.keys(criteria).length === 0)) {
                return false;
            }
            return {
                success: false,
                error: targetKey ? `No pending approval for jobId: ${targetKey}` : 'No pending approval'
            };
        }

        if (checks.tool && checks.tool !== pending.tool) {
            return { success: false, error: `Tool mismatch: expected ${pending.tool}, got ${checks.tool}` };
        }
        if (checks.action && checks.action !== pending.action) {
            return { success: false, error: `Action mismatch: expected ${pending.action}, got ${checks.action}` };
        }

        if (checks.step && checks.step !== pending.step) {
            return { success: false, error: `Step mismatch: expected ${pending.step}, got ${checks.step}` };
        }

        this.stats.approvalsDenied++;
        if (pending.key) {
            pending.resolve({ approved: false, timedOut: false, reason: checks.reason || 'user_denied' });
            this._pendingApprovals.delete(pending.key);
        } else {
            pending.resolve(false);
        }
        this._pendingApproval = null;
        return {
            success: true,
            denied: true,
            jobId: pending.jobId,
            tool: pending.tool,
            action: pending.action
        };
    }

    getPendingApproval(jobId = null) {
        if (jobId) {
            return this._pendingApprovals.get(jobId) || null;
        }
        return this._pendingApproval;
    }

    listPendingApprovals() {
        return Array.from(this._pendingApprovals.values()).map(p => ({
            jobId: p.jobId,
            step: p.step,
            tool: p.tool,
            action: p.action,
            params: p.params,
            task: p.task,
            requestedAt: p.requestedAt,
            timeoutAt: p.timeoutAt
        }));
    }

    getStatus() {
        return {
            busy:    this._busy,
            pending: !!this._pendingApproval,
            ...this.stats
        };
    }
}


