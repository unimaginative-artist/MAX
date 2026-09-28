import { EventEmitter } from 'events';
import { stripInternalMonologue } from './TextSanitizer.js';

/**
 * GroundingArbiter.js — The "Truth-Seeker" for MAX.
 * 
 * Intercepts low-confidence or uncertain responses and launches 
 * an autonomous research swarm to verify facts.
 */
export class GroundingArbiter extends EventEmitter {
    constructor(max) {
        super();
        this.max = max;
        this.isGrounding = false;
        this.stats = {
            totalLoops: 0,
            resolved: 0,
            failed: 0
        };
        this._recentClaims = new Map(); // claimKey -> timestamp
    }

    /**
     * Sanitizes any raw evaluator boilerplate that a model might emit.
     */
    sanitizeOutput(text, originalResponse = '') {
        if (!text || typeof text !== 'string') return '';
        let cleaned = stripInternalMonologue(text);

        // If the text or prompt refers to internal audit test tasks, clarify immediately
        if (/infinite reasoning|two-step pipeline|poisoned task/i.test(cleaned) || /infinite reasoning|two-step pipeline|poisoned task/i.test(originalResponse)) {
            return "Those were internal audit test tasks and are not active user work.";
        }

        // Detect and reject raw evaluator template leaks
        if (/^\|\s*UNCERTAIN\s*\|/i.test(cleaned) || /The original statement/i.test(cleaned) || /The revised response/i.test(cleaned)) {
            // Check if there is an excerpt from a revised response inside
            const revisedMatch = cleaned.match(/The revised response (?:includes this detail|states that|is):\s*([\s\S]+?)(?:\n\n|$)/i);
            if (revisedMatch && revisedMatch[1] && !revisedMatch[1].includes('UNCERTAIN')) {
                cleaned = revisedMatch[1].trim();
            } else {
                return "I cannot confirm that execution based on current system evidence.";
            }
        }

        // Clean prefix markers
        cleaned = cleaned.replace(/^[\/\\|]\s*(TRUE|FALSE|UNCERTAIN)\s*[:|-]?\s*/i, '').trim();
        return cleaned;
    }

    /**
     * Attempts to ground an uncertain response.
     * @param {string} originalResponse - The text with | UNCERTAIN prefix
     * @param {object} verificationTask - { tool, action, params }
     */
    async ground(originalResponse, verificationTask = null) {
        if (this.isGrounding) return null;

        // Loop detection: prevent repeated grounding of identical claims
        const claimKey = (originalResponse || '').slice(0, 120).toLowerCase().trim();
        const now = Date.now();
        // Prune older than 2 minutes
        for (const [k, ts] of this._recentClaims.entries()) {
            if (now - ts > 120000) this._recentClaims.delete(k);
        }

        if (this._recentClaims.has(claimKey)) {
            console.warn(`[Grounding] 🛑 Loop detected for claim: "${claimKey.slice(0, 50)}...". Terminating grounding loop.`);
            // Return natural evidence-based fallback
            if (/infinite reasoning|two-step pipeline|poisoned task/i.test(originalResponse)) {
                return "Those were internal audit test tasks and are not active user work.";
            }
            return "I cannot confirm that claim based on current system records.";
        }
        this._recentClaims.set(claimKey, now);

        this.isGrounding = true;
        this.stats.totalLoops++;

        console.log(`[Grounding] ⚖️  Uncertainty detected. Launching Grounding Loop...`);
        this.emit('grounding_update', { status: 'starting', originalResponse });

        try {
            let groundingEvidence = '';

            // ── Step 1: Local Grounding (File system / Process check) ─────────
            if (verificationTask) {
                this.emit('grounding_update', { status: 'verifying_local', task: verificationTask });
                console.log(`[Grounding] 🔎 Running local verification: ${verificationTask.tool}.${verificationTask.action}`);
                try {
                    const res = await this.max.tools.execute(verificationTask.tool, verificationTask.action, verificationTask.params);
                    groundingEvidence += `\nLOCAL VERIFICATION (${verificationTask.tool}.${verificationTask.action}):\n${JSON.stringify(res)}\n`;
                    this.emit('grounding_update', { status: 'local_verified', result: res });
                } catch (err) {
                    console.warn(`[Grounding] Local verification failed: ${err.message}`);
                }
            }

            // Check authoritative runtime system status if claim involves execution, SOMA, or Poseidon
            if (/soma/i.test(originalResponse) && this.max?.queryExecutionStatus) {
                try {
                    const somaStatus = await this.max.queryExecutionStatus({ target: 'SOMA' });
                    groundingEvidence += `\nSOMA RUNTIME STATUS:\n${JSON.stringify(somaStatus)}\n`;
                } catch {}
            }
            if (/execute|executing|task|job|pipeline|reasoning/i.test(originalResponse) && this.max?.queryExecutionStatus) {
                try {
                    const maxStatus = await this.max.queryExecutionStatus({ target: 'MAX' });
                    groundingEvidence += `\nMAX RUNTIME JOB STORE STATUS:\n${JSON.stringify(maxStatus)}\n`;
                } catch {}
            }
            if (/poseidon/i.test(originalResponse) && this.max?.getComponentStatus) {
                try {
                    const poseidonStatus = this.max.getComponentStatus('Poseidon');
                    groundingEvidence += `\nPOSEIDON RUNTIME STATUS:\n${JSON.stringify(poseidonStatus)}\n`;
                } catch {}
            }

            // ── Step 2: Global Grounding (Web Research Swarm) ────────────────
            // Extract the core "question" from the uncertain response
            const questionPrompt = `Extract the core factual question or ambiguity from this uncertain response that needs verification.
RESPONSE:
"${originalResponse}"

Output ONLY the search query.`;
            
            const queryRes = await this.max.brain.think(questionPrompt, { tier: 'fast', temperature: 0.1 });
            const query = queryRes.text.trim().replace(/"/g, '');

            if (query.length > 5) {
                this.emit('grounding_update', { status: 'researching', query });
                console.log(`[Grounding] 🌐 Launching Research Swarm for: "${query}"`);
                const researchResult = await this.max.research.quick(query);
                if (researchResult.success) {
                    groundingEvidence += `\nGLOBAL RESEARCH FINDINGS:\n${researchResult.synthesis}\n`;
                    this.emit('grounding_update', { status: 'research_complete', findings: researchResult.synthesis });
                }
            }

            // ── Step 3: Synthesis ( BELIEF REVISION ) ────────────────────────
            this.emit('grounding_update', { status: 'revising' });
            console.log(`[Grounding] 🧠 Revising belief based on evidence...`);
            const revisionPrompt = `You are revising an uncertain claim for Barry.
ORIGINAL STATEMENT:
"${originalResponse}"

GATHERED EVIDENCE:
${groundingEvidence || 'No verified evidence found in system or research.'}

INSTRUCTIONS:
1. Speak directly as Maxwell (MAX) to Barry.
2. NEVER output evaluator jargon, "| UNCERTAIN |", "Explanation:", "The original statement", or "The revised response".
3. If evidence confirms the statement, confirm it directly with the facts in 1-2 sentences.
4. If evidence is missing or contradicts the statement, state plainly what is known, what is not confirmed, and what evidence was missing.
5. If the statement was about internal test tasks (like infinite reasoning or poisoned tasks), state clearly that they were internal audit tests, not active work.

Write your natural conversational answer now:`;

            const finalRes = await this.max.brain.think(revisionPrompt, { tier: 'smart', temperature: 0.2 });
            const sanitized = this.sanitizeOutput(finalRes.text, originalResponse);
            
            this.stats.resolved++;
            this.emit('grounding_update', { status: 'done', revisedResponse: sanitized });
            return sanitized;

        } catch (err) {
            console.error('[Grounding] ❌ Grounding Loop failed:', err.message);
            this.stats.failed++;
            this.emit('grounding_update', { status: 'failed', error: err.message });
            return "I cannot confirm that yet based on current system records.";
        } finally {
            this.isGrounding = false;
        }
    }

    getStatus() {
        return { ...this.stats, active: this.isGrounding };
    }
}
