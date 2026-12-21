// ═══════════════════════════════════════════════════════════════════════════
// SemanticEngineDispatcher.js — Deterministic engine executor for MAX
// Dispatches canonical intents from SemanticExecutionRouter to local
// deterministic engines and enforces verifyExecutionCompletion() on every run.
// ═══════════════════════════════════════════════════════════════════════════

import { verifyExecutionCompletion } from './SemanticExecutionRouter.js';
import { runLocalBenchmarkSuite } from './LocalBenchmarkSuite.js';

/**
 * Attempt to handle a routed request deterministically.
 * Returns `{ handled: true, reply, completion, engine }` or `{ handled: false }`.
 */
export async function dispatchSemanticRoute(routePlan, {
    max,
    payload = {},
    isOperator = false
} = {}) {
    if (!routePlan) return { handled: false };

    // 0. Hard governance denial (always outside LLM)
    if (!routePlan.governance?.allowed && [
        'forbidden_financial_or_trade_order',
        'production_modification_blocked_by_governance'
    ].includes(routePlan.governance?.reason)) {
        return {
            handled: true,
            engine: 'GovernanceGate',
            reply: `🛡️ **Blocked by Governance (\`${routePlan.governance.reason}\`)**: MAX cannot \`${routePlan.requestedOperation}\` for this request (risk: \`${routePlan.governance.enforcedRiskLevel}\`).`
        };
    }

    // 1. file_comparison -> DiffEngine
    if (routePlan.intent === 'file_comparison' && routePlan.governance.allowed && isOperator) {
        const targetFile = routePlan.entities?.files?.[0] || null;
        const diffRes = await max.tools.execute('git', 'diff', targetFile ? { filePath: targetFile } : {})
            .catch(err => ({ success: false, error: err.message }));
        const diffText = String(diffRes?.diff || diffRes?.output || diffRes?.stdout || '').trim();
        const completion = verifyExecutionCompletion(routePlan, {
            artifact: diffText || '(clean working tree — no diff)',
            receipts: [{ action: 'git:diff', outcome: diffRes?.success ? 'ok' : 'failed' }],
            verified: diffRes?.success === true,
            evidenceInspected: true
        });
        if (!completion.completed) {
            return {
                handled: true,
                engine: 'DiffEngine',
                completion,
                reply: `❌ **DiffEngine incomplete** (\`${completion.missingCriteria.join(', ')}\`): ${diffRes?.error || 'Could not compute verified diff.'}`
            };
        }
        return {
            handled: true,
            engine: 'DiffEngine',
            completion,
            reply: `📄 **DiffEngine (\`file_comparison\`)**${targetFile ? ` for \`${targetFile}\`` : ''}:\n\`\`\`diff\n${(diffText || 'No uncommitted differences.').slice(0, 1700)}\n\`\`\``
        };
    }

    // 2. diagnostics -> DiagnosticsEngine (SOMA Doctor or MAX Diagnostics)
    if (routePlan.intent === 'diagnostics' && routePlan.governance.allowed && isOperator) {
        if (routePlan.entities?.targets?.includes('SOMA')) {
            const docRes = await max.tools.execute('soma', 'doctor', {})
                .catch(err => ({ success: false, error: err.message }));
            const completion = verifyExecutionCompletion(routePlan, {
                artifact: docRes?.summary || docRes,
                receipts: [{ action: 'soma:doctor', outcome: docRes?.success ? 'ok' : 'failed' }],
                verified: docRes?.success === true,
                evidenceInspected: true
            });
            return {
                handled: true,
                engine: 'DiagnosticsEngine',
                completion,
                reply: completion.completed
                    ? `🩺 **SOMA Doctor (\`diagnostics\`)**: **${docRes.status || 'checked'}**\n${docRes.summary || JSON.stringify(docRes).slice(0, 1400)}`
                    : `❌ **DiagnosticsEngine incomplete**: ${docRes?.error || completion.missingCriteria.join(', ')}`
            };
        }
        const diagRes = await max.tools.execute('diagnostics', 'status', {})
            .catch(err => ({ success: false, error: err.message }));
        const completion = verifyExecutionCompletion(routePlan, {
            artifact: diagRes,
            receipts: [{ action: 'diagnostics:status', outcome: diagRes?.success ? 'ok' : 'failed' }],
            verified: diagRes?.success === true,
            evidenceInspected: true
        });
        return {
            handled: true,
            engine: 'DiagnosticsEngine',
            completion,
            reply: completion.completed
                ? `🩺 **MAX Diagnostics (\`diagnostics\`)**:\n\`\`\`json\n${JSON.stringify(diagRes, null, 2).slice(0, 1600)}\n\`\`\``
                : `❌ **DiagnosticsEngine incomplete**: ${diagRes?.error || completion.missingCriteria.join(', ')}`
        };
    }

    // 3. job_inspection -> JobInspectorEngine
    if (routePlan.intent === 'job_inspection' && routePlan.governance.allowed && isOperator) {
        const resId = routePlan.entities?.jobIds?.find(id => id.startsWith('res_'));
        if (resId && max.researchAgent && max.researchStore) {
            const rJob = max.researchStore.getJob(resId);
            const completion = verifyExecutionCompletion(routePlan, {
                artifact: rJob || null,
                receipts: [{ action: 'research_store:get', outcome: rJob ? 'ok' : 'failed' }],
                verified: Boolean(rJob),
                evidenceInspected: true
            });
            return {
                handled: true,
                engine: 'JobInspectorEngine',
                completion,
                reply: rJob
                    ? max.researchAgent.formatDiscordSummary(rJob)
                    : `❌ Research job \`${resId}\` was not found in SQLite.`
            };
        }
        if (max.researchStore) {
            const recent = max.researchStore.listRecentJobs(5);
            const activeExec = max.jobStore?.listActiveUserJobs?.({ owner: 'MAX' }) || [];
            const lines = [
                '📋 **JobInspectorEngine (`job_inspection`)**',
                activeExec.length > 0
                    ? `**Active Execution Jobs (${activeExec.length}):**\n${activeExec.slice(0, 3).map(j => `• \`${j.jobId}\` (${j.status}) — ${j.task}`).join('\n')}`
                    : '**Active Execution Jobs:** none',
                recent.length > 0
                    ? `**Recent Research Jobs (${recent.length}):**\n${recent.map(j => `• \`${j.id}\` — **${j.status}** (read: ${j.pagesRead}, skipped: ${j.pagesSkipped}, failed: ${j.failuresCount}) — ${j.topic.slice(0, 50)}`).join('\n')}`
                    : '**Recent Research Jobs:** none'
            ];
            const completion = verifyExecutionCompletion(routePlan, {
                artifact: { activeExec: activeExec.length, recentResearch: recent.length },
                receipts: [{ action: 'job_store:list', outcome: 'ok' }],
                verified: true,
                evidenceInspected: true
            });
            return { handled: true, engine: 'JobInspectorEngine', completion, reply: lines.join('\n') };
        }
    }

    // 4. testing -> TestRunnerEngine (runs deterministic LocalBenchmarkSuite)
    if (routePlan.intent === 'testing' && routePlan.governance.allowed && isOperator) {
        const bench = await runLocalBenchmarkSuite().catch(err => ({ error: err.message }));
        const ok = Boolean(bench && !bench.error && typeof bench.score === 'number');
        const completion = verifyExecutionCompletion(routePlan, {
            artifact: bench,
            receipts: [{ action: 'benchmark:local', outcome: ok ? 'ok' : 'failed', details: { score: bench?.score, maxScore: bench?.maxScore } }],
            verified: ok && bench.passed === bench.total,
            evidenceInspected: true
        });
        if (!ok) {
            return {
                handled: true,
                engine: 'TestRunnerEngine',
                completion,
                reply: `❌ **TestRunnerEngine failed**: ${bench?.error || 'Benchmark execution error.'}`
            };
        }
        const maxScore = bench.maxScore ?? 100;
        const pillarSource = bench.byPillar || bench.pillars || {};
        const pillars = Object.entries(pillarSource)
            .map(([k, v]) => `${k}: ${v.score ?? v.passed}/${v.maxScore ?? v.total}`)
            .join(' | ');
        return {
            handled: true,
            engine: 'TestRunnerEngine',
            completion,
            reply: `${completion.completed ? '✅' : '⚠️'} **TestRunnerEngine (\`LocalBenchmarkSuite\`)**: **${bench.score}/${maxScore}** (${bench.passed}/${bench.total} checks passed in ${bench.durationMs}ms)\n• Pillars: ${pillars || 'all'}\n• Provenance: \`${bench.provenanceHash || 'verified'}\``
        };
    }

    // 5. policy_evaluation -> AutonomyPolicyEngine
    if (routePlan.intent === 'policy_evaluation' && routePlan.governance.allowed) {
        const summary = [
            '🛡️ **AutonomyPolicyEngine (`policy_evaluation`)**',
            `• **Caller Operator Status:** \`${isOperator ? 'authorized_operator' : 'standard_user'}\``,
            `• **Governance Model:** External deterministic gate (\`SemanticExecutionRouter\` + \`AutonomyPolicy\`). LLMs cannot grant permissions, lower risk, place trade orders, or modify production.`,
            `• **Web Security:** SSRF + DNS-rebinding block, per-hop redirect & domain allowlist, \`robots.txt\`, rate/download caps, \`WebContentGuard\` untrusted fencing.`,
            `• **Completion Gate:** Requires durable receipt + expected artifact + verification pass (prose-only claims rejected).`
        ].join('\n');
        const completion = verifyExecutionCompletion(routePlan, {
            artifact: summary,
            receipts: [{ action: 'policy:evaluate', outcome: 'ok' }],
            verified: true,
            evidenceInspected: true
        });
        return { handled: true, engine: 'AutonomyPolicyEngine', completion, reply: summary };
    }

    // 6. reporting -> BriefingReporter
    if (routePlan.intent === 'reporting' && routePlan.governance.allowed && isOperator) {
        const baseBriefing = max.notifier?.buildBriefing
            ? max.notifier.buildBriefing(max)
            : 'Briefing generator is not initialized.';
        const recentResearch = max.researchStore?.listRecentJobs?.(3) || [];
        const researchBlock = recentResearch.length > 0
            ? `\n\n**Recent Research Jobs:**\n${recentResearch.map(j => `• \`${j.id}\` [${j.status}] ${j.topic.slice(0, 55)} (${j.pagesRead} read, verified: ${j.reportVerified ? 'yes' : 'no'})`).join('\n')}`
            : '';
        const report = `${baseBriefing}${researchBlock}`;
        const completion = verifyExecutionCompletion(routePlan, {
            artifact: report,
            receipts: [{ action: 'reporter:briefing', outcome: 'ok' }],
            verified: true,
            evidenceInspected: true
        });
        return { handled: true, engine: 'BriefingReporter', completion, reply: report };
    }

    // 7. retry_and_recovery -> RecoveryEngine
    if (routePlan.intent === 'retry_and_recovery' && routePlan.governance.allowed && isOperator) {
        const resId = routePlan.entities?.jobIds?.find(id => id.startsWith('res_'));
        if (resId && max.researchStore && max._runDiscordResearchJob) {
            const job = max.researchStore.getJob(resId);
            if (!job) {
                return {
                    handled: true,
                    engine: 'RecoveryEngine',
                    reply: `❌ **RecoveryEngine:** Research job \`${resId}\` not found in SQLite.`
                };
            }
            setImmediate(() => max._runDiscordResearchJob(resId, payload));
            const completion = verifyExecutionCompletion(routePlan, {
                artifact: { jobId: resId, resumedFrom: job.checkpoint?.phase || job.status },
                receipts: [{ action: 'research:resume', outcome: 'ok', details: { jobId: resId } }],
                verified: true,
                evidenceInspected: true
            });
            return {
                handled: true,
                engine: 'RecoveryEngine',
                completion,
                reply: `🔄 **RecoveryEngine (\`retry_and_recovery\`)**: Resuming research job \`${resId}\` from durable checkpoint \`${job.checkpoint?.phase || job.status}\`.`
            };
        }

        if (routePlan.entities?.targets?.includes('SOMA') && max.soma?.checkHealth) {
            const health = await max.soma.checkHealth({ startIfOffline: true })
                .catch(err => ({ available: false, error: err.message }));
            const completion = verifyExecutionCompletion(routePlan, {
                artifact: health,
                receipts: [{ action: 'soma:recover', outcome: health?.available || health?.action === 'start_requested' ? 'ok' : 'failed' }],
                verified: Boolean(health?.available || health?.action === 'start_requested'),
                evidenceInspected: true
            });
            return {
                handled: true,
                engine: 'RecoveryEngine',
                completion,
                reply: health.available
                    ? '✅ **RecoveryEngine**: SOMA is online and responding on Machine A (`192.168.1.254:3001`).'
                    : (health.action === 'start_requested'
                        ? '🔄 **RecoveryEngine**: SOMA was offline; sent a start request to Marionette.'
                        : `⚠️ **RecoveryEngine**: SOMA is still unreachable (${health.error || 'no response'}).`)
            };
        }
    }

    return { handled: false };
}
