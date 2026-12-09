// ═══════════════════════════════════════════════════════════════════════════
// TriBrainConsensus.js — Multi-Agent Debate & Consensus Engine
// Orchestrates 3-way debate (Architect vs Security Breaker vs Maintainer)
// before executing high-impact code changes or system operations.
//
// Fails closed: no brain, a failed reviewer call, or a reply without a valid
// SCORE in [0, 1] means the action is NOT approved. A missing review is never
// counted as a passing one.
// ═══════════════════════════════════════════════════════════════════════════

export class TriBrainConsensus {
    constructor(brain, config = {}) {
        this.brain = brain;
        this.threshold = config.threshold || 0.75;
    }

    /**
     * Evaluate a proposed action via 3-way consensus debate.
     * action: { type: 'code_edit' | 'shell_cmd', target: string, proposal: string }
     */
    async evaluate(action) {
        console.log(`[TriBrainConsensus] ⚖️  Initiating 3-party debate for: ${action.type} (${action.target})`);

        if (!this.brain) {
            // No reviewers available: nothing was reviewed, so nothing is approved.
            return { approved: false, score: null, consensus: 'Brain unattached — not reviewed, rejected' };
        }

        const architectPrompt = `You are the Lead Architect. Evaluate this proposed ${action.type} for structural clean architecture and project fit.\nTarget: ${action.target}\nProposal: ${action.proposal}\nRate approval from 0.0 to 1.0. Format response: SCORE: <number> | REASON: <text>`;
        
        const securityPrompt = `You are the Security Breaker. Attack this proposed ${action.type} for command injection, hardcoded credentials, and safety risks.\nTarget: ${action.target}\nProposal: ${action.proposal}\nRate safety score from 0.0 to 1.0. Format response: SCORE: <number> | REASON: <text>`;

        const maintainerPrompt = `You are the Senior Maintainer. Evaluate this proposed ${action.type} for regression risks, testability, and code clarity.\nTarget: ${action.target}\nProposal: ${action.proposal}\nRate approval from 0.0 to 1.0. Format response: SCORE: <number> | REASON: <text>`;

        try {
            const [archRes, secRes, maintRes] = await Promise.allSettled([
                this.brain.think(architectPrompt, { tier: 'fast' }),
                this.brain.think(securityPrompt, { tier: 'fast' }),
                this.brain.think(maintainerPrompt, { tier: 'fast' })
            ]);

            const archScore  = this._extractScore(archRes.value?.text);
            const secScore   = this._extractScore(secRes.value?.text);
            const maintScore = this._extractScore(maintRes.value?.text);

            if ([archScore, secScore, maintScore].some(s => s === null)) {
                const missing = [['architect', archScore], ['security', secScore], ['maintainer', maintScore]]
                    .filter(([, s]) => s === null).map(([name]) => name);
                console.warn(`[TriBrainConsensus] ❌ No valid score from: ${missing.join(', ')} — rejected`);
                return {
                    approved: false,
                    score: null,
                    breakdown: { archScore, secScore, maintScore },
                    consensus: `Missing or unparsable review from ${missing.join(', ')} — rejected`
                };
            }

            // Weighted average: Security (40%), Architect (35%), Maintainer (25%)
            const finalScore = (secScore * 0.40) + (archScore * 0.35) + (maintScore * 0.25);
            const approved   = finalScore >= this.threshold;

            console.log(`[TriBrainConsensus] 📊 Debate Results — Arch: ${archScore.toFixed(2)}, Sec: ${secScore.toFixed(2)}, Maint: ${maintScore.toFixed(2)} → Final Score: ${finalScore.toFixed(2)} (${approved ? 'APPROVED ✅' : 'REJECTED ❌'})`);

            return {
                approved,
                score: finalScore,
                breakdown: { archScore, secScore, maintScore },
                consensus: approved ? 'Consensus threshold met' : 'Safety/Architectural threshold failed'
            };
        } catch (err) {
            console.warn('[TriBrainConsensus] Debate evaluation error:', err.message);
            // An error means the debate did not happen: reject.
            return { approved: false, score: null, consensus: `Debate error — rejected: ${err.message}` };
        }
    }

    /**
     * The SCORE from a reviewer reply, or null when there is none or it is
     * outside [0, 1]. Never a default value.
     */
    _extractScore(text) {
        if (!text) return null;
        const match = String(text).match(/SCORE:\s*(\d+(?:\.\d+)?)/i);
        if (!match) return null;
        const score = parseFloat(match[1]);
        return Number.isFinite(score) && score >= 0 && score <= 1 ? score : null;
    }
}
