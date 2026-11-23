/**
 * core/DiscordRouter.js — Extracted Discord routing & live telemetry prompt builder
 *
 * Keeps MAX.js lean by isolating semantic Discord intent classification and
 * live state prompt synthesis (jobs, goals, Quant Sentinel, SOMA, CognitiveKernel,
 * VerifiedKnowledge, and DeepUserModel).
 */

import {
    classifyDiscordIntent,
    classifyDiscordIntentWithBrain,
    executionModeFor
} from './DiscordIntent.js';

export class DiscordRouter {
    constructor(max = null) {
        this.max = max;
        this._routesCount = 0;
        this._lastRoute = null;
    }

    /**
     * Classify an incoming Discord message using fast heuristics + LLM fallback.
     */
    async classify(content, { signal = null, minConfidence = 0.75 } = {}) {
        this._routesCount++;
        const result = await classifyDiscordIntentWithBrain(content, this.max?.brain, { signal, minConfidence });
        this._lastRoute = { ...result, ts: new Date().toISOString() };
        return result;
    }

    classifySync(content) {
        return classifyDiscordIntent(content);
    }

    executionModeFor(content) {
        return executionModeFor(content);
    }

    /**
     * Build grounded Discord system prompt injected with live daemon telemetry,
     * VerifiedKnowledge anchors, CognitiveKernel state, and DeepUserModel context.
     */
    buildLiveSystemPrompt(maxOverride = null, { content = '', userModelCtx = null } = {}) {
        const m = maxOverride && typeof maxOverride === 'object' ? maxOverride : (this.max || {});

        const activeJobs = m.jobStore?.listActiveUserJobs?.({ owner: 'MAX' }) || [];
        const recentGoals = (m.goals?.getCompleted?.()?.slice(-3) || [])
            .filter(g => g.visibility !== 'internal' && g.title);
        const quant = m.quantSentinel?.getStatus?.();
        const kernel = m.cognitiveKernel?.getStatus?.();
        const champion = m.modelTrainer?.evolutionArchive?.getChampion?.('code')
            || m.evolutionArchive?.getChampion?.('code')
            || null;
        const pendingRsi = m.selfImprovement?.list?.()?.length ?? 0;
        const generatedTools = m.toolCreator?.getStatus?.()?.generated ?? 0;

        const liveStateLines = [
            `Active jobs: ${activeJobs.length > 0 ? activeJobs.slice(0, 2).map(j => j.task).join('; ') : 'none'}`,
            `Recent completed goals: ${recentGoals.length > 0 ? recentGoals.map(g => g.title).join('; ') : 'none recorded'}`,
            `Quant Sentinel (paper): ${quant?.isRunning ? `running (${quant.stats?.totalPolls || 0} polls, ${quant.stats?.signalsDetected || 0} signals)` : 'idle'}`,
            `Cognitive Kernel: ${kernel ? `online (pulses=${kernel.pulseCount}, busyYields=${kernel.yieldCount})` : 'standby'}`,
            `Code champion: ${champion ? `${champion.label} (${((champion.overallScore || 0) * 100).toFixed(1)}% MaxBench)` : 'max-coder:v3'} | RSI pending: ${pendingRsi} | Generated tools: ${generatedTools}`,
            `SOMA Machine A link: ${m.soma?.available ? 'online' : 'offline'}`
        ];

        let verifiedSummary = '';
        if (typeof m.verifiedKnowledge?.getAll === 'function') {
            const facts = m.verifiedKnowledge.getAll();
            if (facts.length > 0) {
                const terms = String(content || '')
                    .toLowerCase()
                    .split(/\W+/)
                    .filter(w => w.length >= 3);
                const scored = facts.map(f => {
                    const hay = `${f.key} ${f.fact}`.toLowerCase();
                    const hits = terms.reduce((acc, t) => acc + (hay.includes(t) ? 1 : 0), 0);
                    return { ...f, hits };
                });
                scored.sort((a, b) => b.hits - a.hits || String(b.verifiedAt).localeCompare(String(a.verifiedAt)));
                const picked = scored.slice(0, 4);
                verifiedSummary = [
                    '',
                    'Verified Ground Truth:',
                    ...picked.map(f => `- ${f.key}: ${String(f.fact).slice(0, 160)}`)
                ].join('\n');
            }
        } else if (typeof m.verifiedKnowledge?.toSystemPrompt === 'function') {
            const raw = m.verifiedKnowledge.toSystemPrompt();
            if (raw) verifiedSummary = raw.slice(0, 600);
        }

        const resolvedUserCtx = userModelCtx !== null
            ? userModelCtx
            : (m.deepUserModel?.getContext?.() || '');

        return [
            'You are MAX — Barry\'s autonomous AI partner running on Machine B alongside SOMA on Machine A.',
            'Talk like a sharp, grounded teammate in Discord: natural, direct, conversational, and concise (1-3 sentences for casual chat unless asked for detail).',
            'NEVER start with "As a software engineer" or "As an AI", NEVER invent textbook examples about queues/timeouts/retries, and NEVER use corporate filler.',
            'Only mention tasks, trades, tests, or system status that appear in Live State below or conversation history.',
            '',
            'Live State:',
            ...liveStateLines,
            verifiedSummary,
            resolvedUserCtx
        ].filter(Boolean).join('\n');
    }

    getStatus() {
        return {
            ready: true,
            routesHandled: this._routesCount,
            lastRoute: this._lastRoute
        };
    }

    getHealth() {
        return { healthy: true, ...this.getStatus() };
    }
}
