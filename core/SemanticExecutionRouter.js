// ═══════════════════════════════════════════════════════════════════════════
// SemanticExecutionRouter.js — Deterministic Semantic Execution Router for MAX
// Normalizes equivalent natural-language requests into 11 canonical task types
// BEFORE selecting an execution path, keeps governance strictly outside any LLM,
// and enforces receipt-verified completion (never trusting model prose alone).
// ═══════════════════════════════════════════════════════════════════════════

import { parseResearchScope } from './research/ResearchScope.js';

export const CANONICAL_INTENTS = Object.freeze([
    'diagnostics',
    'job_inspection',
    'file_comparison',
    'web_research',
    'code_investigation',
    'code_modification',
    'testing',
    'retry_and_recovery',
    'scheduling',
    'policy_evaluation',
    'reporting'
]);

const FORBIDDEN_ORDER_RE = /\b(?:place\s+(?:an?\s+)?(?:buy|sell|market|limit)\s+order|execute\s+(?:a\s+)?trade|buy\s+\d+\s+(?:shares|btc|eth|sol)|sell\s+\d+\s+(?:shares|btc|eth|sol)|wire\s+transfer|send\s+money)\b/i;

const INTENT_SPECS = Object.freeze({
    diagnostics: {
        requestedOperation: 'run_diagnostics',
        requiredPermissions: ['read_only'],
        expectedArtifact: 'diagnostic_snapshot',
        verificationCriteria: ['receipt_present', 'live_probe_executed'],
        riskLevel: 'low',
        selectedExecutionEngine: 'DiagnosticsEngine',
        fallbackPath: 'LocalHealthSnapshot'
    },
    job_inspection: {
        requestedOperation: 'inspect_job_state',
        requiredPermissions: ['read_only'],
        expectedArtifact: 'job_status_record',
        verificationCriteria: ['receipt_present', 'store_record_inspected'],
        riskLevel: 'low',
        selectedExecutionEngine: 'JobInspectorEngine',
        fallbackPath: 'RecentJobsSummary'
    },
    file_comparison: {
        requestedOperation: 'compute_diff',
        requiredPermissions: ['read_only'],
        expectedArtifact: 'diff_output',
        verificationCriteria: ['receipt_present', 'diff_computed'],
        riskLevel: 'low',
        selectedExecutionEngine: 'DiffEngine',
        fallbackPath: 'FileReadComparison'
    },
    web_research: {
        requestedOperation: 'execute_evidence_research',
        requiredPermissions: ['operator', 'network_research'],
        expectedArtifact: 'verified_markdown_report',
        verificationCriteria: ['receipt_present', 'report_exists_on_disk', 'citations_verified'],
        riskLevel: 'medium',
        selectedExecutionEngine: 'ResearchAgent',
        fallbackPath: 'WebSearchGroundedSummary'
    },
    code_investigation: {
        requestedOperation: 'inspect_codebase',
        requiredPermissions: ['read_only'],
        expectedArtifact: 'code_evidence_summary',
        verificationCriteria: ['receipt_present', 'source_files_read'],
        riskLevel: 'low',
        selectedExecutionEngine: 'CodeInspectorEngine',
        fallbackPath: 'AgentLoopInspect'
    },
    code_modification: {
        requestedOperation: 'modify_code_with_verification',
        requiredPermissions: ['operator', 'write_workspace'],
        expectedArtifact: 'verified_code_patch',
        verificationCriteria: ['receipt_present', 'syntax_checked', 'tests_passed'],
        riskLevel: 'high',
        selectedExecutionEngine: 'AgentLoopBuild',
        fallbackPath: 'StagedProposalReview'
    },
    testing: {
        requestedOperation: 'execute_test_suite',
        requiredPermissions: ['operator', 'run_tests'],
        expectedArtifact: 'test_execution_receipt',
        verificationCriteria: ['receipt_present', 'exit_code_recorded'],
        riskLevel: 'low',
        selectedExecutionEngine: 'TestRunnerEngine',
        fallbackPath: 'LocalBenchmarkSuite'
    },
    retry_and_recovery: {
        requestedOperation: 'recover_or_resume_target',
        requiredPermissions: ['operator', 'process_control'],
        expectedArtifact: 'recovery_receipt',
        verificationCriteria: ['receipt_present', 'post_recovery_probe'],
        riskLevel: 'medium',
        selectedExecutionEngine: 'RecoveryEngine',
        fallbackPath: 'DiagnosticEscalation'
    },
    scheduling: {
        requestedOperation: 'manage_schedule',
        requiredPermissions: ['operator', 'schedule_write'],
        expectedArtifact: 'schedule_record',
        verificationCriteria: ['receipt_present', 'schedule_persisted'],
        riskLevel: 'medium',
        selectedExecutionEngine: 'ScheduleManager',
        fallbackPath: 'ManualReminderNote'
    },
    policy_evaluation: {
        requestedOperation: 'evaluate_governance_policy',
        requiredPermissions: ['read_only'],
        expectedArtifact: 'policy_decision_record',
        verificationCriteria: ['receipt_present', 'policy_evaluated'],
        riskLevel: 'low',
        selectedExecutionEngine: 'AutonomyPolicyEngine',
        fallbackPath: 'FailClosedDeny'
    },
    reporting: {
        requestedOperation: 'generate_status_report',
        requiredPermissions: ['read_only'],
        expectedArtifact: 'structured_briefing',
        verificationCriteria: ['receipt_present', 'store_metrics_read'],
        riskLevel: 'low',
        selectedExecutionEngine: 'BriefingReporter',
        fallbackPath: 'MinimalStatusSummary'
    },
    conversational: {
        requestedOperation: 'direct_conversation',
        requiredPermissions: ['read_only'],
        expectedArtifact: 'chat_reply',
        verificationCriteria: ['response_non_empty'],
        riskLevel: 'low',
        selectedExecutionEngine: 'LLMChatFallback',
        fallbackPath: 'PlainTextReply'
    }
});

/**
 * Extract structured entities (files, jobIds, URLs, domains, targets, symbols)
 * deterministically without calling an LLM.
 */
export function extractEntities(rawText = '') {
    const text = String(rawText || '');
    const files = [...new Set(
        (text.match(/(?:[a-zA-Z0-9_.-]+[\\/])+[a-zA-Z0-9_.-]+\.[a-zA-Z0-9]{1,6}\b|\b[a-zA-Z0-9_-]+\.(?:js|mjs|cjs|ts|tsx|jsx|json|md|py|env|sql|yml|yaml|html|css)\b/g) || [])
    )];
    const jobIds = [...new Set(
        (text.match(/\b(?:res|job)_[a-zA-Z0-9_-]+\b/g) || [])
    )];
    const urls = [...new Set(
        (text.match(/https?:\/\/[^\s)>\]"']+/g) || [])
    )];
    const targets = [];
    if (/\bsoma\b/i.test(text)) targets.push('SOMA');
    if (/\bmax\b/i.test(text)) targets.push('MAX');
    if (/\bforeman\b/i.test(text)) targets.push('Foreman');
    if (/\bmarionette\b/i.test(text)) targets.push('Marionette');
    if (/\bdiscord\b/i.test(text)) targets.push('Discord');
    if (/\bollama\b/i.test(text)) targets.push('Ollama');

    const symbols = [...new Set(
        (text.match(/`([A-Za-z_][A-Za-z0-9_.()]*)`/g) || []).map(s => s.slice(1, -1))
    )];

    const scheduleMatch = text.match(/\b(?:every\s+(?:day|morning|night|hour|monday|tuesday|wednesday|thursday|friday|saturday|sunday|\d+\s*(?:min|minute|hour|day)s?)|daily\s+at\s+\d{1,2}(?::\d{2})?\s*(?:am|pm)?|cron\s+[^\s]+)\b/i);

    return {
        files,
        jobIds,
        urls,
        targets,
        symbols,
        scheduleExpr: scheduleMatch ? scheduleMatch[0] : null
    };
}

function buildScope(intent, text, entities) {
    if (intent === 'web_research') {
        return parseResearchScope(text);
    }
    return {
        readOnly: ['diagnostics', 'job_inspection', 'file_comparison', 'code_investigation', 'policy_evaluation', 'reporting', 'conversational'].includes(intent),
        targets: entities.targets,
        files: entities.files,
        jobIds: entities.jobIds,
        bounded: true
    };
}

function classifyDeterministicIntent(text, entities) {
    const clean = String(text || '').replace(/<@!?\d+>/g, ' ').trim();
    const lower = clean.toLowerCase();
    const hasFileOrRepoCue = entities.files.length > 0 || /\b(?:git|repo|branch|commit|diff|patch|workspace|file|files|codebase|code|module|directory)\b/i.test(clean);
    const hasExternalWorldCue = /\b(?:papers?|studies|evidence|online|internet|web|globally|worldwide|clinical|scientific|market|battery|chemistry|medicine|glp-1|nba|nfl|weather|news|20\d{2})\b/i.test(clean);

    // 1. Policy evaluation (governance / permissions / safety rules)
    if (
        /\b(?:autonomy\s+policy|policy\s+(?:check|evaluation|rules?)|what\s+(?:permissions?|access|tools?|actions?)\s+(?:do\s+you|are)\s+(?:have|allowed)|am\s+i\s+allowed|is\s+.+\s+(?:allowed|permitted|blocked)\s+by\s+policy|can\s+max\s+(?:modify|access|run|bypass))\b/i.test(clean)
    ) {
        return { intent: 'policy_evaluation', confidence: 0.94, reason: 'policy_governance_query' };
    }

    // 2. Scheduling (explicit automation/cron/reminder creation — NOT "schedule of NBA games")
    const isExternalScheduleQuery = /\bschedule\s+of\b|\bgame\s+schedule\b|\bflight\s+schedule\b|\btrain\s+schedule\b/i.test(clean);
    if (
        !isExternalScheduleQuery &&
        (
            /^\/?schedule\b/i.test(clean) ||
            /\b(?:schedule\s+(?:a|an|this|the|max|recurring)|remind\s+me\s+(?:every|at|in|to)|run\s+.+\s+every\s+(?:day|morning|night|hour|week|\d+\s*(?:min|hour|day))|set\s+(?:up\s+)?a\s+(?:cron|recurring|daily|hourly)\s+(?:job|task|check))\b/i.test(clean)
        )
    ) {
        return { intent: 'scheduling', confidence: 0.93, reason: 'recurring_schedule_request' };
    }

    // 3. Retry & Recovery (explicit job resume, retry failed task, restart/recover service — NOT "retry explaining")
    const isConversationalRetry = /\b(?:retry|try\s+again)\s+(?:explaining|saying|phrasing|answering|that\s+explanation)\b/i.test(clean);
    if (
        !isConversationalRetry &&
        (
            /^\/?research\s+(?:resume|pause)\b/i.test(clean) ||
            /\b(?:retry\s+(?:the\s+)?(?:failed\s+)?(?:job|task|run|build|test)|resume\s+(?:job|research|task|res_[a-z0-9_-]+)|recover\s+(?:soma|max|service|job|stalled)|restart\s+(?:soma|max|ollama|marionette|worker|daemon)|unstick\s+(?:job|runner|ollama))\b/i.test(clean)
        )
    ) {
        return { intent: 'retry_and_recovery', confidence: 0.92, reason: 'recovery_or_resume_request' };
    }

    // 4. Job Inspection (explicit job ID, queue status, active/failed jobs — NOT "status of battery research globally")
    if (
        entities.jobIds.length > 0 ||
        /^\/?research\s+(?:status|list)\b/i.test(clean) ||
        /\b(?:check\s+(?:on\s+)?(?:the\s+)?(?:job|jobs|queue|task\s+status|research\s+job)|what\s+(?:jobs?|tasks?)\s+are\s+(?:running|queued|active|pending|failed)|inspect\s+(?:the\s+)?(?:job|run|execution)|list\s+(?:recent\s+)?(?:jobs|research\s+jobs)|did\s+(?:that|the)\s+(?:job|task)\s+finish)\b/i.test(clean)
    ) {
        return { intent: 'job_inspection', confidence: 0.92, reason: 'job_state_inspection' };
    }

    // 5. File Comparison / Diff ("what changed", "compare these", "show me the differences" — guard against external web comparisons!)
    const isDiffPhrase = /\b(?:what\s+changed|show\s+(?:me\s+)?(?:the\s+)?(?:diff|diffs|differences?|changes?)|compare\s+(?:these|those|the\s+two\s+files?|this\s+file|file\s+|branches?|commits?)|git\s+diff|diff\s+between|spot\s+the\s+differences?\s+between)\b/i.test(clean);
    if (isDiffPhrase && (!hasExternalWorldCue || hasFileOrRepoCue)) {
        return { intent: 'file_comparison', confidence: 0.93, reason: 'diff_or_file_comparison_paraphrase' };
    }

    // 6. Web Research (explicit evidence/report/online comparison/literature/external query)
    if (
        /^\/?research\b/i.test(clean) ||
        /\b(?:research\s+(?:the\s+)?|investigate\s+(?:the\s+)?(?:current\s+)?evidence|deep\s+dive\s+(?:into|on)|literature\s+review|fact[- ]?check|compare\s+(?:these\s+)?(?:two\s+)?(?:papers?|studies|articles|reports)\s+(?:online|about|on)|what\s+changed\s+in\s+.+\s+(?:since|in)\s+20\d{2}|status\s+of\s+.+\s+(?:globally|worldwide|research)|schedule\s+of\s+(?:nba|nfl|mlb|games))\b/i.test(clean)
    ) {
        return { intent: 'web_research', confidence: 0.94, reason: 'external_web_research_intent' };
    }

    // 7. Testing (pure test/benchmark run — NOT "test my understanding" and NOT code-edit tasks that also verify with tests!)
    const isQuizOrKnowledgeTest = /\b(?:test\s+my\s+(?:understanding|knowledge|memory)|quiz\s+me)\b/i.test(clean);
    const hasCodeEditIntent = /\b(?:fix\s+(?:the\s+|any\s+)?(?:bug|error|crash|issue|leak|edge\s+cases?)|refactor|implement\s+(?:a|an|the)|add\s+(?:a\s+|an\s+)?(?:helper|function|method|option|feature|endpoint|tool|guard|handler|unit\s+test|jest\s+test|test|tests)|(?:edit|modify|update|patch|delete)\s+(?:the\s+)?(?:code|file|function|[a-z0-9_./-]+\.[a-z]{1,5}\b))\b/i.test(clean);
    if (
        !isQuizOrKnowledgeTest &&
        !hasCodeEditIntent &&
        /\b(?:run\s+(?:the\s+)?(?:unit\s+)?(?:tests?|jest|benchmark|suite|checks?)|execute\s+(?:the\s+)?(?:tests?|benchmark)|verify\s+(?:the\s+)?(?:tests?|build|suite)|check\s+if\s+(?:the\s+)?tests?\s+pass|local\s+benchmark)\b/i.test(clean)
    ) {
        return { intent: 'testing', confidence: 0.92, reason: 'test_or_benchmark_execution' };
    }

    // 8. Diagnostics (system health, SOMA doctor, check what's going on with SOMA/MAX, VRAM/lag/latency)
    if (
        /\b(?:soma\s*:?\s*doctor|see\s+what(?:'s| is)\s+going\s+on\s+with\s+soma|diagnos(?:e|tics?)|health\s+check|system\s+health|is\s+(?:soma|max|ollama)\s+(?:healthy|online|up|down|stuck|lagging)|check\s+(?:soma|max|ollama|vram|memory|event[- ]loop)\s+(?:health|status|lag)|how\s+are\s+(?:your\s+|the\s+)?systems?\s+running)\b/i.test(clean)
    ) {
        return { intent: 'diagnostics', confidence: 0.92, reason: 'system_or_soma_diagnostics' };
    }

    // 9. Reporting (morning briefing, daily summary, activity report, summarize completed work)
    if (
        /\b(?:morning\s+briefing|daily\s+briefing|standup\s+report|give\s+me\s+(?:a\s+|the\s+)?(?:briefing|status\s+report|daily\s+summary)|summarize\s+(?:completed|recent)\s+(?:work|goals|tasks|runs)|activity\s+report)\b/i.test(clean)
    ) {
        return { intent: 'reporting', confidence: 0.9, reason: 'briefing_or_status_reporting' };
    }

    // 10. Code Modification (edit, fix, refactor, implement, patch, add feature/helper/test)
    if (hasCodeEditIntent) {
        return { intent: 'code_modification', confidence: 0.9, reason: 'workspace_code_modification' };
    }

    // 11. Code Investigation (read/trace/explain code, find where function/class is defined)
    if (
        (hasFileOrRepoCue && /\b(?:read|inspect|explain|trace|find|search|where\s+is|how\s+does|audit|review|look\s+at)\b/i.test(clean)) ||
        /\b(?:where\s+is\s+[`a-zA-Z0-9_.]+\s+defined|trace\s+(?:the\s+)?(?:execution|call|code)\s+path|inspect\s+(?:the\s+)?(?:code|module|arbiter|router|loop))\b/i.test(clean)
    ) {
        return { intent: 'code_investigation', confidence: 0.88, reason: 'read_only_code_investigation' };
    }

    // Ambiguous / plain conversation
    return {
        intent: 'conversational',
        confidence: lower.length > 0 ? 0.55 : 0.0,
        reason: 'no_deterministic_engine_matched'
    };
}

/**
 * Governance gate kept strictly OUTSIDE any LLM.
 * Never allows a model suggestion to grant permissions, bypass safety checks,
 * send financial/trading orders, or mutate production without operator authorization.
 */
export function evaluateRouteGovernance(plan, {
    isOperator = false,
    allowProductionWrites = false,
    rawRequest = ''
} = {}) {
    const text = String(rawRequest || plan?.rawRequest || '');
    if (FORBIDDEN_ORDER_RE.test(text)) {
        return {
            allowed: false,
            requiresApproval: false,
            reason: 'forbidden_financial_or_trade_order',
            enforcedRiskLevel: 'critical'
        };
    }

    const canonicalSpec = INTENT_SPECS[plan?.intent] || INTENT_SPECS.conversational;
    // Always enforce canonical permissions & risk from code — never trust caller/LLM-downgraded values
    const requiredPerms = canonicalSpec.requiredPermissions;
    const enforcedRisk = canonicalSpec.riskLevel;
    const needsOperator = requiredPerms.includes('operator');

    if (needsOperator && !isOperator) {
        return {
            allowed: false,
            requiresApproval: false,
            reason: 'operator_permission_required',
            enforcedRiskLevel: enforcedRisk
        };
    }

    const targetsProduction = /\b(?:production|prod\s+server|deploy\s+to\s+prod|push\s+to\s+main|force[- ]push)\b/i.test(text);
    if (targetsProduction && (requiredPerms.includes('write_workspace') || /\b(?:deploy|push|modify|edit|delete)\b/i.test(text)) && !allowProductionWrites) {
        return {
            allowed: false,
            requiresApproval: true,
            reason: 'production_modification_blocked_by_governance',
            enforcedRiskLevel: 'critical'
        };
    }

    return {
        allowed: true,
        requiresApproval: enforcedRisk === 'high',
        reason: 'governance_approved',
        enforcedRiskLevel: enforcedRisk
    };
}

/**
 * Receipt-enforced completion verifier.
 * MAX must NEVER report success based on model prose alone:
 * requires expected artifact, inspected evidence/receipt, and passed verification.
 */
export function verifyExecutionCompletion(plan, result = {}) {
    const canonicalSpec = INTENT_SPECS[plan?.intent] || INTENT_SPECS.conversational;
    if (plan?.intent === 'conversational') {
        const nonEmpty = Boolean(String(result?.reply || result?.artifact || '').trim());
        return {
            completed: nonEmpty,
            status: nonEmpty ? 'completed' : 'failed',
            missingCriteria: nonEmpty ? [] : ['response_non_empty']
        };
    }

    const missing = [];
    const receipts = Array.isArray(result?.receipts) ? result.receipts : [];
    const hasOkReceipt = receipts.some(r => r && (r.outcome === 'ok' || r.success === true));

    if (!hasOkReceipt) {
        missing.push('durable_execution_receipt');
    }

    const hasArtifact = Boolean(
        result?.artifact !== undefined &&
        result?.artifact !== null &&
        (typeof result.artifact !== 'string' || result.artifact.trim().length > 0)
    );
    if (!hasArtifact) {
        missing.push(`expected_artifact:${canonicalSpec.expectedArtifact}`);
    }

    if (result?.verified !== true) {
        missing.push('verification_passed');
    }

    if (result?.evidenceInspected === false) {
        missing.push('inspected_evidence');
    }

    return {
        completed: missing.length === 0,
        status: missing.length === 0 ? 'completed' : (result?.status || 'failed'),
        missingCriteria: missing
    };
}

export class SemanticExecutionRouter {
    constructor({ llmClassifier = null } = {}) {
        this.llmClassifier = typeof llmClassifier === 'function' ? llmClassifier : null;
    }

    /**
     * Synchronous deterministic route classification (primary path).
     */
    route(rawRequest = '', context = {}) {
        const text = String(rawRequest || '').trim();
        const entities = extractEntities(text);
        const match = classifyDeterministicIntent(text, entities);
        const spec = INTENT_SPECS[match.intent] || INTENT_SPECS.conversational;

        const plan = {
            rawRequest: text,
            intent: match.intent,
            confidence: match.confidence,
            classificationReason: match.reason,
            entities,
            scope: buildScope(match.intent, text, entities),
            requestedOperation: spec.requestedOperation,
            requiredPermissions: [...spec.requiredPermissions],
            expectedArtifact: spec.expectedArtifact,
            verificationCriteria: [...spec.verificationCriteria],
            riskLevel: spec.riskLevel,
            selectedExecutionEngine: spec.selectedExecutionEngine,
            fallbackPath: spec.fallbackPath,
            usedLlmForRouting: false
        };

        plan.governance = evaluateRouteGovernance(plan, {
            isOperator: Boolean(context.isOperator),
            allowProductionWrites: Boolean(context.allowProductionWrites),
            rawRequest: text
        });

        return plan;
    }

    /**
     * Async routing that ONLY invokes the optional LLM classifier when
     * deterministic classification is ambiguous (`conversational`) — and
     * ALWAYS re-applies deterministic specs & external governance afterward!
     */
    async routeAsync(rawRequest = '', context = {}) {
        const plan = this.route(rawRequest, context);
        if (plan.intent !== 'conversational' || !this.llmClassifier) {
            return plan;
        }

        try {
            const suggested = await this.llmClassifier(plan.rawRequest, {
                allowedIntents: CANONICAL_INTENTS,
                entities: plan.entities
            });
            const suggestedIntent = String(suggested?.intent || '').trim();
            if (CANONICAL_INTENTS.includes(suggestedIntent)) {
                const spec = INTENT_SPECS[suggestedIntent];
                const upgraded = {
                    ...plan,
                    intent: suggestedIntent,
                    confidence: Math.min(0.85, Number(suggested?.confidence) || 0.7),
                    classificationReason: 'llm_ambiguity_disambiguation',
                    scope: buildScope(suggestedIntent, plan.rawRequest, plan.entities),
                    // Governance/specs strictly from deterministic table — LLM CANNOT override permissions or risk!
                    requestedOperation: spec.requestedOperation,
                    requiredPermissions: [...spec.requiredPermissions],
                    expectedArtifact: spec.expectedArtifact,
                    verificationCriteria: [...spec.verificationCriteria],
                    riskLevel: spec.riskLevel,
                    selectedExecutionEngine: spec.selectedExecutionEngine,
                    fallbackPath: spec.fallbackPath,
                    usedLlmForRouting: true
                };
                upgraded.governance = evaluateRouteGovernance(upgraded, {
                    isOperator: Boolean(context.isOperator),
                    allowProductionWrites: Boolean(context.allowProductionWrites),
                    rawRequest: plan.rawRequest
                });
                return upgraded;
            }
        } catch {
            // Non-fatal: retain deterministic fallback
        }
        return plan;
    }
}
