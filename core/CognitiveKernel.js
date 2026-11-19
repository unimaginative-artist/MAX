/**
 * core/CognitiveKernel.js — Unified cognitive pulse & autonomy governor
 *
 * Consolidates curiosity, self-improvement, sovereign research, reflection,
 * oracle simulation, and Odyssey DAG planning behind a single concurrency mutex
 * that automatically yields when interactive user chat is active.
 */

export class CognitiveKernel {
    constructor(max = {}) {
        this.max = max;
        this._pulseInFlight = false;
        this._pulseCount = 0;
        this._yieldCount = 0;
        this._lastPulseAt = null;
        this._lastPulseResult = null;
        this._history = [];
    }

    _resolve(key) {
        return this.max?.[key] || null;
    }

    /**
     * Execute one coordinated cognitive pulse across active autonomous engines.
     * Yields automatically when live chat is active unless `{ force: true }`.
     */
    async runCognitivePulse(options = {}) {
        if (this._pulseInFlight) {
            return { ok: false, skipped: true, reason: 'pulse_in_flight' };
        }
        if (this.max?._chatBusy && !options.force) {
            this._yieldCount++;
            return { ok: false, skipped: true, reason: 'chat_busy_yield' };
        }

        const phases = Array.isArray(options.phases) && options.phases.length > 0
            ? options.phases
            : ['curiosity', 'selfImprovement', 'sovereign', 'reflection'];

        this._pulseInFlight = true;
        const startedAt = Date.now();
        const results = {};

        try {
            for (const phase of phases) {
                if (this.max?._chatBusy && !options.force) {
                    results[phase] = { skipped: true, reason: 'chat_busy_mid_pulse' };
                    this._yieldCount++;
                    break;
                }

                try {
                    if (phase === 'curiosity') {
                        const curiosity = this._resolve('curiosity') || this._resolve('agentLoop');
                        if (typeof curiosity?.runCycle === 'function') {
                            results.curiosity = { ran: true, out: await curiosity.runCycle(options) };
                        } else if (typeof curiosity?.runCuriosityCycle === 'function') {
                            results.curiosity = { ran: true, out: await curiosity.runCuriosityCycle(this.max) };
                        } else if (typeof curiosity?.tick === 'function') {
                            results.curiosity = { ran: true, out: await curiosity.tick(options) };
                        } else {
                            results.curiosity = { ran: false, reason: 'unavailable' };
                        }
                    } else if (phase === 'selfImprovement') {
                        const rsi = this._resolve('selfImprovement');
                        const allowSelfMod = options.allowSelfModification ?? (process.env.MAX_AUTONOMOUS_SELF_IMPROVE === 'true');
                        if (!rsi) {
                            results.selfImprovement = { ran: false, reason: 'unavailable' };
                        } else if (allowSelfMod && typeof rsi.runAutonomousCycle === 'function') {
                            results.selfImprovement = { ran: true, out: await rsi.runAutonomousCycle(options) };
                        } else {
                            results.selfImprovement = {
                                ran: false,
                                standby: true,
                                status: typeof rsi.getStatus === 'function' ? rsi.getStatus() : 'ready'
                            };
                        }
                    } else if (phase === 'sovereign') {
                        const sovereign = this._resolve('sovereign');
                        if (typeof sovereign?._cycle === 'function' && options.runSovereignCycle !== false) {
                            results.sovereign = { ran: true, out: await sovereign._cycle() };
                        } else {
                            results.sovereign = { ran: false, reason: sovereign ? 'disabled_by_option' : 'unavailable' };
                        }
                    } else if (phase === 'reflection') {
                        const reflection = this._resolve('reflection');
                        if (typeof reflection?.forceReflect === 'function' && options.runReflection === true) {
                            results.reflection = { ran: true, out: await reflection.forceReflect() };
                        } else {
                            results.reflection = {
                                ran: false,
                                standby: Boolean(reflection),
                                reason: reflection ? 'on_demand_only' : 'unavailable'
                            };
                        }
                    } else if (phase === 'oracle' && options.goal) {
                        const oracle = this._resolve('oracle');
                        if (typeof oracle?.simulateGoal === 'function') {
                            results.oracle = { ran: true, out: await oracle.simulateGoal(options.goal) };
                        } else {
                            results.oracle = { ran: false, reason: 'unavailable' };
                        }
                    }
                } catch (phaseErr) {
                    results[phase] = { ran: false, error: phaseErr.message };
                }
            }

            const durationMs = Date.now() - startedAt;
            const summary = {
                ok: true,
                durationMs,
                phasesRan: Object.keys(results).filter(k => results[k]?.ran),
                results,
                ts: new Date().toISOString()
            };

            this._pulseCount++;
            this._lastPulseAt = summary.ts;
            this._lastPulseResult = summary;
            this._history.push(summary);
            if (this._history.length > 25) this._history.shift();

            return summary;
        } finally {
            this._pulseInFlight = false;
        }
    }

    /**
     * Delegate structured multi-step decomposition / execution to Odyssey.
     */
    async planWithOdyssey(goal, context = {}) {
        const odyssey = this._resolve('odyssey');
        if (!odyssey) {
            return { ok: false, error: 'Odyssey planner not initialized' };
        }
        if (typeof odyssey.decomposeAndExecute === 'function') {
            return odyssey.decomposeAndExecute(goal, context);
        }
        if (typeof odyssey.planAndExecute === 'function') {
            return odyssey.planAndExecute(goal, context);
        }
        if (typeof odyssey.execute === 'function') {
            return odyssey.execute(goal, context);
        }
        if (typeof odyssey.plan === 'function') {
            return odyssey.plan(goal, context);
        }
        return { ok: false, error: 'Odyssey planner exposes no supported execution method' };
    }

    getStatus() {
        return {
            ready: true,
            pulseInFlight: this._pulseInFlight,
            pulseCount: this._pulseCount,
            yieldCount: this._yieldCount,
            lastPulseAt: this._lastPulseAt,
            lastPulseResult: this._lastPulseResult,
            wiredSubsystems: {
                agentLoop: Boolean(this._resolve('agentLoop')),
                curiosity: Boolean(this._resolve('curiosity')),
                selfImprovement: Boolean(this._resolve('selfImprovement')),
                odyssey: Boolean(this._resolve('odyssey')),
                reflection: Boolean(this._resolve('reflection')),
                oracle: Boolean(this._resolve('oracle')),
                sovereign: Boolean(this._resolve('sovereign'))
            }
        };
    }

    getHealth() {
        return { healthy: true, ...this.getStatus() };
    }
}
