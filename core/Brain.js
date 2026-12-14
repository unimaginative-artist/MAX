// ═══════════════════════════════════════════════════════════════════════════
// Brain.js — MAX's tiered LLM router
//
// Tier routing:
//
//   fast  → Ollama local model ONLY (heartbeats, web searches, yes/no, acks)
//            fallback: DeepSeek if Ollama is down
//
//   smart → configured Ollama chat model when local-first; otherwise DeepSeek
//
//   code  → configured Ollama coder first when local-first, then permitted fallbacks
//
// Config (config/api-keys.env):
//   OLLAMA_MODEL_FAST=qwen2.5-coder:1.5b # quick/background tier
//   OLLAMA_MODEL_SMART=gemma3:4b        # primary local chat
//   OLLAMA_MODEL_CODE=max-coder:v3      # secondary local coding
//   DEEPSEEK_API_KEY=...               # smart + code tier
//   DEEPSEEK_MODEL=deepseek-chat       # smart tier model (default)
//   DEEPSEEK_CODE_MODEL=deepseek-reasoner  # code tier model (default)
// ═══════════════════════════════════════════════════════════════════════════

import fetch from 'node-fetch';
import { readFileSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { EconomicsEngine } from './EconomicsEngine.js';
import { fitMessages } from './ContextFit.js';

// Load config/api-keys.env and .env directly so Brain works regardless of how MAX is launched
const _brainDir = dirname(fileURLToPath(import.meta.url));
for (const _relEnv of ['config/api-keys.env', '.env']) {
    const _envPath = join(_brainDir, '..', _relEnv);
    if (!existsSync(_envPath)) continue;
    for (const line of readFileSync(_envPath, 'utf8').replace(/^\uFEFF/, '').replace(/\r/g, '').split('\n')) {
        const t = line.trim();
        if (t && !t.startsWith('#')) {
            const eq = t.indexOf('=');
            if (eq > 0) {
                const k = t.slice(0, eq).trim();
                const v = t.slice(eq + 1).trim();
                if (k && v && !process.env[k]) process.env[k] = v;
            }
        }
    }
}

function isAbortError(err) {
    const msg = String(err?.message || err || '').toLowerCase();
    return err?.name === 'AbortError'
        || msg === 'aborterror'
        || msg.includes('user aborted')
        || msg.includes('abort error');
}

export class Brain {
    constructor(max, config = {}) {
        this.max          = max;
        this.config       = config;
        this.ollamaUrl    = config.ollamaUrl || process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
        this.smartTimeout = config.smartTimeout || 120_000;  // 2 min for chat/reasoning
        this.codeTimeout  = config.codeTimeout  || 900_000;  // 15 min for large code generation
        this.timeout      = this.codeTimeout;                // legacy alias used by _deepseek default
        this.fastTimeout  = config.fastTimeout  || 240_000; // 4 minutes for 14B local models

        // ── Fast tier config ─────────────────────────────────────────────
        // Local Ollama ONLY — heartbeats, yes/no checks, quick acks, verification
        this._fast = {
            ollamaModel: config.ollamaModelFast
                || process.env.OLLAMA_MODEL_FAST
                || config.ollamaModel
                || process.env.OLLAMA_MODEL
                || 'qwen2.5-coder:1.5b',
            fallbackBackend: 'deepseek',  // declared fast-tier fallback when Ollama is unavailable
            ready:   false,
            backend: null   // 'ollama' | 'deepseek' | null
        };


        // ── Smart tier config ────────────────────────────────────────────
        // DeepSeek only — no OpenAI, no Ollama.
        const rawModel = config.deepseekModel || process.env.DEEPSEEK_MODEL || 'deepseek-flash';
        const rawCodeModel = config.deepseekCodeModel || process.env.DEEPSEEK_CODE_MODEL || 'deepseek-flash';

        this._smart = {
            deepseekKey:       config.deepseekKey       || process.env.DEEPSEEK_API_KEY,
            deepseekUrl:       config.deepseekUrl       || process.env.DEEPSEEK_BASE_URL  || 'https://api.deepseek.com',
            deepseekModel:     this._normalizeDeepSeekModel(rawModel),
            deepseekCodeModel: this._normalizeDeepSeekModel(rawCodeModel),
            ready:   false,
            backend: null   // 'deepseek' | null
        };

        // Circuit breaker — after N fast-tier timeouts, stop hitting Ollama this session
        this._fastFailures = 0;
        this._fastDisabled = false;
        this._warmupPromise = null; // resolves when Ollama model is loaded into VRAM
        this._lastSmartOllamaProbeAt = 0;
        this._machineARtxCooldownUntil = 0;
        this._localCodeCooldownUntil = 0;
        this._localSmartCooldownUntil = 0;
        this.primeUrl = (config.primeUrl || process.env.MAX_PRIME_URL || 'http://192.168.1.254:3100').replace(/\/$/, '');
        this.primeApiKey = config.primeApiKey ?? process.env.MAX_PRIME_API_KEY ?? '';
        this.fetchImpl = config.fetchImpl || fetch;
        this.rtxBurstEnabled = config.rtxBurst ?? (
            process.env.NODE_ENV !== 'test'
            && process.env.JEST_WORKER_ID === undefined
            && String(process.env.MAX_RTX_BURST ?? 'true').toLowerCase() !== 'false'
        );

        // Convenience: _ready is true if at least one tier works
        this._ready = false;
        this.localFirst = config.localFirst ?? (process.env.LOCAL_FIRST === 'true' || process.env.MAX_LOCAL_FIRST === 'true');
    }

    _flattenMessagesForPrompt(prompt, systemPrompt, prebuiltMessages = null) {
        let effectiveSystemPrompt = systemPrompt || '';
        let promptText = String(prompt || '');
        if (Array.isArray(prebuiltMessages) && prebuiltMessages.length > 0) {
            const sysParts = [];
            const turnParts = [];
            for (const m of prebuiltMessages) {
                const content = String(m?.content || '').trim();
                if (!content) continue;
                if (m?.role === 'system') sysParts.push(content);
                else if (m?.role === 'assistant') turnParts.push(`MAX: ${content}`);
                else turnParts.push(`USER: ${content}`);
            }
            if (sysParts.length > 0) {
                effectiveSystemPrompt = effectiveSystemPrompt
                    ? `${effectiveSystemPrompt}\n\n${sysParts.join('\n\n')}`
                    : sysParts.join('\n\n');
            }
            if (turnParts.length > 0) promptText = turnParts.join('\n\n');
        }
        return { promptText: promptText.trim(), effectiveSystemPrompt };
    }

    async _burstMachineARtx(prompt, systemPrompt, temperature, maxTokens, prebuiltMessages = null, signal = null, { tier = 'code' } = {}) {
        if (!this.rtxBurstEnabled || Date.now() < this._machineARtxCooldownUntil) return null;
        if (signal?.aborted) throw new Error('AbortError');

        const primeKey = String(this.primeApiKey || process.env.MAX_PRIME_API_KEY || '').trim();
        if (!primeKey) return null;

        let structuredMessages = [];
        if (Array.isArray(prebuiltMessages) && prebuiltMessages.length > 0) {
            structuredMessages = prebuiltMessages
                .map(m => ({
                    role: ['system', 'user', 'assistant'].includes(m?.role) ? m.role : 'user',
                    content: String(m?.content || '').trim()
                }))
                .filter(m => m.content.length > 0);
            const hasSystem = structuredMessages.some(m => m.role === 'system');
            if (systemPrompt && String(systemPrompt).trim() && !hasSystem) {
                structuredMessages.unshift({ role: 'system', content: String(systemPrompt).trim() });
            }
        } else {
            if (systemPrompt && String(systemPrompt).trim()) {
                structuredMessages.push({ role: 'system', content: String(systemPrompt).trim() });
            }
            const userText = String(prompt || '').trim();
            if (userText) structuredMessages.push({ role: 'user', content: userText });
        }
        if (structuredMessages.length === 0) return null;

        const totalChars = structuredMessages.reduce((sum, m) => sum + m.content.length, 0);
        const isLargeContext = totalChars > 10_000;
        const models = (tier === 'code' && !isLargeContext)
            ? ['qwen2.5-coder:14b-instruct-q4_K_M', 'qwen2.5-coder:14b', 'qwen3.5:9b']
            : ['qwen3.5:9b', 'qwen2.5-coder:14b-instruct-q4_K_M'];

        const startedAt = Date.now();
        const cappedMaxTokens = Math.max(128, Math.min(4096, Number(maxTokens) || 2048));
        const tempValue = Number.isFinite(temperature) ? temperature : 0.2;
        const rtxTimeoutMs = isLargeContext ? 75_000 : 45_000;

        for (const model of models) {
            if (signal?.aborted) throw new Error('AbortError');
            try {
                const timeoutSignal = AbortSignal.timeout(rtxTimeoutMs);
                const reqSignal = (signal && typeof AbortSignal.any === 'function')
                    ? AbortSignal.any([signal, timeoutSignal])
                    : (signal || timeoutSignal);

                const res = await this.fetchImpl(`${this.primeUrl}/api/command`, {
                    method: 'POST',
                    headers: {
                        'Content-Type': 'application/json',
                        'X-Api-Key': primeKey
                    },
                    body: JSON.stringify({
                        tool: 'ollama',
                        action_name: 'chat',
                        params: {
                            model,
                            messages: structuredMessages,
                            temperature: tempValue,
                            maxTokens: cappedMaxTokens
                        }
                    }),
                    signal: reqSignal
                });

                if (!res.ok) continue;
                const data = await res.json();
                if (data?.success === false) continue;
                const text = String(data?.text ?? data?.result?.text ?? data?.response ?? '').trim();
                if (text.length > 0) {
                    this._machineARtxCooldownUntil = 0;
                    return {
                        text,
                        metadata: {
                            model: data?.model || model,
                            tokens: data?.timing?.outputTokens || data?.tokens || 0,
                            latency: Date.now() - startedAt,
                            backend: 'machine_a_rtx_ollama'
                        }
                    };
                }
            } catch (err) {
                if (signal?.aborted || isAbortError(err)) throw err;
                // Network/timeout error reaching Machine A — stop trying additional models and cool down
                this._machineARtxCooldownUntil = Date.now() + 300_000;
                return null;
            }
        }

        this._machineARtxCooldownUntil = Date.now() + 300_000;
        return null;
    }

    async _tryPromoteLocalOllama() {
        if (!this.localFirst || this._smart.backend === 'ollama') return false;
        const now = Date.now();
        if (now - this._lastSmartOllamaProbeAt < 30_000) return false;
        this._lastSmartOllamaProbeAt = now;

        const models = await this._checkOllama().catch(() => null);
        if (!models || models.length === 0) return false;

        const smartModel = process.env.OLLAMA_MODEL_SMART || this.config.ollamaModelSmart || this._fast.ollamaModel;
        const codeModel  = process.env.OLLAMA_MODEL_CODE  || this.config.ollamaModelCode  || this._fast.ollamaModel;
        const fastBase   = this._fast.ollamaModel.split(':')[0].toLowerCase();
        const smartBase  = smartModel.split(':')[0].toLowerCase();

        if (!this._fast.ready && models.some(m => m.toLowerCase().includes(fastBase))) {
            this._fast.ready = true;
            this._fast.backend = 'ollama';
            this._fastDisabled = false;
            this._fastFailures = 0;
        }

        if (models.some(m => m.toLowerCase().includes(smartBase))) {
            this._smart.ready = true;
            this._smart.backend = 'ollama';
            this._smart.ollamaModel = smartModel;
            this._smart.ollamaCodeModel = codeModel;
            this._ready = true;
            console.log(`[Brain] 🔄 Auto-healed local-first Smart/Code tiers back to Ollama (${smartModel})`);
            return true;
        }
        return false;
    }

    get economics() {
        return this.max?.economics;
    }

    _cloudAllowed(origin = 'background') {
        if (origin !== 'interactive') return false;
        const role = String(this.max?.clusterRole || process.env.MAX_CLUSTER_ROLE || 'standalone').toLowerCase();
        if (role === 'worker' && process.env.MAX_WORKER_ALLOW_CLOUD !== 'true') return false;
        return !this.max?.economics?.isOverBudget?.();
    }

    _normalizeDeepSeekModel(model) {
        if (!model) return 'deepseek-flash';
        const m = String(model).trim().toLowerCase();
        if (m.includes('flash') || m.includes('4.1')) return 'deepseek-flash';
        if (m.includes('v4-pro') || m.includes('v4_pro') || m.includes('pro')) return 'deepseek-v4-pro';
        return model;
    }

    // ─── Initialize — probe all backends ─────────────────────────────────
    async initialize() {
        const ollamaModels = await this._checkOllama();

        // Fast tier — only mark ready if the specific model is actually pulled
        if (ollamaModels) {
            const modelName = this._fast.ollamaModel.split(':')[0].toLowerCase();
            const hasModel  = ollamaModels.some(m => m.toLowerCase().includes(modelName));
            if (hasModel) {
                this._fast.ready   = true;
                this._fast.backend = 'ollama';
                console.log(`[Brain] ⚡ Fast tier  — Ollama / ${this._fast.ollamaModel}`);
            } else {
                console.log(`[Brain] ⚠️  Fast tier  — Ollama running but model "${this._fast.ollamaModel}" not found (run: ollama pull ${this._fast.ollamaModel})`);
            }
        } else {
            console.log('[Brain] ⚠️  Fast tier  — Ollama not running (fast calls will use DeepSeek)');
        }

        // Smart tier — Local-First Ollama when enabled and available ($0 cost), else DeepSeek Cloud
        if (this.localFirst && ollamaModels) {
            const smartModel = process.env.OLLAMA_MODEL_SMART || this.config.ollamaModelSmart || this._fast.ollamaModel;
            const codeModel  = process.env.OLLAMA_MODEL_CODE  || this.config.ollamaModelCode  || this._fast.ollamaModel;
            const modelName  = smartModel.split(':')[0].toLowerCase();
            const hasModel   = ollamaModels.some(m => m.toLowerCase().includes(modelName));
            if (hasModel) {
                this._smart.ready = true;
                this._smart.backend = 'ollama';
                this._smart.ollamaModel = smartModel;
                this._smart.ollamaCodeModel = codeModel;
                console.log(`[Brain] 🧠 Smart tier — Local Ollama / ${smartModel} ($0.00)`);
            }
        }

        // Cloud fallback for smart tier if local not ready
        if (!this._smart.ready && this._validKey(this._smart.deepseekKey) && this._cloudAllowed()) {
            this._smart.ready   = true;
            this._smart.backend = 'deepseek';
            console.log(`[Brain] 🧠 Smart tier — DeepSeek / ${this._smart.deepseekModel}`);
        } else if (!this._smart.ready && this._validKey(this._smart.deepseekKey)) {
            this._smart.ready   = true;
            this._smart.backend = 'deepseek';
            console.log(`[Brain] 🧠 Smart tier — DeepSeek / ${this._smart.deepseekModel}`);
        }

        // Code tier status announcement
        if (!this.localFirst && this._validKey(this._smart.deepseekKey) && this._cloudAllowed('interactive')) {
            console.log(`[Brain] 💻 Code  tier — DeepSeek / ${this._smart.deepseekCodeModel} (Cloud Accelerated for Interactive / Local for Background)`);
        } else if (this._smart.backend === 'ollama' || this._fast.backend === 'ollama') {
            console.log(`[Brain] 💻 Code  tier — Local Ollama / ${this._smart.ollamaCodeModel || this._smart.ollamaModel || this._fast.ollamaModel} ($0.00)`);
        } else if (!this._smart.ready) {
            console.log('[Brain] ⚠️  Smart/Code tier — no API key or local model (add DEEPSEEK_API_KEY to config/api-keys.env)');
        }

        this._ready = this._fast.ready || this._smart.ready;

        if (!this._ready) {
            console.error('[Brain] ❌ No LLM backend found. Start Ollama or set an API key in config/api-keys.env');
        }

        // Warm up Ollama — loads the model into VRAM. Store the promise so _runFast
        // can await it on the first real call instead of racing a cold model.
        if (this._fast.ready && this._fast.backend === 'ollama') {
            this._warmupPromise = this._ollama(this._fast.ollamaModel, 'hi', '', 0, 1, 120_000)
                .then(() => { console.log(`[Brain] ⚡ Ollama warm-up complete — model in VRAM`); })
                .catch(() => {})
                .finally(() => { this._warmupPromise = null; });
        }
    }

    // ─── Core inference ───────────────────────────────────────────────────
    // tier: 'fast' | 'smart' | 'code' — code goes straight to DeepSeek, bypassing local Ollama
    // onToken: optional (token: string) => void callback for streaming output
    // messages: optional pre-built messages array for multi-turn conversation history
    async think(prompt, { systemPrompt = '', temperature = 0.7, maxTokens = 2048, tier = 'fast', onToken = null, messages = null, signal = null, allowSomaFallback = true, origin = 'background', source = null } = {}) {
        if (!this._ready) throw new Error('Brain not initialized — call initialize() first');
        if (source && ['discord', 'chat', 'cli', 'user', 'interactive'].includes(source) && origin === 'background') {
            origin = 'interactive';
        }

        // Hard token budget guard — prevents context overflow errors.
        // Rough estimate: 1 token ≈ 4 chars. Reserve maxTokens for completion.
        // If we're over budget, truncate prompt from the FRONT (drop oldest turns).
        const CONTEXT_LIMIT = 100_000;  // conservative ceiling across all backends
        const charBudget    = (CONTEXT_LIMIT - maxTokens) * 4;
        const sysLen        = systemPrompt.length;
        const promptBudget  = Math.max(charBudget - sysLen, 10_000);

        if (prompt.length > promptBudget) {
            const truncated = prompt.slice(-promptBudget);
            // Try to start at a clean turn boundary so we don't cut mid-sentence
            const boundary  = truncated.indexOf('\n\nUSER:');
            prompt = boundary > 0 ? truncated.slice(boundary) : truncated;
            console.warn(`[Brain] ✂️  Prompt truncated to fit context window (budget: ${Math.round(promptBudget / 1000)}K chars)`);
        }

        // Pragmatic model selection if urgency/complexity is provided
        if (tier === 'pragmatic' && this.economics) {
            const recommended = this.economics.recommendModel('task', { urgency: 0.5, complexity: 0.5 });
            if (recommended === 'ollama') tier = 'fast';
            else if (recommended === 'deepseek-reasoner') tier = 'code';
            else tier = 'smart';
        }

        // A spent coordinator and cloud-disabled worker continue locally.
        const econ = this.max?.economics;
        if (econ?.isOverBudget() && tier !== 'fast' && !this.localFirst) {
            const budget = econ.getBudgetStatus();
            console.warn(`[Brain] 💰 Daily budget cap reached ($${budget.used.toFixed(2)} / $${budget.cap.toFixed(2)}). Routing locally.`);
            tier = 'fast';
        }
        if (String(this.max?.clusterRole || '').toLowerCase() === 'worker' && process.env.MAX_WORKER_ALLOW_CLOUD !== 'true') {
            if (this._smart.backend !== 'ollama') {
                tier = 'fast';
            }
        }

        let result;
        if (tier === 'fast') {
            result = await this._runFast(prompt, systemPrompt, temperature, maxTokens, onToken, messages, signal);
        } else if (tier === 'code') {
            result = await this._runCode(prompt, systemPrompt, temperature, maxTokens, onToken, messages, signal, { allowSomaFallback, origin });
        } else {
            result = await this._runSmart(prompt, systemPrompt, temperature, maxTokens, onToken, messages, signal, { origin });
        }

        // Return object with text and performance metadata
        return result;
    }

    async thinkDiscord(prompt, messages, { signal, maxTokens = 384, quickReply = false } = {}) {
        // Priority 0: Burst Discord chats straight onto Machine A's RTX 5070 (qwen3.5:9b) via structured messages
        if (this.rtxBurstEnabled) {
            const rtxRes = await this._burstMachineARtx(
                prompt,
                '',
                0.45,
                Math.max(maxTokens, 384),
                messages,
                signal,
                { tier: 'smart' }
            );
            if (rtxRes?.text) return rtxRes;
        }

        const primary = this._smart.backend === 'ollama' ? this._smart.ollamaModel : this._fast.ollamaModel;
        const quick = this._fast.ollamaModel;
        const localUrl = process.env.MAX_DISCORD_OLLAMA_URL || this.ollamaUrl;
        const quickMessages = [messages[0], ...messages.slice(1).slice(-3)];
        const quickAnswer = (timeoutMs) => this._ollama(quick, prompt, '', 0.35, Math.min(maxTokens, 90), timeoutMs,
            null, quickMessages, signal, { contextTokens: 2048, localUrl });
        let lastErr = null;
        try {
            const result = quickReply || quick === primary
                ? await quickAnswer(20_000)
                : await this._ollama(primary, prompt, '', 0.4, maxTokens, 23_000, null, messages, signal, { contextTokens: 4096, localUrl });
            if (result?.text) return result;
            lastErr = new Error('The primary chat model returned an empty reply');
        } catch (err) {
            signal?.throwIfAborted();
            lastErr = err;
            if (!quickReply && quick !== primary) {
                console.warn('[Brain] Discord primary model failed, trying quick model:', err.message);
                try {
                    const qRes = await quickAnswer(18_000);
                    if (qRes?.text) return qRes;
                } catch (qErr) {
                    signal?.throwIfAborted();
                    lastErr = qErr;
                }
            }
        }

        if (!signal?.aborted && this._validKey(this._smart.deepseekKey) && this._cloudAllowed('interactive')) {
            try {
                console.warn('[Brain] Discord local Ollama unavailable/busy — failing over to DeepSeek');
                const dsRes = await this._deepseek(
                    prompt,
                    '',
                    0.4,
                    maxTokens,
                    this._smart.deepseekModel,
                    null,
                    messages,
                    25_000,
                    signal
                );
                if (dsRes?.text) return dsRes;
            } catch (dsErr) {
                signal?.throwIfAborted();
                console.warn('[Brain] Discord DeepSeek failover failed:', dsErr.message);
                lastErr = dsErr;
            }
        }

        throw lastErr || new Error('All Discord response backends failed');
    }

    // ─── Fast tier execution — Ollama only, falls back to DeepSeek ───────
    async _runFast(prompt, systemPrompt, temperature, maxTokens, onToken = null, messages = null, signal = null) {
        // Auto-heal cooldown: reset disabled flag to allow recovery after sleep/wake or temporary glitch
        if (this._fastDisabled && (Date.now() - (this._lastFastDisableTime || 0) > 30_000)) {
            this._fastDisabled = false;
            this._fastFailures = 0;
            console.log('[Brain] 🔄 Attempting Ollama auto-recovery after cooldown...');
        }
        // If fast tier is not marked ready, opportunistically check if Ollama is running
        if (!this._fast.ready && !this._fastDisabled) {
            const models = await this._checkOllama();
            if (models) {
                const modelName = this._fast.ollamaModel.split(':')[0].toLowerCase();
                const hasModel = models.some(m => m.toLowerCase().includes(modelName));
                if (hasModel) {
                    this._fast.ready = true;
                    this._fast.backend = 'ollama';
                    this._ready = true;
                    await this._tryPromoteLocalOllama();
                }
            }
        }
        if (this._fast.ready && this._fast.backend === 'ollama' && !this._fastDisabled) {
            // If warmup is still in progress, wait for it so we don't race a cold model
            if (this._warmupPromise) await this._warmupPromise;
            try {
                const res = await this._ollama(this._fast.ollamaModel, prompt, systemPrompt, temperature, maxTokens, this.fastTimeout, onToken, messages || null, signal);
                this._fastFailures = 0; // Reset failures on successful call
                return res;
            } catch (err) {
                if (signal?.aborted || isAbortError(err)) {
                    // User/agent cancellation is not an Ollama health failure.
                    throw err;
                }
                this._fastFailures++;
                if (this._fastFailures >= 3) {
                    this._fastDisabled = true;
                    this._lastFastDisableTime = Date.now();
                    console.warn(`[Brain] ⚡ Fast tier paused for 30s — Ollama unresponsive (using DeepSeek for fast calls)`);
                } else {
                    console.warn(`[Brain] Fast tier (Ollama) error: ${err.message} — falling back to DeepSeek`);
                }
            }
        }
        // If DeepSeek 402 is active or cloud is not allowed, try SOMA or any available Ollama model
        if (!this._cloudAllowed() || (this._deepseek402Until && Date.now() <= this._deepseek402Until)) {
            if (this.max?.soma?.available) {
                try {
                    const { promptText, effectiveSystemPrompt } = this._flattenMessagesForPrompt(prompt, systemPrompt, messages);
                    if (promptText) {
                        const somaResp = await this.max.soma.think(promptText, { systemPrompt: effectiveSystemPrompt, temperature, maxTokens, timeout: this.fastTimeout });
                        if (somaResp?.text) {
                            return { text: somaResp.text, metadata: { model: somaResp.model || 'SOMA-LOGOS', latency: somaResp.latency || 0, backend: 'SOMA' } };
                        }
                    }
                } catch {}
            }
            const fallbackModels = await this._checkOllama();
            if (fallbackModels && fallbackModels.length > 0) {
                const chosen = fallbackModels.find(m => m.includes('coder') || m.includes('gemma') || m.includes('qwen')) || fallbackModels[0];
                return this._ollama(chosen, prompt, systemPrompt, temperature, maxTokens, this.fastTimeout, onToken, messages, signal);
            }
            const reason = (this._deepseek402Until && Date.now() <= this._deepseek402Until)
                ? 'DeepSeek cloud has insufficient balance (HTTP 402) and local model is unreachable'
                : 'cloud fallback is disabled';
            return { text: `[Local model unavailable; ${reason}]`, metadata: { model: 'cloud_blocked', tokens: 0, latency: 0, backend: 'none' } };
        }
        // Ollama down/disabled — call cloud directly so a failed smart tier
        // cannot recurse back into fast forever.
        if (!this._validKey(this._smart.deepseekKey)) {
            throw new Error('Fast model unavailable and no DeepSeek key is configured');
        }
        return this._deepseek(prompt, systemPrompt, temperature, Math.min(maxTokens, 1024), this._smart.deepseekModel, onToken, messages, this.smartTimeout, signal);
    }

    // ─── Code tier — Machine A RTX 5070 14B burst, DeepSeek, SOMA, or local code model ──
    async _runCode(prompt, systemPrompt, temperature, maxTokens, onToken = null, messages = null, signal = null, { allowSomaFallback = true, origin = 'background' } = {}) {
        await this._tryPromoteLocalOllama();
        if (!onToken && this.rtxBurstEnabled) {
            const rtxRes = await this._burstMachineARtx(prompt, systemPrompt, temperature, maxTokens, messages, signal, { tier: 'code' });
            if (rtxRes) return rtxRes;
        }
        // A local-first worker must use its selected coder before asking a peer.
        // Skip heavy local coders (>3B, e.g. max-coder:v3) when RTX burst is enabled on 4GB VRAM hosts.
        const boundedCodeTimeout = Math.min(this.codeTimeout, 35_000);
        const selectedLocalCodeModel = this._smart.ollamaCodeModel || this._smart.ollamaModel || this._fast.ollamaModel;
        const isCompactLocalCodeModel = /(?:^|[:\-_])(?:0\.5b|1b|1\.5b|2b|3b)\b/i.test(String(selectedLocalCodeModel || ''));
        const allowHeavyLocalCode = !this.rtxBurstEnabled || isCompactLocalCodeModel;
        let localAttempted = false;
        if (this.localFirst && this._smart.backend === 'ollama' && allowHeavyLocalCode && Date.now() >= this._localCodeCooldownUntil) {
            localAttempted = true;
            try {
                const res = await this._ollama(selectedLocalCodeModel, prompt, systemPrompt, temperature, maxTokens, boundedCodeTimeout, onToken, messages, signal);
                this._localCodeCooldownUntil = 0;
                return res;
            } catch (err) {
                if (signal?.aborted || isAbortError(err)) throw err;
                this._localCodeCooldownUntil = Date.now() + 300_000;
                console.warn(`[Brain] Local-first coder unavailable: ${err.message} — cooling down 5m and trying permitted fallbacks`);
            }
        }
        // Priority 1: Cloud DeepSeek (if API key present, cloud allowed, and not localFirst)
        if (!this.localFirst && this._cloudAllowed(origin) && this._validKey(this._smart.deepseekKey) && (!this._deepseek402Until || Date.now() > this._deepseek402Until)) {
            try {
                return await this._deepseek(prompt, systemPrompt, temperature, maxTokens, this._smart.deepseekCodeModel, onToken, messages, boundedCodeTimeout, signal);
            } catch (err) {
                if (err.message && err.message.includes('402')) {
                    this._deepseek402Until = Date.now() + 300_000;
                    console.warn(`[Brain] ⚠️ DeepSeek API returned HTTP 402 (Insufficient Balance). Pausing cloud calls for 5m. Falling back to SOMA/local.`);
                } else {
                    console.warn(`[Brain] Code tier DeepSeek error: ${err.message} — trying SOMA QuadBrain`);
                }
            }
        }

        // Priority 2: SOMA QuadBrain on Machine A (via SomaBridge over LAN)
        if (allowSomaFallback && this.max?.soma?.available) {
            try {
                const { promptText, effectiveSystemPrompt } = this._flattenMessagesForPrompt(prompt, systemPrompt, messages);
                if (promptText) {
                    const somaResp = await this.max.soma.think(promptText, {
                        systemPrompt: effectiveSystemPrompt,
                        temperature,
                        maxTokens,
                        timeout: Math.min(this.codeTimeout, 25_000)
                    });
                    if (somaResp?.text) {
                        const somaModelName = String(somaResp.model || somaResp.metadata?.model || '');
                        // Never accept a tiny 1B general chat model for code/tool-calling turns
                        if (!/(?:^|[:\-_])(?:0\.5b|1b)\b/i.test(somaModelName)) {
                            return {
                                text: somaResp.text,
                                metadata: {
                                    model: somaModelName || 'SOMA-LOGOS',
                                    latency: somaResp.latency || 0,
                                    backend: 'SOMA'
                                }
                            };
                        }
                    }
                }
            } catch (err) {
                console.warn(`[Brain] Code tier SOMA bridge error: ${err.message} — falling back to local model`);
            }
        }

        // Priority 3: Local Ollama code model (active if configured or if cloud/SOMA unavailable)
        if (!localAttempted && allowHeavyLocalCode && Date.now() >= this._localCodeCooldownUntil && (this._smart.backend === 'ollama' || this._fast.ready || this._fast.backend === 'ollama' || (this._deepseek402Until && Date.now() <= this._deepseek402Until))) {
            const model = this._smart.ollamaCodeModel || this._smart.ollamaModel || this._fast.ollamaModel;
            try {
                const res = await this._ollama(model, prompt, systemPrompt, temperature, maxTokens, boundedCodeTimeout, onToken, messages, signal);
                this._localCodeCooldownUntil = 0;
                return res;
            } catch (err) {
                if (signal?.aborted || isAbortError(err)) throw err;
                this._localCodeCooldownUntil = Date.now() + 300_000;
                console.warn(`[Brain] Local Ollama code model error: ${err.message} — cooling down 5m and falling back to fast tier`);
            }
        }

        // Priority 4: Fast tier fallback
        if (!allowSomaFallback) throw new Error('Independent code backend unavailable; SOMA callbacks are prohibited for worker proposals');
        return this._runFast(prompt, systemPrompt, temperature, Math.min(maxTokens, 1024), onToken, messages, signal);
    }

    // ─── Smart tier execution — Machine A RTX 5070 burst + MAX-owned providers ─
    async _runSmart(prompt, systemPrompt, temperature, maxTokens, onToken = null, messages = null, signal = null, { origin = 'background' } = {}) {
        await this._tryPromoteLocalOllama();
        // Count both prompt and prebuilt messages so multi-turn /api/execute calls don't bypass the RTX burst!
        const totalChars = String(prompt || '').length
            + (Array.isArray(messages) ? messages.reduce((sum, m) => sum + String(m?.content || '').length, 0) : 0);
        // Foreground user tasks or heavy prompts (>=900 chars) burst straight onto Machine A's 12GB RTX 5070
        if (!onToken && this.rtxBurstEnabled && (origin === 'user' || totalChars >= 900)) {
            const rtxRes = await this._burstMachineARtx(prompt, systemPrompt, temperature, maxTokens, messages, signal, { tier: 'smart' });
            if (rtxRes) return rtxRes;
        }
        if (this._smart.backend === 'ollama') {
            if (Date.now() < this._localSmartCooldownUntil) {
                return this._runFast(prompt, systemPrompt, temperature, Math.min(maxTokens, 1024), onToken, messages, signal);
            }
            const model = this._smart.ollamaModel || this._fast.ollamaModel;
            const localCapMs = this.rtxBurstEnabled ? Math.min(this.smartTimeout, 30_000) : this.smartTimeout;
            try {
                const res = await this._ollama(model, prompt, systemPrompt, temperature, maxTokens, localCapMs, onToken, messages, signal);
                this._localSmartCooldownUntil = 0;
                return res;
            } catch (err) {
                if (signal?.aborted || isAbortError(err)) throw err;
                this._localSmartCooldownUntil = Date.now() + 300_000;
                console.warn(`[Brain] Local smart Ollama error (${err.message}) — cooling down 5m and trying RTX 5070 burst / fast fallback`);
                if (!onToken && this.rtxBurstEnabled) {
                    const rtxRes = await this._burstMachineARtx(prompt, systemPrompt, temperature, maxTokens, messages, signal, { tier: 'smart' });
                    if (rtxRes) return rtxRes;
                }
                return this._runFast(prompt, systemPrompt, temperature, Math.min(maxTokens, 1024), onToken, messages, signal);
            }
        }

        const econ = this.max?.economics;
        if (!this._cloudAllowed(origin)) {
            console.warn(`[Brain] 💰 Cloud smart tier unavailable — routing to local fast model`);
            return this._runFast(prompt, systemPrompt, temperature, maxTokens, onToken, messages, signal);
        }

        if (this._validKey(this._smart.deepseekKey) && (!this._deepseek402Until || Date.now() > this._deepseek402Until)) {
            try {
                return await this._deepseek(prompt, systemPrompt, temperature, maxTokens, null, onToken, messages, this.smartTimeout, signal);
            } catch (err) {
                if (err.message && err.message.includes('402')) {
                    this._deepseek402Until = Date.now() + 300_000;
                    console.warn(`[Brain] ⚠️ DeepSeek API returned HTTP 402 (Insufficient Balance). Pausing cloud calls for 5m. Falling back to SOMA/local.`);
                } else {
                    console.warn(`[Brain] Smart tier DeepSeek error: ${err.message} — trying SOMA QuadBrain`);
                }
            }
        }

        // SOMA QuadBrain on Machine A fallback
        if (this.max?.soma?.available) {
            try {
                const { promptText, effectiveSystemPrompt } = this._flattenMessagesForPrompt(prompt, systemPrompt, messages);
                if (promptText) {
                    const somaResp = await this.max.soma.think(promptText, {
                        systemPrompt: effectiveSystemPrompt,
                        temperature,
                        maxTokens,
                        timeout: this.smartTimeout
                    });
                    if (somaResp?.text) {
                        const somaModelName = String(somaResp.model || somaResp.metadata?.model || '');
                        // Never accept a tiny 1B general chat model for code/tool-calling turns
                        if (!/(?:^|[:\-_])(?:0\.5b|1b)\b/i.test(somaModelName)) {
                            return {
                                text: somaResp.text,
                                metadata: {
                                    model: somaModelName || 'SOMA-LOGOS',
                                    latency: somaResp.latency || 0,
                                    backend: 'SOMA'
                                }
                            };
                        }
                    }
                }
            } catch (err) {
                console.warn(`[Brain] Smart tier SOMA bridge error: ${err.message}`);
            }
        }

        // Priority 2.5: If DeepSeek failed or 402, try local Ollama before fast fallback
        if (this._fast.ready || this._fast.backend === 'ollama' || (this._deepseek402Until && Date.now() <= this._deepseek402Until)) {
            const model = this._smart.ollamaModel || this._fast.ollamaModel;
            try {
                return await this._ollama(model, prompt, systemPrompt, temperature, maxTokens, this.smartTimeout, onToken, messages, signal);
            } catch (err) {
                console.warn(`[Brain] Local Ollama smart model error: ${err.message} — falling back to fast tier`);
            }
        }

        return this._runFast(prompt, systemPrompt, temperature, Math.min(maxTokens, 1024), onToken, messages, signal);
    }

    // ─── Backend implementations ──────────────────────────────────────────
    async _deepseek(prompt, systemPrompt, temperature, maxTokens, modelOverride = null, onToken = null, messages = null, timeoutMs = null, signal = null) {
        const start = Date.now();
        // Use pre-built messages array (multi-turn history) if provided, else build single-turn
        if (!messages) {
            messages = [];
            if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
            messages.push({ role: 'user', content: prompt });
        }

        const model = this._normalizeDeepSeekModel(modelOverride || this._smart.deepseekModel);
        const useStream = !!onToken;
        const econ = this.max?.economics;
        const estimatedInputTokens = Math.ceil(JSON.stringify(messages).length / 4);
        const reservationId = econ?.reserveUsage?.(model, estimatedInputTokens, maxTokens) ?? null;
        if (econ?.reserveUsage && !reservationId) {
            throw new Error('Cloud budget reservation denied');
        }
        let reservationSettled = false;

        try {
            // Combine timeout with user signal if provided
            const fetchSignal = (signal && typeof AbortSignal.any === 'function')
                ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs || this.timeout)])
                : (signal || AbortSignal.timeout(timeoutMs || this.timeout));

            const res = await fetch(`${this._smart.deepseekUrl}/chat/completions`, {
            method:  'POST',
            headers: {
                'Content-Type':  'application/json',
                'Authorization': `Bearer ${this._smart.deepseekKey}`
            },
            body: JSON.stringify({
                model,
                messages,
                temperature,
                max_tokens: maxTokens,
                stream: useStream,
                ...(this.config.deepseekThinking === 'disabled' ? { thinking: { type: 'disabled' } } : {})
            }),
            signal: fetchSignal
        });

            if (!res.ok) {
                const err = await res.text();
                throw new Error(`DeepSeek ${res.status}: ${err}`);
            }

        if (useStream) {
            // SSE streaming — fire onToken per chunk, return full text when done
            let fullText = '';
            let totalTokens = 0;
            const decoder = new TextDecoder();
            let partial = '';  // carry-over for chunks split across SSE boundaries

            try {
                for await (const chunk of res.body) {
                    if (signal?.aborted) throw new Error('AbortError');
                    partial += decoder.decode(chunk, { stream: true });
                    const lines = partial.split('\n');
                    // Keep the last (potentially incomplete) line as carry-over
                    partial = lines.pop();

                    for (const line of lines) {
                        if (!line.startsWith('data: ')) continue;
                        const raw = line.slice(6).trim();
                        if (raw === '[DONE]') continue;
                        try {
                            const parsed = JSON.parse(raw);
                            const token = parsed.choices?.[0]?.delta?.content;
                            if (token) {
                                fullText += token;
                                onToken(token);
                            }
                            if (parsed.usage) totalTokens = parsed.usage.total_tokens || 0;
                        } catch { /* partial JSON chunk — skip */ }
                    }
                }
            } catch (err) {
                if (err.name === 'AbortError' || err.message === 'AbortError') throw err; // rethrow timeout/cancel
                console.warn(`[Brain] ⚠️ Stream interrupted: ${err.message}. Returning partial response.`);
            }

            const result = {
                text: fullText.trim(),
                metadata: {
                    model,
                    tokens:  totalTokens,
                    latency: Date.now() - start,
                    backend: 'deepseek'
                }
            };
            if (econ && typeof econ.recordUsage === 'function') {
                econ.recordUsage(model, prompt.length / 4, totalTokens, reservationId);
                reservationSettled = true;
            }
            return result;
        }

        // Non-streaming path
        const data = await res.json();
        const usage = data.usage || { prompt_tokens: prompt.length / 4, completion_tokens: 0 };
        if (econ && typeof econ.recordUsage === 'function') {
            econ.recordUsage(model, usage.prompt_tokens, usage.completion_tokens, reservationId);
            reservationSettled = true;
        }
        return {
            text: data.choices?.[0]?.message?.content?.trim() || '',
            metadata: {
                model:   data.model,
                tokens:  data.usage?.total_tokens || 0,
                latency: Date.now() - start,
                backend: 'deepseek',
                finishReason: data.choices?.[0]?.finish_reason || null,
                promptTokens: usage.prompt_tokens,
                completionTokens: usage.completion_tokens
            }
            };
        } finally {
            if (!reservationSettled && reservationId) econ?.releaseReservation?.(reservationId);
        }
    }

    async _ollama(model, prompt, systemPrompt, temperature, maxTokens, timeoutMs = null, onToken = null, prebuiltMessages = null, signal = null, { contextTokens = 8192, localUrl = this.ollamaUrl } = {}) {
        const start = Date.now();
        if (signal?.aborted) throw new Error('AbortError');

        let messages;
        if (prebuiltMessages) {
            messages = prebuiltMessages;
        } else {
            messages = [];
            if (systemPrompt) messages.push({ role: 'system', content: systemPrompt });
            const turns = prompt.split(/\n\n(?=USER:|MAX:)/);
            for (const turn of turns) {
                if (turn.startsWith('USER:')) messages.push({ role: 'user', content: turn.slice(5).trim() });
                else if (turn.startsWith('MAX:')) messages.push({ role: 'assistant', content: turn.slice(4).trim() });
                else if (turn.trim()) messages.push({ role: 'user', content: turn.trim() });
            }
        }
        const useStream = !!onToken;
        const isCompactLocalModel = /(?:^|[:\-_])(?:0\.5b|1b|1\.5b|2b|3b)\b/i.test(String(model || ''));
        const configuredCtx = Number.parseInt(process.env.MAX_OLLAMA_NUM_CTX, 10);
        const effectiveCtx = Number.isFinite(configuredCtx) && configuredCtx >= 2048
            ? configuredCtx
            : Math.min(contextTokens, 4096);
        const answerReserve = Math.min(Number(maxTokens) || 0, Math.floor(effectiveCtx * 0.4));
        const promptBudget = Math.max(1024, effectiveCtx - answerReserve - 256);
        const fit = fitMessages(messages, promptBudget);
        if (fit.fitted) {
            messages = fit.messages;
            console.warn(`[Brain] Ollama prompt fitted to num_ctx ${effectiveCtx} (estimate ${fit.estimate} of ${promptBudget} tokens)`);
        }
        if (fit.estimate > promptBudget) {
            console.warn(`[Brain] Ollama prompt (~${fit.estimate} tokens) may still exceed num_ctx ${effectiveCtx}; Ollama will drop its first tokens`);
        }
        const body = {
            model,
            messages,
            stream:  useStream,
            keep_alive: isCompactLocalModel ? '5m' : 0,
            options: {
                temperature,
                num_predict: maxTokens,
                num_ctx: effectiveCtx,
                repeat_penalty: 1.15,
                top_p: 0.9
            }
        };

        const abortController = new AbortController();
        let timeoutFired = false;
        let externalAbort = false;
        const timeoutId = setTimeout(() => {
            timeoutFired = true;
            abortController.abort();
        }, timeoutMs || this.timeout);
        const onExternalAbort = () => {
            externalAbort = true;
            abortController.abort();
        };
        if (signal) signal.addEventListener('abort', onExternalAbort, { once: true });

        let res, data;
        try {
            res = await fetch(`${localUrl}/api/chat`, {
                method:  'POST',
                headers: { 'Content-Type': 'application/json' },
                body:    JSON.stringify(body),
                signal:  abortController.signal
            });
            if (!res.ok) throw new Error(`Ollama ${res.status}`);
            if (!useStream) data = await res.json();
        } catch (err) {
            if (externalAbort || signal?.aborted) throw new Error('AbortError');
            if (timeoutFired) throw new Error(`Ollama timed out after ${timeoutMs || this.timeout}ms`);
            throw err;
        } finally {
            clearTimeout(timeoutId);
            if (signal) signal.removeEventListener('abort', onExternalAbort);
        }

        let fullText = '';
        let promptTokens = 0, evalTokens = 0;

        if (useStream) {
            const decoder = new TextDecoder();
            let partial = '';
            for await (const chunk of res.body) {
                if (signal?.aborted) throw new Error('AbortError');
                partial += decoder.decode(chunk, { stream: true });
                const lines = partial.split('\n');
                partial = lines.pop();
                for (const line of lines) {
                    if (!line.trim()) continue;
                    try {
                        const json = JSON.parse(line);
                        const token = json.message?.content || '';
                        if (token) { fullText += token; onToken(token); }
                        if (json.done) {
                            promptTokens = json.prompt_eval_count || 0;
                            evalTokens   = json.eval_count || 0;
                        }
                    } catch { /* partial JSON — skip */ }
                }
            }
        } else {
            fullText     = data.message?.content?.trim() || '';
            promptTokens = data.prompt_eval_count || 0;
            evalTokens   = data.eval_count || 0;
        }

        const econ = this.max?.economics;
        if (econ && typeof econ.recordUsage === 'function') {
            econ.recordUsage('ollama', promptTokens, evalTokens);
        }

        return {
            text: fullText.trim(),
            metadata: { model, tokens: evalTokens, latency: Date.now() - start, backend: 'ollama', finishReason: data?.done_reason }
        };
    }


    // ─── Helpers ──────────────────────────────────────────────────────────
    // Returns array of model name strings if Ollama is reachable, null otherwise.
    // Auto-discovers active local Ollama endpoint (e.g. Discord Ollama sidecar on :11435 vs :11434).
    async _checkOllama() {
        const candidates = [...new Set([
            this.ollamaUrl,
            process.env.MAX_DISCORD_OLLAMA_URL,
            'http://127.0.0.1:11435',
            'http://127.0.0.1:11434'
        ].filter(Boolean))];

        for (const baseUrl of candidates) {
            try {
                const res = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(3000) });
                if (!res.ok) continue;
                const data = await res.json();
                const models = (data.models || []).map(m => m.name || m.model || '').filter(Boolean);
                if (models.length > 0 || baseUrl === this.ollamaUrl) {
                    this.ollamaUrl = baseUrl;
                    return models;
                }
            } catch {
                // try next candidate
            }
        }
        return null;
    }

    _validKey(key) {
        return key && key.length > 10 && !key.includes('your-') && !key.includes('here');
    }

    getStatus() {
        const hasDeepSeek = !this.localFirst && this._validKey(this._smart.deepseekKey) && this._cloudAllowed('interactive')
            && (!this._deepseek402Until || Date.now() > this._deepseek402Until);
        const codeBackend = hasDeepSeek ? 'deepseek' : (this._smart.backend || this._fast.backend);
        const codeModel   = hasDeepSeek ? this._smart.deepseekCodeModel : (this._smart.ollamaCodeModel || this._smart.ollamaModel || this._fast.ollamaModel);
        const smartModel  = this._smart.backend === 'ollama' ? (this._smart.ollamaModel || this._fast.ollamaModel) : this._smart.deepseekModel;
        return {
            ready: this._ready,
            routingPolicy: { version: 'foreground-intensive-local-background-v1', background: 'local_only',
                heartbeat: 'local_only', casual: 'local_only', intensive: this.localFirst ? 'local_then_peer' : 'deepseek_then_local', workerLocalFirst: this.localFirst },
            fast:  { backend: this._fast.backend,  model: this._fast.ollamaModel, ready: this._fast.ready },
            smart: { backend: this._smart.backend, model: smartModel,             ready: this._smart.ready },
            code:  { backend: codeBackend,         model: codeModel,              ready: hasDeepSeek || this._smart.ready },
        };
    }
}
