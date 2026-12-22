// ═══════════════════════════════════════════════════════════════════════════
// BidirectionalReasoner.js — Zero-LLM Deterministic Bidirectional Reasoning
// Combines:
//   1. Forward Chaining (facts -> derived conclusions + contradiction checks)
//   2. Backward Chaining (goal -> AND/OR subgoal decomposition -> action plan)
//   3. Meet-in-the-Middle Pruning (skips subgoals already proven forward)
// Runs in <5ms with 0 LLM tokens, cycle protection, and full proof traces.
// ═══════════════════════════════════════════════════════════════════════════

export const DEFAULT_MAX_RULES = Object.freeze([
    // ── Engineering & Patch Verification ─────────────────────────────────
    {
        id: 'rule_patch_verified',
        conclusion: 'patch_verified',
        premises: ['syntax_checked', 'tests_passed', 'benchmark_passed'],
        action: null,
        description: 'A code patch is verified only when syntax check, unit tests, and LocalBenchmarkSuite all pass.'
    },
    {
        id: 'rule_safe_to_commit',
        conclusion: 'safe_to_commit',
        premises: ['patch_verified', 'diff_within_bounds', 'no_secrets_in_diff'],
        action: { tool: 'git', action: 'commit', label: 'Commit verified patch' },
        description: 'Safe to commit only when patch is verified, diff is within OMEGA bounds, and no secrets are present.'
    },
    {
        id: 'rule_obtain_syntax_checked',
        conclusion: 'syntax_checked',
        premises: ['target_file_exists'],
        action: { tool: 'shell', action: 'node_check', label: 'Run node --check on modified files' }
    },
    {
        id: 'rule_obtain_tests_passed',
        conclusion: 'tests_passed',
        premises: ['syntax_checked'],
        action: { tool: 'shell', action: 'jest', label: 'Run focused Jest unit tests' }
    },
    {
        id: 'rule_obtain_benchmark_passed',
        conclusion: 'benchmark_passed',
        premises: ['tests_passed'],
        action: { tool: 'benchmark', action: 'run_local', label: 'Run LocalBenchmarkSuite (100/100 gate)' }
    },
    {
        id: 'rule_obtain_diff_within_bounds',
        conclusion: 'diff_within_bounds',
        premises: ['target_file_exists'],
        action: { tool: 'git', action: 'diff_stat', label: 'Run git diff --stat to verify <5% line drop' }
    },

    // ── SOMA & Cross-Machine Diagnostics ─────────────────────────────────
    {
        id: 'rule_soma_healthy',
        conclusion: 'soma_healthy',
        premises: ['soma_http_200', 'soma_auth_valid', 'soma_no_critical_goal_failures'],
        action: null,
        description: 'SOMA is healthy when HTTP /health returns 200, inference auth succeeds, and no critical goal loop is failing.'
    },
    {
        id: 'rule_diagnose_soma',
        conclusion: 'soma_http_200',
        premises: ['lan_reachable'],
        action: { tool: 'soma', action: 'doctor', label: 'Run 1-shot soma:doctor diagnostic probe' }
    },
    {
        id: 'rule_recover_soma',
        conclusion: 'soma_recovery_triggered',
        premises: ['not:soma_http_200', 'marionette_available'],
        action: { tool: 'soma', action: 'recover', label: 'Request SOMA restart via Marionette' }
    },

    // ── Evidence-Based Research Completion ───────────────────────────────
    {
        id: 'rule_research_complete',
        conclusion: 'research_complete',
        premises: ['sources_read_gt_zero', 'report_written_to_disk', 'citations_verified'],
        action: { tool: 'discord', action: 'deliver_report', label: 'Send verified Markdown report attachment' }
    },
    {
        id: 'rule_verify_citations',
        conclusion: 'citations_verified',
        premises: ['report_written_to_disk', 'fetch_receipts_present'],
        action: { tool: 'research', action: 'verify_saved_report', label: 'Reopen saved .md file and verify all [S#] and URL citations' }
    },

    // ── Foreman Activation Readiness ─────────────────────────────────────
    {
        id: 'rule_foreman_ready',
        conclusion: 'foreman_ready',
        premises: ['foreman_tests_green', 'event_loop_lag_fixed', 'firewall_window_approved', 'operational_keys_provisioned'],
        action: { tool: 'foreman', action: 'enable_canary', label: 'Enable MAX_FOREMAN_ENABLED=true canary' }
    }
]);

export const DEFAULT_CAUSAL_MODELS = Object.freeze([
    {
        cause: 'ollama_runner_wedged',
        explains: ['inference_timeout', 'ollama_stopping_stuck', 'high_vram_usage', 'vision_timeout'],
        ruledOutBy: ['ollama_ps_empty', 'not:ollama_runner_wedged'],
        probe: { tool: 'shell', action: 'ollama_ps', label: 'Run `ollama ps` to check for stuck Stopping... runner' },
        remedy: 'Restart local Ollama daemon and keep unified Qwen3.5-4B warm instead of loading 5GB+ models.'
    },
    {
        cause: 'event_loop_stall',
        explains: ['health_probe_timeout', 'http_503_recovery_hold', 'explore_loop_lag'],
        ruledOutBy: ['event_loop_lag_lt_100ms', 'not:event_loop_stall'],
        probe: { tool: 'diagnostics', action: 'status', label: 'Inspect EngineHealth event-loop lag telemetry' },
        remedy: 'Profile synchronous memory recall or SQLite reads in ExploreLoop and offload to worker thread.'
    },
    {
        cause: 'soma_auth_mismatch',
        explains: ['soma_http_401', 'soma_reason_failed'],
        ruledOutBy: ['soma_auth_valid', 'not:soma_auth_mismatch'],
        probe: { tool: 'soma', action: 'doctor', label: 'Run soma:doctor to verify X-Soma-Inference-Token' },
        remedy: 'Re-sync SOMA_INFERENCE_TOKEN from Machine A SOMA/.soma/inference-bridge-token into config/api-keys.env.'
    },
    {
        cause: 'soma_offline',
        explains: ['soma_connection_refused', 'health_probe_timeout', 'ws_disconnected'],
        ruledOutBy: ['soma_http_200', 'not:soma_offline'],
        probe: { tool: 'soma', action: 'doctor', label: 'Run soma:doctor to verify Machine A :3001 health' },
        remedy: 'Trigger Marionette recovery or check Machine A SOMA process.'
    },
    {
        cause: 'citation_hallucination',
        explains: ['report_verification_failed', 'unreceipted_url_found'],
        ruledOutBy: ['citations_verified', 'not:citation_hallucination'],
        probe: { tool: 'research', action: 'verify_saved_report', label: 'Re-run verifySavedReport against SQLite fetch receipts' },
        remedy: 'Fall back to deterministic SQLite-grounded report synthesis.'
    }
]);

function normalizeFactKey(fact) {
    return String(typeof fact === 'string' ? fact : fact?.predicate || '').trim().toLowerCase();
}

function negateKey(key) {
    const k = normalizeFactKey(key);
    return k.startsWith('not:') ? k.slice(4) : `not:${k}`;
}

export class BidirectionalReasoner {
    constructor({
        rules = DEFAULT_MAX_RULES,
        causalModels = DEFAULT_CAUSAL_MODELS,
        maxForwardIterations = 32,
        maxBackwardDepth = 12
    } = {}) {
        this.rules = Array.isArray(rules) ? [...rules] : [...DEFAULT_MAX_RULES];
        this.causalModels = Array.isArray(causalModels) ? [...causalModels] : [...DEFAULT_CAUSAL_MODELS];
        this.maxForwardIterations = maxForwardIterations;
        this.maxBackwardDepth = maxBackwardDepth;
    }

    addRule(rule) {
        if (!rule?.conclusion || !Array.isArray(rule?.premises)) {
            throw new Error('Rule must define conclusion and premises[]');
        }
        this.rules.push({
            id: rule.id || `rule_${this.rules.length + 1}`,
            ...rule,
            conclusion: normalizeFactKey(rule.conclusion),
            premises: rule.premises.map(normalizeFactKey)
        });
    }

    /**
     * Forward Chaining: expand initial facts to a deterministic fixed point,
     * recording exact rule derivations and detecting logical contradictions.
     */
    forwardChain(initialFacts = []) {
        const factMap = new Map();
        const proofTrace = [];

        for (const item of initialFacts) {
            const key = normalizeFactKey(item);
            if (!key) continue;
            factMap.set(key, {
                predicate: key,
                source: typeof item === 'object' && item?.source ? item.source : 'observed',
                derivedBy: null
            });
        }

        for (let iter = 0; iter < this.maxForwardIterations; iter++) {
            let addedAny = false;
            for (const rule of this.rules) {
                const conclusion = normalizeFactKey(rule.conclusion);
                if (factMap.has(conclusion)) continue;
                // Only auto-derive in forward pass when a rule is pure inference (no unexecuted external action)
                if (rule.action && rule.autoDerive !== true) continue;

                const premises = (rule.premises || []).map(normalizeFactKey);
                if (premises.length > 0 && premises.every(p => factMap.has(p))) {
                    factMap.set(conclusion, {
                        predicate: conclusion,
                        source: 'inferred',
                        derivedBy: rule.id,
                        premises
                    });
                    proofTrace.push({
                        direction: 'forward',
                        ruleId: rule.id,
                        premises,
                        conclusion
                    });
                    addedAny = true;
                }
            }
            if (!addedAny) break;
        }

        // Detect logical contradictions: both `p` and `not:p` present
        const contradictions = [];
        const seen = new Set();
        for (const key of factMap.keys()) {
            const opp = negateKey(key);
            if (factMap.has(opp)) {
                const pair = [key, opp].sort().join(' vs ');
                if (!seen.has(pair)) {
                    seen.add(pair);
                    contradictions.push({
                        factA: key,
                        factB: opp,
                        summary: `Logical contradiction detected: both "${key}" and "${opp}" hold simultaneously.`
                    });
                }
            }
        }

        return {
            facts: factMap,
            derivedFacts: [...factMap.values()].filter(f => f.source === 'inferred').map(f => f.predicate),
            contradictions,
            proofTrace
        };
    }

    /**
     * Backward Chaining: decompose a target goal into minimal unsatisfied leaf
     * prerequisites and an ordered executable action plan, pruning any subgoal
     * already satisfied in `knownFacts` (meet-in-the-middle).
     */
    backwardChain(targetGoal, knownFactsMap = new Map()) {
        const goalKey = normalizeFactKey(targetGoal);
        const visiting = new Set();
        const plannedActions = [];
        const seenActionKeys = new Set();
        const missingFacts = new Set();
        const backwardTrace = [];

        const solve = (goal, depth) => {
            // Meet-in-the-middle hit: already proven by observed or forward-derived facts!
            if (knownFactsMap.has(goal)) {
                return {
                    goal,
                    status: 'satisfied',
                    source: knownFactsMap.get(goal).source,
                    children: []
                };
            }

            if (depth >= this.maxBackwardDepth || visiting.has(goal)) {
                missingFacts.add(goal);
                return { goal, status: visiting.has(goal) ? 'cycle_blocked' : 'depth_blocked', children: [] };
            }

            const matchingRules = this.rules.filter(r => normalizeFactKey(r.conclusion) === goal);
            if (matchingRules.length === 0) {
                missingFacts.add(goal);
                return { goal, status: 'missing_leaf', children: [] };
            }

            visiting.add(goal);
            let bestBranch = null;

            for (const rule of matchingRules) {
                const premises = (rule.premises || []).map(normalizeFactKey);
                const children = premises.map(p => solve(p, depth + 1));
                const allSatisfiedOrActionable = children.every(c => c.status === 'satisfied' || c.status === 'actionable');

                const branch = {
                    goal,
                    ruleId: rule.id,
                    action: rule.action || null,
                    status: allSatisfiedOrActionable && rule.action ? 'actionable' : (children.every(c => c.status === 'satisfied') ? 'satisfied' : 'needs_prerequisites'),
                    children
                };

                if (!bestBranch || (branch.status === 'satisfied') || (branch.status === 'actionable' && bestBranch.status !== 'satisfied')) {
                    bestBranch = branch;
                }
                if (branch.status === 'satisfied') break;
            }

            visiting.delete(goal);

            if (bestBranch) {
                backwardTrace.push({
                    direction: 'backward',
                    goal,
                    ruleId: bestBranch.ruleId,
                    status: bestBranch.status,
                    action: bestBranch.action?.label || null
                });
                if (bestBranch.action) {
                    const aKey = `${bestBranch.action.tool}:${bestBranch.action.action}:${goal}`;
                    if (!seenActionKeys.has(aKey)) {
                        seenActionKeys.add(aKey);
                        plannedActions.push({
                            produces: goal,
                            ruleId: bestBranch.ruleId,
                            ...bestBranch.action
                        });
                    }
                }
            }

            return bestBranch;
        };

        const proofTree = solve(goalKey, 0);
        return {
            goal: goalKey,
            proven: proofTree?.status === 'satisfied',
            actionable: proofTree?.status === 'actionable',
            proofTree,
            missingFacts: [...missingFacts],
            actionPlan: plannedActions,
            backwardTrace
        };
    }

    /**
     * Full Bidirectional Meet-in-the-Middle Reasoning (0 LLM tokens).
     * 1. Forward pass derives everything logically entailed by observed facts.
     * 2. Backward pass decomposes targetGoal and prunes already-proven subgoals.
     */
    reasonBidirectional(targetGoal, initialFacts = []) {
        const t0 = Date.now();
        const forward = this.forwardChain(initialFacts);
        const backward = this.backwardChain(targetGoal, forward.facts);
        const proven = backward.proven && forward.contradictions.length === 0;

        return {
            goal: backward.goal,
            proven,
            actionable: backward.actionable && forward.contradictions.length === 0,
            usedLlm: false,
            durationMs: Date.now() - t0,
            knownFactsCount: forward.facts.size,
            derivedFacts: forward.derivedFacts,
            contradictions: forward.contradictions,
            missingFacts: backward.missingFacts,
            actionPlan: backward.actionPlan,
            proofTree: backward.proofTree,
            proofTrace: [...forward.proofTrace, ...backward.backwardTrace]
        };
    }

    /**
     * Abductive Reasoning (Root-Cause Diagnosis, 0 LLM tokens):
     * Ranks candidate root causes by how many observed symptoms they explain,
     * eliminates causes ruled out by known facts, and recommends the best probe.
     */
    abduce(observedSymptoms = [], knownFacts = []) {
        const t0 = Date.now();
        const symptoms = [...new Set(observedSymptoms.map(normalizeFactKey).filter(Boolean))];
        const factSet = new Set(knownFacts.map(normalizeFactKey).filter(Boolean));
        const hypotheses = [];
        const ruledOut = [];

        for (const model of this.causalModels) {
            const cause = normalizeFactKey(model.cause);
            const disconfirmers = (model.ruledOutBy || []).map(normalizeFactKey);
            const blockedBy = disconfirmers.find(d => factSet.has(d));
            const explains = (model.explains || []).map(normalizeFactKey);
            const matched = symptoms.filter(s => explains.includes(s));

            if (matched.length === 0) continue;
            if (blockedBy) {
                ruledOut.push({ cause, ruledOutBy: blockedBy, matchedSymptoms: matched });
                continue;
            }

            const coverage = symptoms.length > 0 ? matched.length / symptoms.length : 0;
            const specificity = explains.length > 0 ? matched.length / explains.length : 0;
            const score = Number((coverage * 0.7 + specificity * 0.3).toFixed(3));

            hypotheses.push({
                cause,
                score,
                explainedSymptoms: matched,
                unexplainedSymptoms: symptoms.filter(s => !matched.includes(s)),
                probe: model.probe || null,
                remedy: model.remedy || null
            });
        }

        hypotheses.sort((a, b) => b.score - a.score || b.explainedSymptoms.length - a.explainedSymptoms.length);

        return {
            usedLlm: false,
            durationMs: Date.now() - t0,
            symptoms,
            topCause: hypotheses[0] || null,
            hypotheses,
            ruledOut,
            nextProbe: hypotheses[0]?.probe || null
        };
    }

    /**
     * Counterfactual ("What If?") Simulation (0 LLM tokens):
     * Clones the belief state, applies hypothetical additions/removals, and
     * computes exact impact on the target goal and required recovery plan.
     */
    simulateCounterfactual(targetGoal, baseFacts = [], { add = [], remove = [] } = {}) {
        const t0 = Date.now();
        const baseline = this.reasonBidirectional(targetGoal, baseFacts);

        const removeSet = new Set(remove.map(normalizeFactKey));
        const nextFacts = [
            ...baseFacts.map(normalizeFactKey).filter(f => f && !removeSet.has(f)),
            ...add.map(normalizeFactKey).filter(Boolean)
        ];
        const counterfactual = this.reasonBidirectional(targetGoal, [...new Set(nextFacts)]);

        let impact = 'unchanged';
        if (baseline.proven && !counterfactual.proven) impact = 'breaks_goal';
        else if (!baseline.proven && counterfactual.proven) impact = 'enables_goal';

        const baseMissing = new Set(baseline.missingFacts);
        const cfMissing = new Set(counterfactual.missingFacts);
        const newlyMissingFacts = [...cfMissing].filter(f => !baseMissing.has(f));
        const newlyResolvedFacts = [...baseMissing].filter(f => !cfMissing.has(f));

        return {
            usedLlm: false,
            durationMs: Date.now() - t0,
            goal: baseline.goal,
            impact,
            baselineProven: baseline.proven,
            counterfactualProven: counterfactual.proven,
            newlyMissingFacts,
            newlyResolvedFacts,
            counterfactualContradictions: counterfactual.contradictions,
            counterfactualActionPlan: counterfactual.actionPlan
        };
    }

    /**
     * Unified 4-Way ("Omnidirectional") Deterministic Reasoning (0 LLM tokens):
     * Forward + Backward + Abductive + Counterfactual over one belief graph.
     */
    reasonOmnidirectional({ goal = null, facts = [], symptoms = [], counterfactual = null } = {}) {
        const t0 = Date.now();
        const bidirectional = goal ? this.reasonBidirectional(goal, facts) : null;
        const diagnosis = symptoms.length > 0 ? this.abduce(symptoms, facts) : null;
        const whatIf = (goal && counterfactual)
            ? this.simulateCounterfactual(goal, facts, counterfactual)
            : null;

        return {
            usedLlm: false,
            durationMs: Date.now() - t0,
            bidirectional,
            diagnosis,
            whatIf
        };
    }
}
