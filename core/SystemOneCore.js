// ═══════════════════════════════════════════════════════════════════════════
// SystemOneCore.js — Jev-Style BERT System-1 Cognitive Core for MAX
//
// Non-autoregressive, zero-LLM decision & response layer running ABOVE the LLM:
//   1. Single-pass BERT embedding (Xenova/all-MiniLM-L6-v2 on CPU via Embedder)
//      with deterministic hashed-trigram fallback if BERT is still warming up.
//   2. Jev-style calibrated softmax prototype head -> typed intent + confidence
//      + top-2 margin + online EMA centroid calibration from real receipts.
//   3. Deterministic engine dispatch (SemanticExecutionRouter + Dispatcher).
//   4. Local Vector Memory + KnowledgeBase recall.
//   5. 4-Way Omnidirectional Reasoning (BidirectionalReasoner, <5ms, 0 LLM).
//   6. Live telemetry snapshot -> crisp System-1 answer + System-2 critique brief.
//
// Governance stays strictly deterministic outside any neural model.
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';
import { SemanticExecutionRouter } from './SemanticExecutionRouter.js';
import { dispatchSemanticRoute } from './SemanticEngineDispatcher.js';
import { BidirectionalReasoner } from './BidirectionalReasoner.js';

export const INTENT_PROTOTYPES = Object.freeze({
    diagnostics: [
        'run diagnostics and check system health status',
        'is soma healthy check doctor diagnostics and errors',
        'check if everything is running ok and inspect health'
    ],
    job_inspection: [
        'show active jobs queue status and recent task runs',
        'what tasks are running right now check job status',
        'inspect failed jobs and execution receipts'
    ],
    file_comparison: [
        'what changed in the repo show git diff and file differences',
        'compare these files and show me the changes',
        'inspect uncommitted modifications and diff'
    ],
    testing: [
        'run unit tests and local benchmark suite',
        'verify tests pass with jest and check test coverage',
        'execute test suite and report pass or fail'
    ],
    policy_evaluation: [
        'what permissions and autonomy policy rules are active',
        'check safety policy and approval requirements',
        'is this action allowed by governance policy'
    ],
    reporting: [
        'give me a status briefing and summary of current state',
        'summarize recent progress goals and system metrics',
        'report how max and soma are doing today'
    ],
    retry_recovery: [
        'retry the failed job and recover from the last error',
        'resume paused task or fix stalled execution',
        'why did the last task fail and how do we recover'
    ],
    web_research: [
        'research the latest evidence online and compile a cited report',
        'search the web and read articles about this topic',
        'scrape this url and summarize findings with sources'
    ],
    code_investigation: [
        'inspect how this function works in the codebase',
        'trace the bug in this file and explain the root cause',
        'read the source code and analyze the architecture'
    ],
    code_modification: [
        'fix this bug edit the code and patch the file',
        'implement this new feature and refactor the module',
        'write code to add this capability and verify it'
    ],
    scheduling: [
        'schedule a recurring task or timer every morning',
        'set up an automated cron job to run periodically',
        'remind me or trigger this task on a schedule'
    ],
    chat_only: [
        'hey how are you doing today good morning',
        'thanks appreciate it sounds good cool beans',
        'just chatting casual question no tools needed'
    ]
});

export const INTENT_TOOL_SCOPES = Object.freeze({
    diagnostics:        ['diagnostics', 'system', 'soma', 'file', 'shell', 'observation'],
    job_inspection:     ['diagnostics', 'goals', 'file', 'observation'],
    file_comparison:    ['git', 'file', 'context', 'observation'],
    testing:            ['shell', 'sandbox', 'file', 'context', 'diagnostics', 'observation'],
    policy_evaluation:  ['diagnostics', 'file', 'observation'],
    reporting:          ['diagnostics', 'goals', 'soma', 'file', 'observation'],
    retry_recovery:     ['diagnostics', 'file', 'shell', 'git', 'context', 'observation'],
    web_research:       ['web', 'research', 'file', 'KnowledgeTool', 'observation'],
    code_investigation: ['file', 'context', 'git', 'shell', 'graph', 'observation'],
    code_modification:  ['file', 'context', 'shell', 'git', 'sandbox', 'observation'],
    scheduling:         ['schedule', 'goals', 'diagnostics', 'observation'],
    chat_only:          ['file', 'diagnostics', 'web', 'observation']
});

/**
 * Scope a full 40+ tool manifest down to the 4-8 tools relevant to an intent,
 * preventing 4B planners from hallucinating irrelevant or malformed tool names.
 */
export function getToolsForIntent(intent, availableTools = []) {
    const all = Array.isArray(availableTools) ? availableTools : [];
    if (all.length <= 10) return all;
    const preferred = INTENT_TOOL_SCOPES[intent] || INTENT_TOOL_SCOPES.code_investigation;
    const lowerMap = new Map(all.map(t => [String(t).toLowerCase(), t]));
    const scoped = [];
    for (const name of preferred) {
        const match = lowerMap.get(name.toLowerCase());
        if (match && !scoped.includes(match)) scoped.push(match);
    }
    return scoped.length >= 2 ? scoped : all.slice(0, 10);
}

function normalizeVec(vec) {
    let norm = 0;
    for (let i = 0; i < vec.length; i++) norm += vec[i] * vec[i];
    norm = Math.sqrt(norm);
    if (!norm || !Number.isFinite(norm)) return vec.map(() => 0);
    return vec.map(v => v / norm);
}

function dotCosine(a, b) {
    if (!a || !b || a.length !== b.length) return 0;
    let sum = 0;
    for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
    return sum;
}

/**
 * Deterministic 256-dim hashed character-trigram + word-unigram/bigram vector.
 * Zero dependencies, <1ms, guarantees System-1 works even if BERT isn't loaded.
 */
export function lexicalEmbed(text, dim = 256) {
    const clean = ` ${String(text || '').toLowerCase().replace(/[^a-z0-9_/\s.-]+/g, ' ').replace(/\s+/g, ' ').trim()} `;
    const vec = new Array(dim).fill(0);
    const hashAdd = (token, weight = 1) => {
        let h = 2166136261;
        for (let i = 0; i < token.length; i++) {
            h ^= token.charCodeAt(i);
            h = Math.imul(h, 16777619);
        }
        const idx = (h >>> 0) % dim;
        const sign = (h & 1) ? 1 : -1;
        vec[idx] += sign * weight;
    };

    const words = clean.trim().split(' ').filter(Boolean);
    for (let i = 0; i < words.length; i++) {
        hashAdd(`w:${words[i]}`, 2.0);
        if (i + 1 < words.length) hashAdd(`bg:${words[i]}_${words[i + 1]}`, 1.5);
    }
    for (let i = 0; i <= clean.length - 3; i++) {
        hashAdd(`t:${clean.slice(i, i + 3)}`, 0.5);
    }
    return normalizeVec(vec);
}

function softmax(scores, temperature = 0.08) {
    const entries = Object.entries(scores);
    if (entries.length === 0) return {};
    const scaled = entries.map(([k, v]) => [k, v / Math.max(0.01, temperature)]);
    const maxVal = Math.max(...scaled.map(([, v]) => v));
    let sumExp = 0;
    const exps = scaled.map(([k, v]) => {
        const e = Math.exp(Math.max(-40, Math.min(40, v - maxVal)));
        sumExp += e;
        return [k, e];
    });
    const probs = {};
    for (const [k, e] of exps) {
        probs[k] = sumExp > 0 ? Math.round((e / sumExp) * 10000) / 10000 : 0;
    }
    return probs;
}

function withTimeout(promise, ms) {
    return new Promise((resolve, reject) => {
        const t = setTimeout(() => reject(new Error(`Timed out after ${ms}ms`)), ms);
        Promise.resolve(promise).then(
            v => { clearTimeout(t); resolve(v); },
            e => { clearTimeout(t); reject(e); }
        );
    });
}

export class SystemOneCore {
    constructor({
        max = null,
        embedder = null,
        calibrationPath = null,
        bertTimeoutMs = 1500,
        temperature = 0.08
    } = {}) {
        this.max = max;
        this.embedder = embedder || max?.memory?.embedder || null;
        this.calibrationPath = calibrationPath || path.resolve(process.cwd(), '.max', 'system1-calibration.json');
        this.bertTimeoutMs = bertTimeoutMs;
        this.temperature = temperature;
        this.semanticRouter = new SemanticExecutionRouter();
        this.reasoner = new BidirectionalReasoner();

        this._bertCentroids = null;
        this._bertInitPromise = null;
        this._lexicalCentroids = this._buildLexicalCentroids();
        this._calibrationCounts = {};
        this._loadCalibration();
    }

    _buildLexicalCentroids() {
        const centroids = {};
        for (const [intent, examples] of Object.entries(INTENT_PROTOTYPES)) {
            const sum = new Array(256).fill(0);
            for (const ex of examples) {
                const v = lexicalEmbed(ex, 256);
                for (let i = 0; i < sum.length; i++) sum[i] += v[i];
            }
            centroids[intent] = normalizeVec(sum);
        }
        return centroids;
    }

    _loadCalibration() {
        try {
            if (!fs.existsSync(this.calibrationPath)) return;
            const raw = JSON.parse(fs.readFileSync(this.calibrationPath, 'utf8'));
            if (raw?.lexicalCentroids && typeof raw.lexicalCentroids === 'object') {
                for (const [intent, vec] of Object.entries(raw.lexicalCentroids)) {
                    if (Array.isArray(vec) && vec.length === 256) {
                        this._lexicalCentroids[intent] = normalizeVec(vec);
                    }
                }
            }
            if (raw?.bertCentroids && typeof raw.bertCentroids === 'object') {
                this._bertCentroids = raw.bertCentroids;
            }
            if (raw?.counts && typeof raw.counts === 'object') {
                this._calibrationCounts = raw.counts;
            }
        } catch {
            // Corrupt or missing calibration file — fall back cleanly to built-in prototypes
        }
    }

    _saveCalibration() {
        try {
            fs.mkdirSync(path.dirname(this.calibrationPath), { recursive: true });
            fs.writeFileSync(this.calibrationPath, JSON.stringify({
                updatedAt: new Date().toISOString(),
                counts: this._calibrationCounts,
                lexicalCentroids: this._lexicalCentroids,
                ...(this._bertCentroids ? { bertCentroids: this._bertCentroids } : {})
            }, null, 2), 'utf8');
        } catch {
            // Non-fatal persistence failure
        }
    }

    async _ensureBertCentroids() {
        if (this._bertCentroids) return this._bertCentroids;
        const emb = this.embedder || this.max?.memory?.embedder;
        if (!emb || typeof emb.embed !== 'function') return null;

        if (!this._bertInitPromise) {
            this._bertInitPromise = (async () => {
                const centroids = {};
                for (const [intent, examples] of Object.entries(INTENT_PROTOTYPES)) {
                    const vecs = [];
                    for (const ex of examples) {
                        const v = await withTimeout(emb.embed(ex), this.bertTimeoutMs).catch(() => null);
                        if (Array.isArray(v) && v.length > 0) vecs.push(v);
                    }
                    if (vecs.length === 0) return null;
                    const sum = new Array(vecs[0].length).fill(0);
                    for (const v of vecs) {
                        for (let i = 0; i < sum.length; i++) sum[i] += v[i];
                    }
                    centroids[intent] = normalizeVec(sum);
                }
                this._bertCentroids = centroids;
                return centroids;
            })().catch(() => null);
        }
        return this._bertInitPromise;
    }

    /**
     * Single-pass Jev-style non-autoregressive classification.
     * Uses local CPU BERT embeddings when ready, falling back cleanly to
     * deterministic lexical embeddings (<1ms) so it never blocks or throws.
     */
    async classify(text) {
        const t0 = Date.now();
        const input = String(text || '').trim();
        let mode = 'lexical_fallback';
        let queryVec = null;
        let centroids = this._lexicalCentroids;

        const emb = this.embedder || this.max?.memory?.embedder;
        if (emb && typeof emb.embed === 'function') {
            try {
                const bertCentroids = await withTimeout(this._ensureBertCentroids(), this.bertTimeoutMs);
                if (bertCentroids) {
                    const bertVec = await withTimeout(emb.embed(input), this.bertTimeoutMs);
                    if (Array.isArray(bertVec) && bertVec.length > 0) {
                        queryVec = normalizeVec(bertVec);
                        centroids = bertCentroids;
                        mode = 'bert';
                    }
                }
            } catch {
                // Fall back to instant lexical prototype head
            }
        }

        if (!queryVec) {
            queryVec = lexicalEmbed(input, 256);
            centroids = this._lexicalCentroids;
            mode = 'lexical_fallback';
        }

        const rawScores = {};
        for (const [intent, centroid] of Object.entries(centroids)) {
            rawScores[intent] = dotCosine(queryVec, centroid);
        }
        const probabilities = softmax(rawScores, mode === 'bert' ? this.temperature : 0.12);
        const ranked = Object.entries(probabilities).sort((a, b) => b[1] - a[1]);
        const [topIntent, topProb] = ranked[0] || ['chat_only', 0];
        const secondProb = ranked[1]?.[1] || 0;

        return {
            intent: topIntent,
            confidence: topProb,
            margin: Math.round((topProb - secondProb) * 10000) / 10000,
            rawSimilarity: Math.round((rawScores[topIntent] || 0) * 10000) / 10000,
            probabilities,
            topCandidates: ranked.slice(0, 3).map(([intent, prob]) => ({ intent, prob })),
            mode,
            latencyMs: Date.now() - t0
        };
    }

    /**
     * Online EMA centroid calibration from verified execution outcomes.
     * Sharpens the Jev decision head over time with zero GPU training.
     */
    async recordFeedback(text, confirmedIntent, { weight = 0.15 } = {}) {
        if (!INTENT_PROTOTYPES[confirmedIntent]) return false;
        const alpha = Math.max(0.02, Math.min(0.5, Number(weight) || 0.15));

        // Always update lexical centroid
        const lexVec = lexicalEmbed(text, 256);
        const prevLex = this._lexicalCentroids[confirmedIntent];
        if (prevLex && prevLex.length === lexVec.length) {
            this._lexicalCentroids[confirmedIntent] = normalizeVec(
                prevLex.map((v, i) => (1 - alpha) * v + alpha * lexVec[i])
            );
        }

        // Also update BERT centroid if available
        const emb = this.embedder || this.max?.memory?.embedder;
        if (emb && this._bertCentroids?.[confirmedIntent]) {
            const bertVec = await withTimeout(emb.embed(String(text || '')), this.bertTimeoutMs).catch(() => null);
            if (Array.isArray(bertVec) && bertVec.length === this._bertCentroids[confirmedIntent].length) {
                const normBert = normalizeVec(bertVec);
                this._bertCentroids[confirmedIntent] = normalizeVec(
                    this._bertCentroids[confirmedIntent].map((v, i) => (1 - alpha) * v + alpha * normBert[i])
                );
            }
        }

        this._calibrationCounts[confirmedIntent] = (this._calibrationCounts[confirmedIntent] || 0) + 1;
        this._saveCalibration();
        return true;
    }

    /**
     * Scope available tool names to the focused subset for a classified intent.
     */
    getToolsForIntent(intent, availableTools = []) {
        return getToolsForIntent(intent, availableTools);
    }

    async _recallMemories(query) {
        const items = [];
        const seen = new Set();
        const addUnique = (source, rawText) => {
            const clean = String(rawText || '').replace(/\s+/g, ' ').trim().slice(0, 220);
            if (!clean) return;
            const key = clean.slice(0, 80).toLowerCase();
            if (seen.has(key)) return;
            seen.add(key);
            items.push({ source, text: clean });
        };

        try {
            if (this.max?.memory && typeof this.max.memory.recall === 'function') {
                const recalled = await withTimeout(this.max.memory.recall(query, { limit: 4 }), 500).catch(() => []);
                if (Array.isArray(recalled)) {
                    for (const m of recalled) {
                        const text = typeof m === 'string' ? m : (m?.content || m?.text || m?.summary || '');
                        addUnique('vector_memory', text);
                    }
                }
            }
        } catch {}

        try {
            if (this.max?.knowledgeBase && typeof this.max.knowledgeBase.search === 'function') {
                const kb = await withTimeout(this.max.knowledgeBase.search(query, 2), 300).catch(() => []);
                if (Array.isArray(kb)) {
                    for (const entry of kb) {
                        const text = typeof entry === 'string' ? entry : (entry?.content || entry?.fact || entry?.title || '');
                        addUnique('knowledge_base', text);
                    }
                }
            }
        } catch {}

        return items.slice(0, 3);
    }

    _collectLiveTelemetry() {
        const activeJobs = this.max?.jobStore?.listActiveUserJobs?.({ owner: 'MAX' })
            || this.max?.jobStore?.listJobs?.({ status: 'executing', limit: 5 })
            || [];
        const failedJobs = this.max?.jobStore?.listJobs?.({ status: 'failed', limit: 3 }) || [];
        const pendingGoals = this.max?.goals?.list?.({ status: 'pending' })?.slice(0, 3) || [];
        const somaOnline = Boolean(this.max?.soma?.available);
        const quantCycles = this.max?.quantSentinel?.cycleCount ?? null;

        const activeCodingStep = this.max?._activeCodingStep || null;

        return {
            activeJobsCount: activeJobs.length,
            activeJobTitles: activeJobs.map(j => j.goal || j.task || j.id).slice(0, 3),
            activeCodingStep,
            recentFailuresCount: failedJobs.length,
            pendingGoalsCount: pendingGoals.length,
            pendingGoalTitles: pendingGoals.map(g => g.title).slice(0, 3),
            somaOnline,
            quantCycles
        };
    }

    /**
     * Full System-1 zero-LLM cognitive pass (<50ms typical, 0 LLM tokens).
     * Returns both:
     *   - `answer`: immediate grounded response usable when LLM is offline/busy
     *   - `refinementBrief`: structured context for System-2 (LLM) to critique & upgrade
     */
    async respondFast(message, {
        isOperator = false,
        payload = {},
        llmError = null,
        executeDeterministic = true
    } = {}) {
        const t0 = Date.now();
        const text = String(message || '').trim();

        // 1. Jev-style single-pass classification + deterministic governance router
        const [decision, memories] = await Promise.all([
            this.classify(text),
            this._recallMemories(text)
        ]);
        const routePlan = this.semanticRouter.route(text, { isOperator, source: payload?.source || 'discord' });

        // 2. Deterministic engine execution when safe & applicable (0 LLM tokens)
        let engineResult = { handled: false };
        if (executeDeterministic && this.max && routePlan?.selectedExecutionEngine !== 'llm_synthesis') {
            try {
                engineResult = await dispatchSemanticRoute(routePlan, {
                    max: this.max,
                    payload,
                    isOperator
                });
            } catch (err) {
                engineResult = { handled: false, error: err.message };
            }
        }

        // 3. 4-way omnidirectional reasoning (<5ms, 0 LLM tokens)
        const telemetry = this._collectLiveTelemetry();
        let reasoning = null;
        try {
            reasoning = this.reasoner.reasonOmnidirectional({
                goal: text,
                intent: decision.intent,
                context: telemetry,
                memories: memories.map(m => m.text)
            });
        } catch {
            reasoning = null;
        }

        // 4. Build grounded System-1 answer
        let answer;
        let canServeDirectly = false;

        if (engineResult?.handled && engineResult.reply) {
            answer = engineResult.reply;
            canServeDirectly = true;
            // Auto-calibrate System-1 centroids from verified deterministic execution receipts
            if (engineResult.completion?.completed && routePlan?.intent && INTENT_PROTOTYPES[routePlan.intent]) {
                this.recordFeedback(text, routePlan.intent, { weight: 0.12 }).catch(() => {});
            }
        } else {
            const parts = [];
            const modeTag = llmError
                ? `⚡ **System-1 Zero-LLM Core** *(LLM unavailable: ${String(llmError).slice(0, 90)})*`
                : `⚡ **System-1 Zero-LLM Core** *(${decision.mode}, ${decision.intent} @ ${Math.round(decision.confidence * 100)}%)*`;
            parts.push(modeTag);

            const isCasualChat = routePlan.intent === 'conversational' || decision.intent === 'chat_only';
            if (isCasualChat && !llmError) {
                parts.push(
                    `I'm online. Active jobs: **${telemetry.activeJobsCount}**, pending goals: **${telemetry.pendingGoalsCount}**, SOMA: **${telemetry.somaOnline ? 'online' : 'offline'}**` +
                    (telemetry.quantCycles !== null ? `, Quant cycles: **${telemetry.quantCycles}**.` : '.')
                );
            } else if (isCasualChat && /refining in background|busy/i.test(String(llmError || ''))) {
                const stepNote = telemetry.activeCodingStep ? ` Currently on: ${telemetry.activeCodingStep.step}.` : '';
                parts.push(
                    `Online (SOMA: **${telemetry.somaOnline ? 'online' : 'offline'}**, active jobs: **${telemetry.activeJobsCount}**).${stepNote} Updating this reply as soon as the GPU turn finishes.`
                );
            } else {
                parts.push(
                    `**Routed Intent:** \`${routePlan.intent}\` (System-1: \`${decision.intent}\` ${Math.round(decision.confidence * 100)}%) | **Engine:** \`${routePlan.selectedExecutionEngine}\` | **Risk:** \`${routePlan.riskLevel}\``
                );
                if (reasoning?.recommendedAction || reasoning?.summary) {
                    parts.push(`**4-Way Analysis:** ${reasoning.recommendedAction || reasoning.summary}`);
                }
                if (memories.length > 0) {
                    parts.push(`**Recalled Memory (${memories.length}):**\n${memories.slice(0, 2).map(m => `- ${m.text}`).join('\n')}`);
                }
                if (telemetry.activeCodingStep) {
                    const sec = Math.round((Date.now() - (telemetry.activeCodingStep.startedAt || Date.now())) / 1000);
                    parts.push(`**Currently Running:** ${telemetry.activeCodingStep.step} (${sec}s elapsed) — *${telemetry.activeCodingStep.task}*`);
                }
                parts.push(
                    `**Live State:** ${telemetry.activeJobsCount} active job(s), ${telemetry.pendingGoalsCount} pending goal(s), SOMA ${telemetry.somaOnline ? 'online' : 'offline'}.`
                );
            }
            answer = parts.join('\n');
        }

        // 5. Build compact System-2 refinement brief (for LLM critique & upgrade)
        const briefLines = [
            `[SYSTEM-1 ZERO-LLM BRIEF (${decision.mode}, ${Date.now() - t0}ms)]`,
            `Typed Decision: intent=${decision.intent} (conf=${decision.confidence}, margin=${decision.margin}) | Router=${routePlan.intent} (${routePlan.selectedExecutionEngine})`,
            `Live State: activeJobs=${telemetry.activeJobsCount}, pendingGoals=${telemetry.pendingGoalsCount}, soma=${telemetry.somaOnline ? 'online' : 'offline'}` +
            (telemetry.activeCodingStep ? ` | ActiveStep="${telemetry.activeCodingStep.step}"` : '')
        ];
        if (reasoning?.recommendedAction || reasoning?.summary) {
            briefLines.push(`Omnidirectional Reasoning: ${String(reasoning.recommendedAction || reasoning.summary).slice(0, 260)}`);
        }
        if (memories.length > 0) {
            briefLines.push(`Vector Memory Hits:\n${memories.slice(0, 3).map(m => `- ${m.text}`).join('\n')}`);
        }
        briefLines.push(`Instruction: Critique and deepen this System-1 brief into a concise, accurate final reply. Do not invent facts beyond these receipts/memories or tool outputs.`);

        return {
            answer,
            canServeDirectly,
            decision,
            routePlan,
            engineResult,
            memories,
            reasoning,
            telemetry,
            refinementBrief: briefLines.join('\n'),
            latencyMs: Date.now() - t0
        };
    }
}
