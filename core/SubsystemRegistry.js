/**
 * core/SubsystemRegistry.js — Formal subsystem lifecycle & health telemetry registry
 *
 * Tracks every MAX subsystem with explicit tier classification, boot latency,
 * degraded error capture, optional async init hooks, and health probes.
 */

export const DEFAULT_TIER_ORDER = [
    'core',
    'memory',
    'telemetry',
    'cognitive',
    'execution',
    'finance',
    'comms'
];

export class SubsystemRegistry {
    constructor(owner = null) {
        this.owner = owner;
        this._entries = new Map();
        this._createdAt = Date.now();
    }

    /**
     * Register or update a subsystem entry.
     * Preserves prior telemetry (e.g. bootDurationMs) when merging status updates.
     */
    register(name, instance = null, opts = {}) {
        if (!name || typeof name !== 'string') {
            throw new Error('SubsystemRegistry.register requires a non-empty subsystem name');
        }

        const existing = this._entries.get(name) || {};
        const resolvedInstance = instance !== undefined ? instance : (existing.instance ?? null);
        const resolvedError = opts.error !== undefined
            ? opts.error
            : (opts.status === 'ready' ? null : (existing.error ?? null));
        const initFn = typeof opts.initFn === 'function' ? opts.initFn : (existing.initFn || null);
        const healthFn = typeof opts.healthFn === 'function' ? opts.healthFn : (existing.healthFn || null);

        let status = opts.status;
        if (!status) {
            if (resolvedError) status = 'degraded';
            else if (resolvedInstance) status = initFn ? 'registered' : 'ready';
            else status = 'offline';
        }

        const entry = {
            name,
            tier: opts.tier || existing.tier || 'core',
            instance: resolvedInstance,
            status,
            bootDurationMs: Number.isFinite(opts.bootDurationMs)
                ? opts.bootDurationMs
                : (existing.bootDurationMs ?? 0),
            initDurationMs: Number.isFinite(opts.initDurationMs)
                ? opts.initDurationMs
                : (existing.initDurationMs ?? null),
            error: resolvedError,
            initFn,
            healthFn,
            registeredAt: existing.registeredAt || Date.now(),
            updatedAt: Date.now()
        };

        this._entries.set(name, entry);
        return entry;
    }

    markStatus(name, status, { error = undefined, initDurationMs = undefined, instance = undefined } = {}) {
        const existing = this._entries.get(name);
        if (!existing) {
            return this.register(name, instance ?? null, { status, error: error ?? null, initDurationMs });
        }
        return this.register(name, instance, { status, error, initDurationMs });
    }

    get(name) {
        return this._entries.get(name)?.instance ?? null;
    }

    getEntry(name) {
        return this._entries.get(name) || null;
    }

    list(tier = null) {
        const entries = [...this._entries.values()];
        return tier ? entries.filter(e => e.tier === tier) : entries;
    }

    /**
     * Run deferred initFn hooks in deterministic tier order.
     */
    async runLifecycleInit(tiers = DEFAULT_TIER_ORDER) {
        const tierList = Array.isArray(tiers) && tiers.length > 0 ? tiers : DEFAULT_TIER_ORDER;
        const initialized = [];
        const failed = [];

        for (const tier of tierList) {
            const entries = this.list(tier).filter(e => typeof e.initFn === 'function' && e.status !== 'ready');
            for (const entry of entries) {
                const start = Date.now();
                try {
                    await entry.initFn(entry.instance);
                    const initDurationMs = Date.now() - start;
                    this.markStatus(entry.name, 'ready', { error: null, initDurationMs });
                    initialized.push({ name: entry.name, tier: entry.tier, initDurationMs });
                } catch (err) {
                    const initDurationMs = Date.now() - start;
                    this.markStatus(entry.name, 'degraded', { error: err.message, initDurationMs });
                    failed.push({ name: entry.name, tier: entry.tier, error: err.message, initDurationMs });
                }
            }
        }

        return { ok: failed.length === 0, initialized, failed };
    }

    /**
     * Probe health of a single subsystem without mutating crash state on transient failure.
     */
    async checkHealth(name) {
        const entry = this._entries.get(name);
        if (!entry) {
            return { ok: false, name, status: 'missing', error: 'Subsystem not registered' };
        }

        let detail = null;
        let probeError = entry.error;
        let effectiveStatus = entry.status;

        if (entry.instance) {
            try {
                if (entry.healthFn) {
                    detail = await entry.healthFn(entry.instance);
                } else if (typeof entry.instance.getHealth === 'function') {
                    detail = await entry.instance.getHealth();
                } else if (typeof entry.instance.getStatus === 'function') {
                    detail = await entry.instance.getStatus();
                } else if (typeof entry.instance.getStats === 'function') {
                    detail = await entry.instance.getStats();
                }

                if (detail && (detail.healthy === false || detail.ready === false)) {
                    effectiveStatus = effectiveStatus === 'ready' ? 'degraded' : effectiveStatus;
                }
            } catch (err) {
                probeError = err.message;
                effectiveStatus = 'degraded';
            }
        }

        const ok = effectiveStatus === 'ready' && !probeError;
        return {
            ok,
            name: entry.name,
            tier: entry.tier,
            status: effectiveStatus,
            bootDurationMs: entry.bootDurationMs,
            initDurationMs: entry.initDurationMs,
            error: probeError,
            detail
        };
    }

    /**
     * Aggregate health telemetry across every registered subsystem and tier.
     */
    async getHealthReport() {
        const names = [...this._entries.keys()];
        const subsystems = await Promise.all(names.map(name => this.checkHealth(name)));

        const summary = { ready: 0, degraded: 0, registered: 0, offline: 0 };
        const byTier = {};

        for (const s of subsystems) {
            if (summary[s.status] !== undefined) summary[s.status]++;
            if (!byTier[s.tier]) {
                byTier[s.tier] = { total: 0, ready: 0, degraded: 0, registered: 0, offline: 0 };
            }
            byTier[s.tier].total++;
            if (byTier[s.tier][s.status] !== undefined) byTier[s.tier][s.status]++;
        }

        return {
            ok: true,
            healthy: summary.degraded === 0,
            total: subsystems.length,
            uptimeMs: Date.now() - this._createdAt,
            summary,
            byTier,
            subsystems
        };
    }
}
