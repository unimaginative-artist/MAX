// ═══════════════════════════════════════════════════════════════════════════
// EvolutionArchive.js — Quality-Diversity (MAP-Elites) Archive & Lineage Store
//
// Salvaged architectural core from VonStrata's Environment kernel:
// deterministic signature hashing, composite accuracy/latency/diversity
// fitness, bounded culling that protects niche champions, parent-child
// lineage tracking, and non-regression champion gating for MaxBench & RSI.
// ═══════════════════════════════════════════════════════════════════════════

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** Compute a deterministic 32-bit FNV-1a unsigned hex signature. */
export function hashSignature(str) {
    let h = 2166136261;
    const input = String(str ?? '');
    for (let i = 0; i < input.length; i++) {
        h ^= input.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0).toString(16).padStart(8, '0');
}

export class EvolutionArchive {
    constructor({
        archivePath = path.join(process.cwd(), '.max', 'eval', 'evolution_archive.json'),
        maxEntries = 50,
        autoPersist = true
    } = {}) {
        this.archivePath = archivePath;
        this.maxEntries = Math.max(1, Number(maxEntries) || 50);
        this.autoPersist = Boolean(autoPersist);

        this.entries = new Map();
        this.champions = new Map();
        this.nicheChampions = new Map();
        this.lineage = new Map();

        this._load();
    }

    _load() {
        try {
            if (!this.archivePath || !fs.existsSync(this.archivePath)) return;
            const raw = fs.readFileSync(this.archivePath, 'utf8');
            if (!raw) return;
            const data = JSON.parse(raw);

            if (Array.isArray(data.entries)) {
                for (const entry of data.entries) {
                    if (entry && entry.id) {
                        this.entries.set(entry.id, entry);
                    }
                }
            }
            if (data.champions && typeof data.champions === 'object') {
                for (const [domain, id] of Object.entries(data.champions)) {
                    if (this.entries.has(id)) {
                        this.champions.set(domain, id);
                    }
                }
            }
            if (data.nicheChampions && typeof data.nicheChampions === 'object') {
                for (const [key, id] of Object.entries(data.nicheChampions)) {
                    if (this.entries.has(id)) {
                        this.nicheChampions.set(key, id);
                    }
                }
            }
            if (data.lineage && typeof data.lineage === 'object') {
                for (const [childId, parentId] of Object.entries(data.lineage)) {
                    if (childId && parentId) {
                        this.lineage.set(childId, parentId);
                    }
                }
            }
        } catch {
            // Non-fatal: start fresh if persisted archive cannot be parsed
        }
    }

    _persist() {
        if (!this.autoPersist || !this.archivePath) return;
        try {
            const dir = path.dirname(this.archivePath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            const payload = {
                version: 1,
                updatedAt: new Date().toISOString(),
                entries: [...this.entries.values()],
                champions: Object.fromEntries(this.champions.entries()),
                nicheChampions: Object.fromEntries(this.nicheChampions.entries()),
                lineage: Object.fromEntries(this.lineage.entries())
            };
            fs.writeFileSync(this.archivePath, JSON.stringify(payload, null, 2), 'utf8');
        } catch {
            // Persistence is best-effort
        }
    }

    computeCompositeFitness({ overallScore = 0, avgLatencyMs = 0, passedTaskIds = [] } = {}, domain = 'code') {
        const base = Number(overallScore || 0) * 100;
        const latencyPenalty = Math.min(Math.max(0, Number(avgLatencyMs || 0)) / 10000, 5.0);

        const knownTasks = new Set();
        for (const entry of this.entries.values()) {
            if (entry.domain !== domain) continue;
            for (const tid of (entry.passedTaskIds || [])) {
                knownTasks.add(tid);
            }
        }

        let novelCount = 0;
        for (const tid of (passedTaskIds || [])) {
            if (!knownTasks.has(tid)) novelCount++;
        }
        const diversityBonus = Math.min(novelCount * 0.25, 2.0);

        return Number((base - latencyPenalty + diversityBonus).toFixed(4));
    }

    record(candidate = {}) {
        const domain = String(candidate.domain || 'code');
        const label = String(candidate.label || candidate.modelName || 'candidate');
        const passedTaskIds = Array.isArray(candidate.passedTaskIds)
            ? [...new Set(candidate.passedTaskIds.map(String))]
            : [];
        const sortedTasks = [...passedTaskIds].sort();
        const id = String(
            candidate.id || `${label}@${Date.now()}_${crypto.randomBytes(2).toString('hex')}`
        );
        const signature = String(
            candidate.signature || hashSignature(`${domain}::${label}::${sortedTasks.join(',')}`)
        );
        const overallScore = Number(candidate.overallScore ?? 0);
        const avgLatencyMs = Number(candidate.avgLatencyMs ?? 0);
        const nicheScores = candidate.nicheScores && typeof candidate.nicheScores === 'object'
            ? { ...candidate.nicheScores }
            : {};
        const totalTasks = Number(candidate.totalTasks ?? passedTaskIds.length);
        const parentId = candidate.parentId ? String(candidate.parentId) : null;
        const promoted = Boolean(candidate.promoted);
        const timestamp = candidate.timestamp || new Date().toISOString();
        const metadata = candidate.metadata && typeof candidate.metadata === 'object'
            ? { ...candidate.metadata }
            : {};

        const compositeFitness = this.computeCompositeFitness(
            { overallScore, avgLatencyMs, passedTaskIds },
            domain
        );

        const entry = {
            id,
            domain,
            label,
            signature,
            parentId,
            overallScore,
            nicheScores,
            avgLatencyMs,
            passedTaskIds,
            totalTasks,
            compositeFitness,
            promoted,
            timestamp,
            metadata
        };

        this.entries.set(id, entry);
        if (parentId) {
            this.lineage.set(id, parentId);
        }

        for (const [niche, score] of Object.entries(nicheScores)) {
            const key = `${domain}::${niche}`;
            const curId = this.nicheChampions.get(key);
            const curEntry = curId ? this.entries.get(curId) : null;
            if (!curEntry || Number(score) > Number(curEntry.nicheScores?.[niche] ?? -Infinity)) {
                this.nicheChampions.set(key, id);
            }
        }

        while (this.entries.size > this.maxEntries) {
            const culled = this._cullWeakest();
            if (!culled) break;
        }

        this._persist();
        return entry;
    }

    _cullWeakest() {
        const protectedIds = new Set([
            ...this.champions.values(),
            ...this.nicheChampions.values()
        ]);

        let weakestId = null;
        let lowestFitness = Infinity;

        for (const [id, entry] of this.entries.entries()) {
            if (protectedIds.has(id)) continue;
            if (entry.compositeFitness < lowestFitness) {
                lowestFitness = entry.compositeFitness;
                weakestId = id;
            }
        }

        if (!weakestId) return false;
        this.entries.delete(weakestId);
        return true;
    }

    getChampion(domain = 'code') {
        const id = this.champions.get(domain);
        return id ? (this.entries.get(id) || null) : null;
    }

    setChampion(domain = 'code', entryId) {
        const entry = this.entries.get(entryId);
        if (!entry) return null;
        entry.promoted = true;
        this.champions.set(domain, entryId);
        this._persist();
        return entry;
    }

    getNicheChampions(domain = 'code') {
        const prefix = `${domain}::`;
        const out = {};
        for (const [key, entryId] of this.nicheChampions.entries()) {
            if (!key.startsWith(prefix)) continue;
            const entry = this.entries.get(entryId);
            if (entry) {
                out[key.slice(prefix.length)] = entry;
            }
        }
        return out;
    }

    getLineage(entryId) {
        const ancestors = [];
        const visited = new Set([entryId]);
        let cur = this.lineage.get(entryId);
        while (cur && !visited.has(cur)) {
            ancestors.push(cur);
            visited.add(cur);
            cur = this.lineage.get(cur);
        }
        return ancestors;
    }

    compareAgainstChampion(
        candidateEntry,
        { domain = candidateEntry?.domain || 'code', minDelta = 0.001, maxRegressions = 0 } = {}
    ) {
        const champion = this.getChampion(domain);
        const candScore = Number(candidateEntry?.overallScore ?? 0);
        const candPassed = new Set((candidateEntry?.passedTaskIds || []).map(String));

        if (!champion) {
            return {
                hasChampion: false,
                beatsChampion: true,
                delta: candScore,
                regressions: [],
                improvements: [...candPassed],
                championId: null,
                championScore: null,
                candidateScore: candScore,
                reason: 'no_existing_champion'
            };
        }

        const champPassed = new Set((champion.passedTaskIds || []).map(String));
        const regressions = [...champPassed].filter(id => !candPassed.has(id));
        const improvements = [...candPassed].filter(id => !champPassed.has(id));
        const delta = Number((candScore - Number(champion.overallScore ?? 0)).toFixed(6));
        const beatsChampion = delta >= minDelta && regressions.length <= maxRegressions;

        let reason = 'beats_champion';
        if (!beatsChampion) {
            if (regressions.length > maxRegressions) {
                reason = `regressions:${regressions.length}`;
            } else {
                reason = `insufficient_delta:${delta}<${minDelta}`;
            }
        }

        return {
            hasChampion: true,
            beatsChampion,
            delta,
            regressions,
            improvements,
            championId: champion.id,
            championScore: Number(champion.overallScore ?? 0),
            candidateScore: candScore,
            reason
        };
    }

    getHistory(domain = null, limit = 25) {
        let list = [...this.entries.values()];
        if (domain) {
            list = list.filter(e => e.domain === domain);
        }
        list.sort((a, b) => String(a.timestamp).localeCompare(String(b.timestamp)));
        return limit > 0 ? list.slice(-limit) : list;
    }

    getStatus() {
        const champions = {};
        const domains = new Set([...this.champions.keys(), ...[...this.entries.values()].map(e => e.domain)]);
        const trends = {};

        for (const domain of domains) {
            const champ = this.getChampion(domain);
            if (champ) {
                champions[domain] = {
                    id: champ.id,
                    label: champ.label,
                    overallScore: champ.overallScore
                };
            }
            trends[domain] = this.getHistory(domain, 20).map(e => ({
                id: e.id,
                label: e.label,
                overallScore: e.overallScore,
                timestamp: e.timestamp
            }));
        }

        return {
            totalEntries: this.entries.size,
            maxEntries: this.maxEntries,
            champions,
            nicheChampionCount: this.nicheChampions.size,
            trends
        };
    }
}
