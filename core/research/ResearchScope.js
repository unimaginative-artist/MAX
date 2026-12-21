// ═══════════════════════════════════════════════════════════════════════════
// ResearchScope.js — Deterministic parser for Discord/user web research briefs
// Produces a strictly bounded, serializable research scope.
// ═══════════════════════════════════════════════════════════════════════════

export const DEFAULT_RESEARCH_SCOPE = Object.freeze({
    dateRange: 'any',
    sourceTypes: ['web', 'paper', 'documentation', 'dataset'],
    allowedDomains: [],      // empty => all public non-private domains allowed (unless blocked)
    blockedDomains: [],
    pageLimit: 12,
    maxDepth: 1,
    timeLimitMs: 180_000,    // 3 minutes default wall-clock budget
    downloadLimitBytes: 8 * 1024 * 1024, // 8 MB total job download budget
    maxBytesPerPage: 1024 * 1024,        // 1 MB per page
    rateLimitMs: 1000,       // 1 req/sec per host minimum
    maxQueries: 4,
    outputFormat: 'markdown_report'
});

const RESEARCH_INTENT_RE = /\b(?:research|investigate|deep\s+dive|literature\s+review|evidence\s+(?:about|on|for)|fact[- ]?check|survey\s+(?:the\s+)?(?:current\s+)?evidence|write\s+(?:me\s+)?a\s+(?:readable\s+)?(?:research\s+)?report\s+(?:on|about))\b/i;

export function isDiscordResearchRequest(text = '') {
    const clean = String(text || '').trim();
    if (!clean || clean.length < 12) return false;
    // Ignore explicit code/file/repo/SOMA-ops tasks
    if (/^(?:\/|@max\s+)?(?:status|standup|proposals|approve|deny|self-mod|mod|improve|run|eval|execute)\b/i.test(clean)) {
        return false;
    }
    if (/\b(?:fix\s+(?:the\s+)?bug|edit\s+file|refactor|git\s+diff|restart\s+soma|is\s+soma\s+running)\b/i.test(clean)) {
        return false;
    }
    if (/^\/?research\b/i.test(clean)) return true;
    return RESEARCH_INTENT_RE.test(clean);
}

function normalizeDomain(raw) {
    return String(raw || '')
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, '')
        .replace(/^www\./, '')
        .replace(/[^a-z0-9.-]/g, '');
}

function clampInt(value, min, max, fallback) {
    const n = Number.parseInt(String(value ?? ''), 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, Math.min(max, n));
}

function extractQuestionAndTopic(rawText) {
    let text = String(rawText || '')
        .replace(/<@!?\d+>/g, ' ')
        .replace(/^\/?research\s*:?\s*/i, '')
        .trim();

    // Strip inline directive flags like domains=..., pages=..., since=...
    const cleanedQuestion = text
        .replace(/\b(?:domains|allow|sites|pages|limit|timeout|minutes|since|date|format|max_mb)\s*[:=]\s*[^\s,;]+/gi, '')
        .replace(/\s+/g, ' ')
        .trim();

    const question = cleanedQuestion || text || 'Untitled research request';

    // Extract concise topic from common phrasing
    const topicMatch = question.match(
        /(?:research|investigate|evidence\s+(?:about|on|for)|report\s+(?:on|about)|deep\s+dive\s+(?:into|on))\s+(?:the\s+)?(?:current\s+)?(?:evidence\s+(?:about|on|for)\s+)?(.+?)(?:\s+and\s+(?:give|send|write|provide|create|produce)\b|[.?!]|$)/i
    );
    const topic = (topicMatch?.[1] || question)
        .replace(/^(?:about|on|into|for)\s+/i, '')
        .trim()
        .slice(0, 140);

    return { question, topic: topic || question.slice(0, 140) };
}

function parseDateRange(text) {
    const explicit = text.match(/\b(?:since|from|after|date)\s*[:=]?\s*((?:19|20)\d{2}(?:-\d{2}(?:-\d{2})?)?)/i);
    if (explicit) return `since:${explicit[1]}`;

    const between = text.match(/\b((?:19|20)\d{2})\s*(?:-|to|through)\s*((?:19|20)\d{2})\b/i);
    if (between) return `${between[1]}..${between[2]}`;

    const lastYears = text.match(/\b(?:last|past)\s+(\d{1,2})\s+(year|month|week|day)s?\b/i);
    if (lastYears) return `last:${lastYears[1]}${lastYears[2].toLowerCase()[0]}`;

    if (/\b(?:current|latest|recent|today|this\s+year|up[- ]to[- ]date)\b/i.test(text)) {
        const nowYear = new Date().getUTCFullYear();
        return `${nowYear - 2}..${nowYear}`;
    }
    return DEFAULT_RESEARCH_SCOPE.dateRange;
}

function parseSourceTypes(text) {
    const types = new Set();
    if (/\b(?:paper|papers|study|studies|journal|preprint|arxiv|pubmed|clinical|peer[- ]reviewed|academic)\b/i.test(text)) {
        types.add('paper');
    }
    if (/\b(?:dataset|datasets|benchmark|benchmarks|csv|statistics|data)\b/i.test(text)) {
        types.add('dataset');
    }
    if (/\b(?:doc|docs|documentation|spec|rfc|standard|official)\b/i.test(text)) {
        types.add('documentation');
    }
    if (/\b(?:news|article|report|web|blog|current|evidence)\b/i.test(text) || types.size === 0) {
        types.add('web');
    }
    if (types.size === 1 && types.has('web')) {
        return [...DEFAULT_RESEARCH_SCOPE.sourceTypes];
    }
    return [...types];
}

function parseAllowedDomains(text, explicitOverrides = []) {
    const domains = new Set();
    for (const d of (explicitOverrides || [])) {
        const norm = normalizeDomain(d);
        if (norm && norm.includes('.')) domains.add(norm);
    }

    const directive = text.match(/\b(?:domains|allow|sites)\s*[:=]\s*([a-z0-9.,_-]+)/i);
    if (directive) {
        for (const part of directive[1].split(',')) {
            const norm = normalizeDomain(part);
            if (norm && norm.includes('.')) domains.add(norm);
        }
    }

    // Also detect explicit "from example.gov, arxiv.org" phrasing
    const onlyFrom = text.match(/\b(?:only\s+from|restricted\s+to|sources?\s+from|from)\s+([a-z0-9.-]+\.[a-z]{2,}(?:\s*(?:,|and)\s*[a-z0-9.-]+\.[a-z]{2,})*)/i);
    if (onlyFrom) {
        for (const part of onlyFrom[1].split(/\s*(?:,|\band\b)\s*/i)) {
            const norm = normalizeDomain(part);
            if (norm && norm.includes('.')) domains.add(norm);
        }
    }

    return [...domains];
}

/**
 * Parse a user prompt into a bounded, validated research scope.
 */
export function parseResearchScope(rawRequest = '', overrides = {}) {
    const text = String(rawRequest || '').trim();
    const { question, topic } = extractQuestionAndTopic(text);

    const pagesMatch = text.match(/\b(?:pages|page[_ ]limit|max[_ ]pages)\s*[:=]?\s*(\d{1,3})\b/i);
    const minsMatch = text.match(/\b(?:timeout|time[_ ]limit|minutes)\s*[:=]?\s*(\d{1,2})\s*(?:m|min|mins|minutes?)?\b/i);
    const mbMatch = text.match(/\b(?:max[_ ]mb|download[_ ]limit)\s*[:=]?\s*(\d{1,2})\s*(?:mb)?\b/i);

    const pageLimit = clampInt(
        overrides.pageLimit ?? pagesMatch?.[1],
        1,
        40,
        DEFAULT_RESEARCH_SCOPE.pageLimit
    );
    const timeLimitMs = clampInt(
        overrides.timeLimitMs ?? (minsMatch ? Number(minsMatch[1]) * 60_000 : undefined),
        5_000,
        900_000,
        DEFAULT_RESEARCH_SCOPE.timeLimitMs
    );
    const downloadLimitBytes = clampInt(
        overrides.downloadLimitBytes ?? (mbMatch ? Number(mbMatch[1]) * 1024 * 1024 : undefined),
        64 * 1024,
        50 * 1024 * 1024,
        DEFAULT_RESEARCH_SCOPE.downloadLimitBytes
    );
    const maxBytesPerPage = clampInt(
        overrides.maxBytesPerPage,
        16 * 1024,
        Math.min(5 * 1024 * 1024, downloadLimitBytes),
        Math.min(DEFAULT_RESEARCH_SCOPE.maxBytesPerPage, downloadLimitBytes)
    );

    const allowedDomains = parseAllowedDomains(text, overrides.allowedDomains);
    const blockedDomains = (overrides.blockedDomains || []).map(normalizeDomain).filter(Boolean);

    return {
        rawRequest: text,
        question,
        topic,
        dateRange: overrides.dateRange || parseDateRange(text),
        sourceTypes: Array.isArray(overrides.sourceTypes) && overrides.sourceTypes.length > 0
            ? overrides.sourceTypes
            : parseSourceTypes(text),
        allowedDomains,
        blockedDomains,
        pageLimit,
        maxDepth: clampInt(overrides.maxDepth, 0, 2, DEFAULT_RESEARCH_SCOPE.maxDepth),
        timeLimitMs,
        downloadLimitBytes,
        maxBytesPerPage,
        rateLimitMs: clampInt(overrides.rateLimitMs, 0, 10_000, DEFAULT_RESEARCH_SCOPE.rateLimitMs),
        maxQueries: clampInt(overrides.maxQueries, 1, 8, DEFAULT_RESEARCH_SCOPE.maxQueries),
        outputFormat: overrides.outputFormat || DEFAULT_RESEARCH_SCOPE.outputFormat
    };
}

/**
 * Canonicalize a URL for deduplication (strip fragments, tracking params, trailing slash).
 */
export function canonicalizeUrl(rawUrl) {
    try {
        const u = new URL(String(rawUrl || '').trim());
        u.hash = '';
        u.hostname = u.hostname.toLowerCase();
        const stripParams = [
            'utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content',
            'fbclid', 'gclid', 'mc_cid', 'mc_eid', 'ref', 'ref_src'
        ];
        for (const p of stripParams) u.searchParams.delete(p);
        u.searchParams.sort();
        if (u.pathname.length > 1 && u.pathname.endsWith('/')) {
            u.pathname = u.pathname.slice(0, -1);
        }
        return u.toString();
    } catch {
        return String(rawUrl || '').trim();
    }
}

/**
 * Check if a hostname is permitted by the scope's allowlist/denylist.
 */
export function isDomainAllowedByScope(hostname, scope = {}) {
    const host = normalizeDomain(hostname);
    if (!host) return { allowed: false, reason: 'empty_hostname' };

    const blocked = (scope.blockedDomains || []).map(normalizeDomain).filter(Boolean);
    for (const b of blocked) {
        if (host === b || host.endsWith(`.${b}`)) {
            return { allowed: false, reason: `domain_blocked:${b}` };
        }
    }

    const allowed = (scope.allowedDomains || []).map(normalizeDomain).filter(Boolean);
    if (allowed.length === 0) return { allowed: true, reason: 'open_public_scope' };

    for (const a of allowed) {
        if (host === a || host.endsWith(`.${a}`)) {
            return { allowed: true, reason: `domain_allowlisted:${a}` };
        }
    }
    return { allowed: false, reason: `domain_not_in_allowlist:${host}` };
}
