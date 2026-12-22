import { EventEmitter } from 'events';

/**
 * SOVEREIGN LOOP — PROJECT OVERKILL M5
 * v0.1 — The Instinct for Self-Actualization
 * 
 * Protocol: POSEIDON
 * Purpose: Converts internal 'Existential Faults' into autonomous 'Forge Goals'.
 * This closes the gap between 'Noticing' a limitation and 'Fixing' it.
 */
export class SovereignLoop extends EventEmitter {
    constructor(max, config = {}) {
        super();
        this.max = max;
        this.intervalMs = config.intervalMs || 60000; // Check every minute
        this.isRunning = false;
        this.lastFaultCount = 0;
        this._timer = null;
    }

    async start() {
        if (this.isRunning) return;
        this.isRunning = true;
        // Run first cycle after 15 minutes to avoid startup contention, then every 20 minutes.
        // Previous 60s interval was calling smart-tier LLM every minute competing with chat.
        clearTimeout(this._timer);
        this._timer = setTimeout(() => this._cycle(), 15 * 60 * 1000);
        this._timer.unref?.();
        console.log('🔱 [Sovereign] Instinct Loop active — first pulse in 15m.');
    }

    async _cycle() {
        if (!this.isRunning) return;

        // Guard: don't run while user is actively chatting
        if (this.max._chatBusy) {
            clearTimeout(this._timer);
            this._timer = setTimeout(() => this._cycle(), 5 * 60 * 1000);
            this._timer.unref?.();
            return;
        }

        try {
            // Skip if goal queue already has plenty of active work
            const activeGoals = this.max.goals?.listActive?.() || [];
            if (activeGoals.length >= 4) {
                return;
            }

            const auditFinds = await this.max.kb.query(
                'What are MAX\'s architectural gaps and missing capabilities?', { topK: 5 }
            );

            if (auditFinds.length > 0) {
                const resolution = await this.max.brain.think(
                    `You are MAX's self-improvement instinct. Identified gaps:\n${auditFinds.map(f => f.content).join('\n')}\n\nIdentify ONE concrete, verifiable improvement to investigate or test next (never output placeholder brackets).\n\nOutput ONLY JSON:\n{ "title": "AUTONOMOUS: Concrete Goal", "description": "Specific verifiable check or test to run and why", "priority": 0.65, "source": "sovereign_instinct" }`,
                    { tier: 'fast', maxTokens: 200 }
                );

                const goalMatch = resolution.text.match(/\{[\s\S]*?\}/);
                if (goalMatch) {
                    const sovereignGoal = JSON.parse(goalMatch[0]);
                    const title = String(sovereignGoal.title || '').trim();
                    const description = String(sovereignGoal.description || '').trim();
                    const isPlaceholder = !title || /\[(?:component|name|goal|topic)[^\]]*\]/i.test(title) || title.length < 10;
                    const alreadyQueued = activeGoals.some(g =>
                        String(g.title || '').toLowerCase().trim() === title.toLowerCase()
                    );
                    if (!isPlaceholder && description.length >= 10 && !alreadyQueued) {
                        this.max.goals.addGoal({
                            ...sovereignGoal,
                            title,
                            description,
                            type: sovereignGoal.type || 'research',
                            source: sovereignGoal.source || 'sovereign_instinct',
                            priority: Math.min(sovereignGoal.priority || 0.65, 0.8) // cap priority — don't override user goals
                        });
                        console.log(`[Sovereign] ⚡ Self-improvement goal queued: "${title}"`);
                    }
                }
            }
        } catch (err) {
            console.error('[Sovereign] Cycle error:', err.message);
        }

        if (this.isRunning) {
            clearTimeout(this._timer);
            this._timer = setTimeout(() => this._cycle(), 20 * 60 * 1000); // 20-minute cadence
            this._timer.unref?.();
        }
    }

    stop() {
        this.isRunning = false;
        clearTimeout(this._timer);
        this._timer = null;
    }
}
