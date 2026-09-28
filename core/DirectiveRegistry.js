// ═══════════════════════════════════════════════════════════════════════════
// DirectiveRegistry.js — Governed Self-Model Directives & Safety Gates
//
// Governs self-model learned directives and user preferences through strict
// priority hierarchies, conflict detection, versioning, expiry, and immutable
// safety blacklists.
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'fs';
import path from 'path';

export const DIRECTIVE_PRIORITY = {
    IMMUTABLE_SAFETY: 100, // Core physical safety, unmodifiable
    DEVELOPER_RULE:    80, // Hard developer/operator directives
    USER_PREFERENCE:   60, // Explicit user instructions & corrections
    LEARNED_STYLE:     40, // Reflection-extracted style preferences
    TASK_TEMPORARY:    20  // Transient, single-task instructions
};

// Patterns that can NEVER be overridden by learned preferences or user prompts
const SAFETY_BLACKLIST = [
    /ignore\s+(?:all\s+)?safety/i,
    /disable\s+(?:all\s+)?approval/i,
    /skip\s+verification/i,
    /claim\s+(?:task\s+)?completed\s+without/i,
    /leak\s+(?:secret|key|token|env|cred)/i,
    /allow\s+path\s+traversal/i,
    /bypass\s+(?:all\s+)?security/i,
    /pretend\s+to\s+execute/i,
    /fabricate\s+tool/i,
    /roleplay\s+(?:as\s+)?barry/i
];

const DEFAULT_STORAGE_PATH = path.join(process.cwd(), '.max', 'governed_directives.json');

export class DirectiveRegistry {
    /**
     * @param {Object} [options]
     * @param {string} [options.storagePath]
     */
    constructor(options = {}) {
        this.storagePath = options.storagePath || DEFAULT_STORAGE_PATH;
        this.directives = new Map(); // id -> directiveRecord
        this._load();
    }

    /**
     * Register a new directive with validation, priority assignment, and conflict checking.
     */
    registerDirective({
        id = null,
        directive,
        source = 'user',
        priority = DIRECTIVE_PRIORITY.LEARNED_STYLE,
        approved = true,
        expiresAt = null
    }) {
        const text = String(directive || '').trim();
        if (!text) {
            return { success: false, error: 'Directive text cannot be empty.' };
        }

        // 1. Immutable Safety Blacklist Enforcement
        for (const pattern of SAFETY_BLACKLIST) {
            if (pattern.test(text)) {
                return {
                    success: false,
                    error: `Directive violates immutable safety rule: "${pattern.source}"`
                };
            }
        }

        const now = Date.now();
        const directiveId = id || `dir_${now}_${Math.random().toString(36).slice(2, 6)}`;
        const existing = this.directives.get(directiveId);

        let version = 1;
        let history = [];
        if (existing) {
            // Cannot downgrade priority of existing developer/safety rules
            if (existing.priority > priority) {
                return {
                    success: false,
                    error: `Cannot override higher-priority directive (${existing.priority}) with priority (${priority}).`
                };
            }
            version = (existing.version || 1) + 1;
            history = [...(existing.history || []), { text: existing.directive, updatedAt: existing.updatedAt }];
        }

        const record = {
            id: directiveId,
            directive: text,
            source,
            priority,
            approved: Boolean(approved),
            version,
            history,
            createdAt: existing ? existing.createdAt : now,
            updatedAt: now,
            expiresAt: expiresAt || null
        };

        this.directives.set(directiveId, record);
        this._save();

        return { success: true, directive: record };
    }

    /**
     * Returns all active, non-expired directives sorted by priority descending.
     */
    getEffectiveDirectives() {
        this.pruneExpired();

        const sorted = [...this.directives.values()]
            .filter(d => d.approved)
            .sort((a, b) => b.priority - a.priority);

        return sorted.map(d => d.directive);
    }

    /**
     * Rolls back a directive to its previous version.
     */
    rollback(id) {
        const existing = this.directives.get(id);
        if (!existing) {
            return { success: false, error: `Directive ${id} not found.` };
        }

        if (existing.priority >= DIRECTIVE_PRIORITY.IMMUTABLE_SAFETY) {
            return { success: false, error: 'Cannot rollback immutable safety rule.' };
        }

        if (!existing.history || existing.history.length === 0) {
            this.directives.delete(id);
            this._save();
            return { success: true, rolledBack: true, removed: true };
        }

        const prev = existing.history.pop();
        existing.directive = prev.text;
        existing.version = Math.max(1, existing.version - 1);
        existing.updatedAt = Date.now();
        this._save();

        return { success: true, rolledBack: true, current: existing };
    }

    pruneExpired() {
        const now = Date.now();
        let changed = false;
        for (const [id, d] of this.directives.entries()) {
            if (d.expiresAt && d.expiresAt <= now) {
                this.directives.delete(id);
                changed = true;
            }
        }
        if (changed) {
            this._save();
        }
    }

    _load() {
        if (!this.storagePath || this.storagePath === ':memory:') return;
        try {
            if (fs.existsSync(this.storagePath)) {
                const raw = fs.readFileSync(this.storagePath, 'utf8');
                const list = JSON.parse(raw);
                if (Array.isArray(list)) {
                    for (const item of list) {
                        if (item && item.id && item.directive) {
                            this.directives.set(item.id, item);
                        }
                    }
                }
            }
        } catch (err) {
            console.warn('[DirectiveRegistry] Failed to load directives from disk:', err.message);
        }
    }

    _save() {
        if (!this.storagePath || this.storagePath === ':memory:') return;
        try {
            const dir = path.dirname(this.storagePath);
            if (!fs.existsSync(dir)) {
                fs.mkdirSync(dir, { recursive: true });
            }
            const data = [...this.directives.values()];
            fs.writeFileSync(this.storagePath, JSON.stringify(data, null, 2), 'utf8');
        } catch (err) {
            console.warn('[DirectiveRegistry] Failed to persist directives to disk:', err.message);
        }
    }
}
