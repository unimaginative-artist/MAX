// ═══════════════════════════════════════════════════════════════════════════
// AdaptiveReasoningController.js — Compute-optimal adaptive reasoning for MAX
// Dynamically scales reasoning tier (0..3), switches tactics on failure,
// enforces early exit on verified receipts, caps escalations, and calibrates
// starting tiers empirically from SQLite outcome history.
// ═══════════════════════════════════════════════════════════════════════════

import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';
import { verifyExecutionCompletion } from './SemanticExecutionRouter.js';
import { BidirectionalReasoner } from './BidirectionalReasoner.js';

export const REASONING_TIERS = Object.freeze({
    0: { tier: 0, name: 'reflex_deterministic', modelTier: 'none', think: false, maxSteps: 1, maxTokens: 0 },
    1: { tier: 1, name: 'fast_local',           modelTier: 'fast', think: false, maxSteps: 3, maxTokens: 512 },
    2: { tier: 2, name: 'deep_structured',      modelTier: 'smart', think: true, maxSteps: 8, maxTokens: 2048 },
    3: { tier: 3, name: 'adversarial_multi_hypothesis', modelTier: 'code', think: true, maxSteps: 12, maxTokens: 4096 }
});

const DETERMINISTIC_INTENTS = new Set([
    'file_comparison',
    'diagnostics',
    'job_inspection',
    'testing',
    'policy_evaluation',
    'reporting'
]);

const FAILURE_TACTICS = Object.freeze({
    missing_context:     'inspect_context_first',
    tool_format_error:   'enforce_strict_tool_schema',
    test_failure:        'targeted_assertion_repair',
    contradiction:       'disambiguation_search',
    timeout:             'narrow_scope_and_checkpoint',
    verification_failed: 'regenerate_with_receipt_gate',
    unknown:             'decompose_and_verify'
});

export function classifyFailureReason(rawError = '') {
    const msg = String(rawError || '').toLowerCase();
    if (/not found|enoent|missing|no such file|undefined variable|unknown symbol|context/.test(msg)) {
        return 'missing_context';
    }
    if (/tool_blocked|invalid json|malformed|schema|tool format|parse/.test(msg)) {
        return 'tool_format_error';
    }
    if (/test|jest|assert|expect\(|failed \d+/.test(msg)) {
        return 'test_failure';
    }
    if (/contradict|conflict|disagree/.test(msg)) {
        return 'contradiction';
    }
    if (/timeout|timed out|aborted|deadline/.test(msg)) {
        return 'timeout';
    }
    if (/citation|receipt|verification|unverified/.test(msg)) {
        return 'verification_failed';
    }
    return 'unknown';
}

export class AdaptiveReasoningController {
    constructor({
        dbPath = path.join(process.cwd(), '.max', 'adaptive-reasoning.db'),
        promotionMinSamples = 3,
        promotionFailureThreshold = 0.6
    } = {}) {
        this.dbPath = dbPath;
        this.promotionMinSamples = promotionMinSamples;
        this.promotionFailureThreshold = promotionFailureThreshold;
        if (dbPath !== ':memory:') {
            fs.mkdirSync(path.dirname(dbPath), { recursive: true });
        }
        this.db = new Database(dbPath);
        this.db.pragma('journal_mode = WAL');
        this._initSchema();
        this.symbolicReasoner = new BidirectionalReasoner();
    }

    /**
     * Zero-LLM Tier 0 bidirectional symbolic reasoning (forward + backward).
     * Proves goals, detects contradictions, and builds minimal action plans in <5ms.
     */
    reasonWithoutLlm(targetGoal, observedFacts = []) {
        return this.symbolicReasoner.reasonBidirectional(targetGoal, observedFacts);
    }

    _initSchema() {
        this.db.exec(`
            CREATE TABLE IF NOT EXISTS reasoning_outcomes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                intent TEXT NOT NULL,
                complexity REAL NOT NULL,
                initial_tier INTEGER NOT NULL,
                final_tier INTEGER NOT NULL,
                escalations INTEGER NOT NULL DEFAULT 0,
                failure_class TEXT,
                passed INTEGER NOT NULL,
                latency_ms INTEGER NOT NULL DEFAULT 0,
                created_at INTEGER NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_reasoning_intent_tier
                ON reasoning_outcomes(intent, initial_tier, created_at DESC);
        `);
    }

    getHistoricalStats(intent, tier, windowSize = 20) {
        const rows = this.db.prepare(`
            SELECT passed FROM reasoning_outcomes
            WHERE intent = ? AND initial_tier = ?
            ORDER BY id DESC
            LIMIT ?
        `).all(String(intent || 'conversational'), Number(tier), windowSize);

        const total = rows.length;
        if (total === 0) return { total: 0, failures: 0, failureRate: 0 };
        const failures = rows.filter(r => r.passed === 0).length;
        return { total, failures, failureRate: failures / total };
    }

    /**
     * Deterministically score task complexity (0.0 - 1.0) and select the
     * optimal starting reasoning tier, calibrated by SQLite outcome history.
     */
    selectPlan(routePlan = {}) {
        const intent = String(routePlan.intent || 'conversational');
        const risk = String(routePlan.riskLevel || 'low');
        const entities = routePlan.entities || {};
        const fileCount = (entities.files || []).length;
        const targetCount = (entities.targets || []).length;
        const confidence = Number.isFinite(routePlan.confidence) ? routePlan.confidence : 0.7;

        // Deterministic local engines start at Tier 0 (0 LLM tokens!)
        if (DETERMINISTIC_INTENTS.has(intent) && routePlan.governance?.allowed !== false) {
            return {
                ...REASONING_TIERS[0],
                intent,
                complexity: 0.1,
                maxEscalations: 1,
                tactic: 'direct_deterministic_engine',
                calibratedFromHistory: false,
                reason: `Deterministic engine (${routePlan.selectedExecutionEngine || intent}) handles this without LLM tokens.`
            };
        }

        // Compute deterministic complexity score (0.0 - 1.0)
        let complexity = 0.2;
        if (risk === 'medium') complexity += 0.25;
        else if (risk === 'high') complexity += 0.45;
        else if (risk === 'critical') complexity += 0.6;

        if (intent === 'code_modification') complexity += 0.2;
        else if (intent === 'web_research' || intent === 'code_investigation') complexity += 0.15;

        complexity += Math.min(0.2, fileCount * 0.08 + targetCount * 0.05);
        if (confidence < 0.7) complexity += 0.15;
        complexity = Number(Math.min(1, Math.max(0, complexity)).toFixed(2));

        let baseTier = 1;
        if (complexity >= 0.8) baseTier = 3;
        else if (complexity >= 0.45) baseTier = 2;

        // Empirical SQLite calibration: promote if recent runs at baseTier keep failing
        let calibratedFromHistory = false;
        let promotionNote = '';
        if (baseTier < 3) {
            const hist = this.getHistoricalStats(intent, baseTier);
            if (hist.total >= this.promotionMinSamples && hist.failureRate >= this.promotionFailureThreshold) {
                baseTier = Math.min(3, baseTier + 1);
                calibratedFromHistory = true;
                promotionNote = `Promoted from Tier ${baseTier - 1} due to ${Math.round(hist.failureRate * 100)}% historical failure rate (${hist.failures}/${hist.total}).`;
            }
        }

        const spec = REASONING_TIERS[baseTier];
        return {
            ...spec,
            intent,
            complexity,
            maxEscalations: baseTier === 3 ? 1 : 2,
            tactic: baseTier === 1 ? 'fast_single_pass' : (baseTier === 2 ? 'structured_plan_and_verify' : 'multi_hypothesis_critique'),
            calibratedFromHistory,
            reason: promotionNote || `Complexity ${complexity} mapped to Tier ${baseTier} (${spec.name}).`
        };
    }

    /**
     * Decide whether to escalate tier + switch tactic after a failed attempt,
     * or stop honestly when the escalation budget is exhausted.
     */
    nextAdaptation({ currentTier = 1, failureReason = '', escalationsUsed = 0, maxEscalations = 2 } = {}) {
        const failureClass = classifyFailureReason(failureReason);
        if (escalationsUsed >= maxEscalations) {
            return {
                shouldRetry: false,
                failureClass,
                stopReason: 'escalation_budget_exhausted',
                nextTier: currentTier,
                tactic: 'report_blocker_truthfully'
            };
        }

        const nextTier = Math.min(3, Math.max(1, Number(currentTier) + 1));
        const tactic = FAILURE_TACTICS[failureClass] || FAILURE_TACTICS.unknown;

        return {
            shouldRetry: true,
            failureClass,
            nextTier,
            ...REASONING_TIERS[nextTier],
            tactic
        };
    }

    recordOutcome({ intent, complexity = 0.5, initialTier = 1, finalTier = 1, escalations = 0, failureClass = null, passed = false, latencyMs = 0 }) {
        this.db.prepare(`
            INSERT INTO reasoning_outcomes (
                intent, complexity, initial_tier, final_tier, escalations,
                failure_class, passed, latency_ms, created_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
            String(intent || 'conversational'),
            Number(complexity || 0),
            Number(initialTier || 0),
            Number(finalTier || 0),
            Number(escalations || 0),
            failureClass ? String(failureClass) : null,
            passed ? 1 : 0,
            Math.max(0, Math.round(Number(latencyMs || 0))),
            Date.now()
        );
    }

    /**
     * Execute a task adaptively with early-exit on receipt verification,
     * automatic tier escalation + tactic switching on failure, and SQLite
     * calibration recording.
     */
    async executeAdaptive(routePlan, runnerFn, { maxEscalations = null } = {}) {
        const start = Date.now();
        const initialPlan = this.selectPlan(routePlan);
        const cap = maxEscalations !== null ? maxEscalations : initialPlan.maxEscalations;

        let activePlan = initialPlan;
        let escalations = 0;
        let lastFailureClass = null;
        let lastResult = null;
        let lastCompletion = null;
        const attempts = [];

        while (true) {
            const attemptStart = Date.now();
            let result;
            try {
                result = await runnerFn({
                    tier: activePlan.tier,
                    tierName: activePlan.name,
                    think: activePlan.think,
                    modelTier: activePlan.modelTier,
                    maxSteps: activePlan.maxSteps,
                    maxTokens: activePlan.maxTokens,
                    tactic: activePlan.tactic,
                    attempt: attempts.length + 1,
                    previousFailureClass: lastFailureClass
                });
            } catch (err) {
                result = { error: err.message, receipts: [], verified: false };
            }

            const completion = verifyExecutionCompletion(routePlan, result);
            attempts.push({
                attempt: attempts.length + 1,
                tier: activePlan.tier,
                tactic: activePlan.tactic,
                completed: completion.completed,
                elapsedMs: Date.now() - attemptStart,
                error: result?.error || null
            });
            lastResult = result;
            lastCompletion = completion;

            // Compute-optimal early exit as soon as verified receipt passes!
            if (completion.completed) {
                this.recordOutcome({
                    intent: routePlan.intent,
                    complexity: initialPlan.complexity,
                    initialTier: initialPlan.tier,
                    finalTier: activePlan.tier,
                    escalations,
                    failureClass: null,
                    passed: true,
                    latencyMs: Date.now() - start
                });
                return {
                    completed: true,
                    status: 'completed',
                    initialTier: initialPlan.tier,
                    finalTier: activePlan.tier,
                    escalations,
                    attempts,
                    result,
                    completion
                };
            }

            const failureText = result?.error || completion.missingCriteria.join(', ');
            const adapt = this.nextAdaptation({
                currentTier: activePlan.tier,
                failureReason: failureText,
                escalationsUsed: escalations,
                maxEscalations: cap
            });
            lastFailureClass = adapt.failureClass;

            if (!adapt.shouldRetry) {
                this.recordOutcome({
                    intent: routePlan.intent,
                    complexity: initialPlan.complexity,
                    initialTier: initialPlan.tier,
                    finalTier: activePlan.tier,
                    escalations,
                    failureClass: lastFailureClass,
                    passed: false,
                    latencyMs: Date.now() - start
                });
                return {
                    completed: false,
                    status: 'failed',
                    stopReason: adapt.stopReason,
                    initialTier: initialPlan.tier,
                    finalTier: activePlan.tier,
                    escalations,
                    attempts,
                    result: lastResult,
                    completion: lastCompletion
                };
            }

            escalations += 1;
            activePlan = { ...activePlan, ...adapt };
        }
    }

    getSummary() {
        const totals = this.db.prepare(`
            SELECT
                COUNT(*) AS total,
                SUM(passed) AS passed,
                AVG(final_tier) AS avg_tier,
                SUM(escalations) AS total_escalations
            FROM reasoning_outcomes
        `).get();
        return {
            totalRuns: Number(totals?.total || 0),
            passedRuns: Number(totals?.passed || 0),
            avgFinalTier: totals?.avg_tier ? Number(Number(totals.avg_tier).toFixed(2)) : 0,
            totalEscalations: Number(totals?.total_escalations || 0)
        };
    }

    close() {
        try { this.db.close(); } catch {}
    }
}
