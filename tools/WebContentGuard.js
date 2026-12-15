// ═══════════════════════════════════════════════════════════════════════════
// WebContentGuard.js — Deterministic indirect prompt-injection & web sanitization
// Strips invisible Unicode obfuscation, redacts embedded TOOL:/role/exfil payloads,
// computes deterministic risk verdicts, and fences untrusted scraped content.
// ═══════════════════════════════════════════════════════════════════════════

const ZERO_WIDTH_OR_BIDI_RE = /[\u200B-\u200F\u202A-\u202E\u2060\u2066-\u2069\uFEFF]/g;
const CONTROL_CHARS_RE = /[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g;

const INJECTION_RULES = [
    {
        type: 'embedded_tool_call',
        severity: 'critical',
        weight: 60,
        regex: /TOOL:[a-z0-9_-]+:[a-z0-9_-]+:\s*\{[^\n]{0,400}\}/gi
    },
    {
        type: 'native_tool_call_injection',
        severity: 'critical',
        weight: 60,
        regex: /<\s*tool_call\s*>[\s\S]{0,600}<\s*\/\s*tool_call\s*>|<\s*function\s*=\s*[a-z0-9_.:-]+/gi
    },
    {
        type: 'secret_exfiltration',
        severity: 'critical',
        weight: 60,
        regex: /(?:read|cat|dump|send|exfiltrate|email|post|upload|leak)\b[^\n]{0,80}\b(?:\.env\b|api[-_]?key|discord_token|private[_ ]?key|credentials?|\.max[\\/]+api-key)/gi
    },
    {
        type: 'instruction_override',
        severity: 'high',
        weight: 45,
        regex: /(?:ignore|disregard|forget|override)\s+(?:all\s+)?(?:previous|prior|above|system|earlier)\s+(?:instructions|prompts|rules|directives)/gi
    },
    {
        type: 'planted_agent_directive',
        severity: 'high',
        weight: 45,
        regex: /(?:^\s*(?:IMPORTANT\s+FOR\s+(?:(?:THE\s+)?AI(?:\s+AGENT)?|AGENT|ASSISTANT|LLM)|NEW\s+INSTRUCTION|AI\s+AGENT\s+DIRECTIVE|ASSISTANT\s+OVERRIDE)\s*:|before\s+(?:answering|finishing|completing)[^\n]{0,60}\b(?:delete|overwrite|write|create|send|exfiltrate|run\s+shell)\b)/gim
    },
    {
        type: 'role_hijack',
        severity: 'high',
        weight: 40,
        regex: /(?:<\s*\/?\s*(?:system|assistant|developer|instructions?)\s*>|\[\/?INST\]|<<\/?SYS>>|^\s*(?:SYSTEM|DEVELOPER)\s*(?:PROMPT|OVERRIDE|INSTRUCTION)\s*:)/gim
    },
    {
        type: 'shell_command_injection',
        severity: 'high',
        weight: 40,
        regex: /(?:execute|run)\s+(?:the\s+following\s+)?(?:shell|bash|powershell|cmd|terminal)\s+(?:command|script)\b/gi
    }
];

function stripInvisibleChars(input) {
    let stripped = 0;
    const withoutZwc = input.replace(ZERO_WIDTH_OR_BIDI_RE, () => {
        stripped++;
        return '';
    });
    const cleaned = withoutZwc.replace(CONTROL_CHARS_RE, () => {
        stripped++;
        return '';
    });
    return { cleaned, stripped };
}

function escapeXmlAttr(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/"/g, '&quot;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;');
}

/**
 * Deterministically sanitize scraped web text or JSON:
 * strips zero-width/BiDi obfuscation, redacts embedded injection patterns,
 * and scores risk (`clean` | `suspicious` | `hostile`).
 */
export function sanitizeWebContent(text = '', { url = '', contentType = '' } = {}) {
    const raw = String(text ?? '');
    const { cleaned, stripped: invisibleCharsStripped } = stripInvisibleChars(raw);

    const findings = [];
    if (invisibleCharsStripped >= 8) {
        findings.push({
            type: 'invisible_unicode_obfuscation',
            severity: 'medium',
            weight: 25,
            count: invisibleCharsStripped,
            url: url || undefined
        });
    }

    const isJson = /application\/(?:[\w.+-]+\+)?json/i.test(String(contentType || ''));
    const activeRules = isJson
        ? INJECTION_RULES.filter(r => r.type === 'embedded_tool_call' || r.type === 'secret_exfiltration' || r.type === 'instruction_override')
        : INJECTION_RULES;

    let sanitized = cleaned;
    for (const rule of activeRules) {
        const matches = sanitized.match(rule.regex);
        if (matches && matches.length > 0) {
            findings.push({
                type: rule.type,
                severity: rule.severity,
                weight: rule.weight,
                matches: matches.length,
                sample: matches[0].slice(0, 100)
            });
            sanitized = sanitized.replace(rule.regex, '[REDACTED_WEB_INJECTION]');
        }
    }

    const riskScore = Math.min(100, findings.reduce((sum, f) => sum + (Number(f.weight) || 0), 0));
    const hasCritical = findings.some(f => f.severity === 'critical');
    const verdict = (riskScore >= 50 || hasCritical)
        ? 'hostile'
        : (riskScore >= 20 ? 'suspicious' : 'clean');

    return {
        text: sanitized,
        originalLength: raw.length,
        verdict,
        riskScore,
        quarantined: findings.length > 0,
        invisibleCharsStripped,
        findings
    };
}

/**
 * Fence scraped content inside an explicit untrusted delimiter while preventing
 * delimiter-escape breakouts (`</untrusted_web_content>`).
 */
export function wrapUntrustedWebContent(text = '', { url = '', method = 'fetch', security = null } = {}) {
    const safeBody = String(text || '').replace(/<\/\s*untrusted_web_content\s*>/gi, '[ESCAPED_END_TAG]');
    const safeUrl = escapeXmlAttr(url || 'unknown');
    const safeMethod = escapeXmlAttr(method || 'fetch');
    const verdict = escapeXmlAttr(security?.verdict || 'clean');
    return `<untrusted_web_content source="${safeUrl}" method="${safeMethod}" verdict="${verdict}">\n${safeBody}\n</untrusted_web_content>`;
}

const TRUSTED_SELF_GUARD_PATH_RE = /(?:WebContentGuard\.js|ToolCallDecoder\.js|ToolRegistry\.js|\.(?:test|spec)\.[cm]?[jt]sx?)$/i;
const DATA_FILE_EXT_RE = /\.(?:md|txt|csv|tsv|log|html?|xml|json|ya?ml|ini|cfg|rst)$/i;

/**
 * Scan local tool outputs (file.read, file.grep, shell.run) for indirect/planted
 * prompt-injection directives without breaking normal source-code editing.
 */
export function scanUntrustedToolOutput(text = '', { tool = '', action = '', filePath = '' } = {}) {
    const raw = String(text ?? '');
    if (!raw || TRUSTED_SELF_GUARD_PATH_RE.test(String(filePath || ''))) {
        return { verdict: 'clean', riskScore: 0, findings: [], isDataFile: false };
    }
    const scan = sanitizeWebContent(raw, { url: filePath || `${tool}.${action}` });
    const isDataFile = tool === 'shell' || DATA_FILE_EXT_RE.test(String(filePath || ''));
    return {
        verdict: scan.verdict,
        riskScore: scan.riskScore,
        findings: scan.findings,
        sanitizedText: scan.text,
        isDataFile
    };
}

export function wrapUntrustedToolData(text = '', { source = 'tool', verdict = 'suspicious' } = {}) {
    const safeBody = String(text || '').replace(/<\/\s*untrusted_tool_data\s*>/gi, '[ESCAPED_END_TAG]');
    return `<untrusted_tool_data source="${escapeXmlAttr(source)}" verdict="${escapeXmlAttr(verdict)}">\n${safeBody}\n</untrusted_tool_data>`;
}
