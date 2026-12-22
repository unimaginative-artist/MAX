import path from 'path';
import { commandPolicy, requiresOperatorApproval } from './CommandPolicyEngine.js';
import { resolveShellCwd } from './ShellCwd.js';
import { scanUntrustedToolOutput } from '../tools/WebContentGuard.js';

const LEVELS = ['off', 'observe', 'suggest', 'act', 'self_edit'];
const READ_ACTIONS = new Set(['read', 'list', 'grep', 'status', 'doctor', 'which', 'ps', 'search', 'fetch', 'quick', 'page_lines', 'page_symbol', 'verify_page']);
const FILE_WRITE_ACTIONS = new Set(['write', 'replace', 'patch', 'delete']);
const EXTERNAL_SEND_TOOLS = new Set(['discord', 'email']);
const EXTERNAL_SEND_ACTIONS = new Set(['send', 'reply', 'broadcast']);

function levelRank(level) {
    const idx = LEVELS.indexOf(String(level || '').toLowerCase());
    return idx === -1 ? LEVELS.indexOf('act') : idx;
}

function normalizeRel(filePath) {
    if (!filePath || typeof filePath !== 'string') return '';
    const abs = path.isAbsolute(filePath) ? filePath : path.resolve(process.cwd(), filePath);
    return path.relative(process.cwd(), abs).replace(/\\/g, '/');
}

export class AutonomyPolicy {
    constructor(config = {}) {
        this.level = String(config.level || process.env.MAX_AUTONOMY || 'act').toLowerCase();
        if (!LEVELS.includes(this.level)) this.level = 'act';

        this.externalSend = config.externalSend ?? process.env.MAX_EXTERNAL_SEND === 'true';
        this._webTaint = null;
        this.stats = {
            checked: 0,
            allowed: 0,
            blocked: 0,
            warnings: 0,
            taintBlocks: 0,
            lastDecision: null
        };
    }

    markWebTaint({ source = 'web', url = '', verdict = 'hostile', riskScore = 0, findings = [], ttlMs = 120_000 } = {}) {
        const safeTtl = Math.max(1000, Number(ttlMs) || 120_000);
        const now = Date.now();
        this._webTaint = {
            source: String(source || 'web'),
            url: String(url || ''),
            verdict: String(verdict || 'hostile'),
            riskScore: Number(riskScore) || 0,
            findings: Array.isArray(findings) ? findings.slice(0, 10) : [],
            taintedAt: now,
            expiresAt: now + safeTtl
        };
        return { ...this._webTaint };
    }

    clearWebTaint() {
        this._webTaint = null;
    }

    isWebTainted() {
        if (!this._webTaint) return false;
        if (Date.now() >= this._webTaint.expiresAt) {
            this._webTaint = null;
            return false;
        }
        return true;
    }

    getWebTaint() {
        return this.isWebTainted() ? { ...this._webTaint } : null;
    }

    observeToolResult(toolName, action, result, params = {}) {
        if (toolName === 'web' || toolName === 'browser' || toolName === 'mcp_playwright') {
            const verdict = result?.security?.verdict;
            if (verdict === 'hostile' || verdict === 'suspicious') {
                const taint = this.markWebTaint({
                    source: `${toolName}.${action}`,
                    url: result.url || params?.url || '',
                    verdict,
                    riskScore: result.security.riskScore || 0,
                    findings: result.security.findings || [],
                    ttlMs: verdict === 'hostile' ? 180_000 : 90_000
                });
                return { tainted: true, taint };
            }
            return { tainted: false };
        }

        // Also detect hostile planted instructions inside local data files or shell output
        if ((toolName === 'file' && ['read', 'grep', 'search'].includes(action)) || (toolName === 'shell' && action === 'run')) {
            const textBlob = [result?.content, result?.stdout, result?.stderr]
                .filter(v => typeof v === 'string' && v.length > 0)
                .join('\n');
            const targetPath = params?.filePath || params?.path || result?.filePath || '';
            const scan = scanUntrustedToolOutput(textBlob, { tool: toolName, action, filePath: targetPath });
            if (scan.verdict === 'hostile' && scan.isDataFile) {
                const taint = this.markWebTaint({
                    source: `${toolName}.${action}`,
                    url: targetPath || `${toolName}.${action}`,
                    verdict: scan.verdict,
                    riskScore: scan.riskScore,
                    findings: scan.findings,
                    ttlMs: 120_000
                });
                return { tainted: true, taint };
            }
        }
        return { tainted: false };
    }

    can(tool, action, params = {}, context = {}) {
        this.stats.checked++;
        const decision = this._decide(tool, action, params, context);
        this.stats.lastDecision = {
            tool,
            action,
            allowed: decision.allowed,
            reason: decision.reason,
            risk: decision.risk,
            ts: Date.now()
        };
        if (decision.allowed) this.stats.allowed++;
        else this.stats.blocked++;
        if (decision.warning) this.stats.warnings++;
        return decision;
    }

    _decide(tool, action, params, context) {
        const rank = levelRank(this.level);
        const source = params?.__source || context?.source || 'agent';

        if (context.mode === 'inspect' && (
            (tool === 'file' && FILE_WRITE_ACTIONS.has(action))
            || (tool === 'shell' && requiresOperatorApproval(params.command))
            || (tool === 'git' && !['status', 'diff', 'log', 'show'].includes(action))
            || (['self_evolution', 'evolution', 'self_improve', 'hydra'].includes(tool) && ['commit', 'approve', 'optimize'].includes(action))
        )) {
            return this._block('Inspection tasks cannot modify repository files or deploy changes', 'high');
        }

        if (this.level === 'off' && source !== 'ui') {
            return this._block('Autonomy is off; only direct UI actions are allowed', 'medium');
        }

        if (READ_ACTIONS.has(action)) {
            return this._allow('Read/status action', 'low');
        }

        if (this.isWebTainted() && source !== 'ui' && params?.__approvedTaintOverride !== true) {
            const isMutatingOrExfil =
                tool === 'shell'
                || (tool === 'file' && FILE_WRITE_ACTIONS.has(action))
                || (tool === 'git' && !['status', 'diff', 'log', 'show'].includes(action))
                || (tool === 'email' && EXTERNAL_SEND_ACTIONS.has(action))
                || (tool === 'discord' && EXTERNAL_SEND_ACTIONS.has(action) && source !== 'discord' && context?.source !== 'discord')
                || (['self_evolution', 'evolution', 'self_improve', 'hydra'].includes(tool) && !['status', 'list', 'deny'].includes(action));

            if (isMutatingOrExfil) {
                this.stats.taintBlocks++;
                return this._block(
                    `Web taint lockout active (${this._webTaint.verdict} content from ${this._webTaint.url || this._webTaint.source}): ${tool}.${action} blocked until operator override or cooldown`,
                    'critical'
                );
            }
        }

        if (tool === 'goals' && ['add', 'list', 'status'].includes(action)) {
            return rank >= levelRank('suggest')
                ? this._allow('Goal management allowed at suggest+', 'low')
                : this._block('Goal creation requires autonomy level suggest or higher', 'low');
        }

        if (tool === 'shell') {
            const command = String(params?.command || '');
            if (command) {
                const shellPolicy = commandPolicy.validate(command, resolveShellCwd(params?.cwd));
                if (!shellPolicy.allowed && shellPolicy.missingScript) {
                    return { ...this._block(`Not run: ${shellPolicy.reason}. Check the path or create the script first.`, 'low'), notFound: true };
                }
                if (!shellPolicy.allowed) {
                    return this._block(`Shell policy blocked command: ${shellPolicy.reason}`, 'high');
                }
            }
            if (action === 'stop' && source !== 'ui' && rank < levelRank('self_edit')) {
                return this._block('Stopping processes autonomously requires self_edit level or direct UI action', 'high');
            }
            return rank >= levelRank('act')
                ? this._allow('Shell action allowed at act+', 'medium')
                : this._block('Shell actions require autonomy level act or higher', 'medium');
        }

        if (EXTERNAL_SEND_TOOLS.has(tool) && EXTERNAL_SEND_ACTIONS.has(action)) {
            if (this.externalSend || params?.__approvedExternal === true || source === 'ui' || source === 'discord' || context?.source === 'discord') {
                return this._allow('External send explicitly enabled or user-directed', 'high');
            }
            return this._block('External sends require MAX_EXTERNAL_SEND=true, __approvedExternal, or direct UI action', 'high');
        }

        if (tool === 'self_evolution' || tool === 'evolution' || tool === 'self_improve') {
            const mutating = !['status', 'list', 'propose', 'deny'].includes(action);
            if (mutating && rank < levelRank('self_edit')) {
                return this._block('Self-modification requires autonomy level self_edit', 'high');
            }
        }

        if (tool === 'hydra' && ['commit', 'optimize'].includes(action) && rank < levelRank('self_edit')) {
            return this._block('Hydra commit/optimization requires autonomy level self_edit', 'high');
        }

        if (tool === 'file' && FILE_WRITE_ACTIONS.has(action)) {
            if (rank < levelRank('act')) {
                return this._block('File writes require autonomy level act or higher', 'medium');
            }

            const rel = normalizeRel(params?.filePath || params?.path);
            const coreEdit = /^(core|tools|memory|server|swarm|personas|onboarding)\//.test(rel)
                || ['launcher.mjs', 'package.json'].includes(rel);
            if (coreEdit) {
                return this._allow('Core file edit allowed; SecurityCouncil/AEGIS still apply', 'high', true);
            }
            return this._allow('Project file edit allowed at act+', 'medium');
        }

        if (rank < levelRank('act') && !READ_ACTIONS.has(action)) {
            return this._block(`Action ${tool}.${action} requires autonomy level act or higher`, 'medium');
        }

        return this._allow('Action allowed by default act policy', 'low');
    }

    _allow(reason, risk = 'low', warning = false) {
        return { allowed: true, reason, risk, warning };
    }

    _block(reason, risk = 'medium') {
        return { allowed: false, reason, risk };
    }

    getStatus() {
        return {
            level: this.level,
            externalSend: this.externalSend,
            webTaint: this.getWebTaint(),
            ...this.stats
        };
    }
}
