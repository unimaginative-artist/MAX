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

function normalizeFactKey(fact) {
    return String(typeof fact === 'string' ? fact : fact?.predicate || '').trim().toLowerCase();
}

function negateKey(key) {
    const k = normalizeFactKey(key);
    return k.startsWith('not:') ? k.slice(4) : `not:${k}`;
}

export class BidirectionalReasoner {
    constructor({ rules = DEFAULT_MAX_RULES, maxForwardIterations = 32, maxBackwardDepth = 12 } = {}) {
        this.rules = Array.isArray(rules) ? [...rules] : [...DEFAULT_MAX_RULES];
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
}
