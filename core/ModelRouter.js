// ═══════════════════════════════════════════════════════════════════════════
// ModelRouter.js — Task-Aware Model Routing & Telemetry Engine
//
// Governs tiered LLM routing (local fast vs cloud smart/code) with explicit
// rationale, real cost/latency tracking, and bounded fallback management.
// ═══════════════════════════════════════════════════════════════════════════

export class ModelRouter {
    /**
     * @param {Object} [options]
     * @param {Object} [options.brain] - Brain instance
     * @param {Object} [options.economics] - EconomicsEngine instance
     */
    constructor({ brain = null, economics = null } = {}) {
        this.brain = brain;
        this.economics = economics;

        this.metrics = {
            decisions: [],          // rolling routing decisions (max 100)
            totalCostUsd: 0,
            totalPromptTokens: 0,
            totalCompletionTokens: 0,
            fallbacksTriggered: 0,
            totalCalls: 0
        };

        // Provider rates per 1,000,000 tokens (DeepSeek Flash standard)
        this.rates = {
            'deepseek-flash': { promptPerM: 0.14, completionPerM: 0.28 },
            'deepseek-chat':  { promptPerM: 0.14, completionPerM: 0.28 },
            'deepseek-reasoner': { promptPerM: 0.55, completionPerM: 2.19 },
            'local': { promptPerM: 0.00, completionPerM: 0.00 }
        };
    }

    /**
     * Classifies a task and returns structured routing decision.
     */
    classifyRoute(text = '', options = {}) {
        const input = String(text || '').trim();
        const lower = input.toLowerCase();

        // 1. Explicit override in options
        if (options.tier) {
            return {
                route: options.tier,
                model: options.tier === 'fast' ? 'local-fast' : 'deepseek-flash',
                reason: 'explicit_option_override',
                maxTokens: options.maxTokens || (options.tier === 'code' ? 2048 : 1024),
                budgetClass: options.tier === 'fast' ? 'free' : 'normal',
                fallback: 'local-fast'
            };
        }

        // 2. Heartbeats & scheduled background pulses
        if (options.isHeartbeat || lower.startsWith('[heartbeat]') || lower.startsWith('[pulse]')) {
            return {
                route: 'fast',
                model: 'local-fast',
                reason: 'background_heartbeat',
                maxTokens: 128,
                budgetClass: 'free',
                fallback: null
            };
        }

        // 3. Status queries (grounded in state store, fast local summary)
        const isStatusQuery = /^(status|how are you|is soma executing|what are you doing|ping|uptime)\b/i.test(lower)
            || (lower.includes('status') && lower.length < 50);

        if (isStatusQuery && !lower.includes('refactor') && !lower.includes('audit all')) {
            return {
                route: 'fast',
                model: 'local-fast',
                reason: 'status_query_grounded',
                maxTokens: 256,
                budgetClass: 'free',
                fallback: 'smart'
            };
        }

        // 4. Short casual greeting
        const isGreeting = /^(hi|hello|hey|sup|yo|good morning|howdy)\b/i.test(lower) && input.length < 35;
        if (isGreeting) {
            return {
                route: 'fast',
                model: 'local-fast',
                reason: 'casual_greeting',
                maxTokens: 256,
                budgetClass: 'free',
                fallback: 'smart'
            };
        }

        // 5. Code modification & structural engineering
        const isCodeMod = /\b(write|create|implement|fix|refactor|debug|patch|build|code|script)\b/i.test(lower)
            && /\b(function|code|class|method|script|file|endpoint|api|bug|error|test|component|app|server|db|database|handler|middleware)\b/i.test(lower);

        if (isCodeMod) {
            return {
                route: 'code',
                model: 'deepseek-flash',
                reason: 'code_modification',
                maxTokens: options.maxTokens || 2048,
                budgetClass: 'normal',
                fallback: 'local-fast'
            };
        }

        // 6. Security & high-risk analysis
        const isHighRisk = /\b(vulnerability|exploit|threat|attack|injection|auth|token|secret|lobotomy|security)\b/i.test(lower);
        if (isHighRisk) {
            return {
                route: 'smart',
                model: 'deepseek-flash',
                reason: 'security_risk_analysis',
                maxTokens: 1024,
                budgetClass: 'normal',
                fallback: 'local-fast'
            };
        }

        // 7. General complex request default
        return {
            route: 'smart',
            model: 'deepseek-flash',
            reason: 'general_task_execution',
            maxTokens: options.maxTokens || 1024,
            budgetClass: 'normal',
            fallback: 'local-fast'
        };
    }

    /**
     * Executes brain call with structured routing decision and live telemetry measurement.
     */
    async routeAndExecute(prompt, options = {}) {
        const decision = this.classifyRoute(prompt, options);
        const startTime = Date.now();
        this.metrics.totalCalls++;

        const decisionRecord = {
            ...decision,
            timestamp: startTime
        };
        this._recordDecision(decisionRecord);

        let brainInstance = this.brain;
        if (!brainInstance) {
            return {
                text: 'Brain not attached to ModelRouter.',
                decision: decisionRecord,
                latencyMs: 0,
                costUsd: 0
            };
        }

        try {
            const res = await brainInstance.think(prompt, {
                ...options,
                tier: decision.route,
                maxTokens: decision.maxTokens
            });

            const latencyMs = Date.now() - startTime;
            const text = res?.text || res?.response || '';
            const promptTokens = res?.metadata?.promptTokens || Math.ceil(prompt.length / 4);
            const completionTokens = res?.metadata?.completionTokens || Math.ceil(text.length / 4);

            const costUsd = this.calculateCost(decision.model, promptTokens, completionTokens);
            this.metrics.totalCostUsd += costUsd;
            this.metrics.totalPromptTokens += promptTokens;
            this.metrics.totalCompletionTokens += completionTokens;

            return {
                text,
                decision: decisionRecord,
                latencyMs,
                promptTokens,
                completionTokens,
                costUsd,
                metadata: res?.metadata || {}
            };

        } catch (primaryErr) {
            // Managed, bounded fallback if fast-tier model fails or times out
            if (decision.fallback && decision.fallback !== decision.route) {
                this.metrics.fallbacksTriggered++;
                console.warn(`[ModelRouter] ⚠️ Route ${decision.route} failed (${primaryErr.message}). Triggering bounded fallback to ${decision.fallback}...`);

                const fallbackStart = Date.now();
                const fallbackRes = await brainInstance.think(prompt, {
                    ...options,
                    tier: decision.fallback,
                    maxTokens: decision.maxTokens
                });

                const fallbackLatency = Date.now() - fallbackStart;
                const text = fallbackRes?.text || fallbackRes?.response || '';
                return {
                    text,
                    decision: { ...decisionRecord, fallbackTriggered: true, fallbackTier: decision.fallback },
                    latencyMs: fallbackLatency,
                    costUsd: 0,
                    fallback: true
                };
            }

            throw primaryErr;
        }
    }

    /**
     * Calculates actual USD cost based on token counts and provider rate cards.
     */
    calculateCost(modelKey, promptTokens, completionTokens) {
        if (!modelKey || modelKey.startsWith('local')) return 0;
        const rate = this.rates[modelKey] || this.rates['deepseek-flash'];
        const pCost = (promptTokens / 1_000_000) * rate.promptPerM;
        const cCost = (completionTokens / 1_000_000) * rate.completionPerM;
        return Number((pCost + cCost).toFixed(7));
    }

    _recordDecision(rec) {
        this.metrics.decisions.push(rec);
        if (this.metrics.decisions.length > 100) {
            this.metrics.decisions.shift();
        }
    }
}
