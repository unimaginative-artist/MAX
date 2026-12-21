// ═══════════════════════════════════════════════════════════════════════════
// RobotsGuard.js — SSRF-safe robots.txt parser, cache, and path matcher
// Honors User-agent: MAXResearchBot and User-agent: *, Allow/Disallow
// longest-match precedence, and Crawl-delay directives.
// ═══════════════════════════════════════════════════════════════════════════

import { safeFetchWithRedirects } from '../../tools/UrlSafety.js';

const MAX_ROBOTS_BYTES = 128 * 1024; // 128 KB

function ruleMatchesPath(rulePath, targetPath) {
    if (!rulePath) return false;
    // Escape regex metacharacters except * and trailing $
    const endAnchored = rulePath.endsWith('$');
    const body = endAnchored ? rulePath.slice(0, -1) : rulePath;
    const escaped = body.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
    const re = new RegExp(`^${escaped}${endAnchored ? '$' : ''}`);
    return re.test(targetPath);
}

/**
 * Parse robots.txt text into rules applicable to MAXResearchBot / *.
 */
export function parseRobotsTxt(rawText = '', botName = 'maxresearchbot') {
    const lines = String(rawText || '').split(/\r?\n/);
    const groups = [];
    let current = null;
    let sawRuleInCurrent = false;

    for (const rawLine of lines) {
        const line = rawLine.replace(/#.*$/, '').trim();
        if (!line) continue;
        const colon = line.indexOf(':');
        if (colon === -1) continue;
        const field = line.slice(0, colon).trim().toLowerCase();
        const value = line.slice(colon + 1).trim();

        if (field === 'user-agent') {
            if (!current || sawRuleInCurrent) {
                current = { agents: [], allow: [], disallow: [], crawlDelaySec: null };
                groups.push(current);
                sawRuleInCurrent = false;
            }
            current.agents.push(value.toLowerCase());
        } else if (current) {
            sawRuleInCurrent = true;
            if (field === 'disallow' && value) {
                current.disallow.push(value);
            } else if (field === 'allow' && value) {
                current.allow.push(value);
            } else if (field === 'crawl-delay') {
                const sec = Number.parseFloat(value);
                if (Number.isFinite(sec) && sec >= 0) {
                    current.crawlDelaySec = Math.min(sec, 30);
                }
            }
        }
    }

    const botLower = String(botName || 'maxresearchbot').toLowerCase();
    const specific = groups.filter(g => g.agents.some(a => a === botLower || (a !== '*' && botLower.includes(a))));
    const wildcard = groups.filter(g => g.agents.includes('*'));
    const chosen = specific.length > 0 ? specific : wildcard;

    const allow = [];
    const disallow = [];
    let crawlDelaySec = null;
    for (const g of chosen) {
        allow.push(...g.allow);
        disallow.push(...g.disallow);
        if (g.crawlDelaySec !== null) {
            crawlDelaySec = crawlDelaySec === null ? g.crawlDelaySec : Math.max(crawlDelaySec, g.crawlDelaySec);
        }
    }

    return { allow, disallow, crawlDelayMs: crawlDelaySec !== null ? Math.round(crawlDelaySec * 1000) : 0 };
}

export function evaluateRobotsRules(parsed, urlPath = '/') {
    const cleanPath = String(urlPath || '/');
    let bestAllow = -1;
    let bestDisallow = -1;
    let matchedRule = null;

    for (const rule of (parsed?.allow || [])) {
        if (ruleMatchesPath(rule, cleanPath) && rule.length > bestAllow) {
            bestAllow = rule.length;
        }
    }
    for (const rule of (parsed?.disallow || [])) {
        if (ruleMatchesPath(rule, cleanPath) && rule.length > bestDisallow) {
            bestDisallow = rule.length;
            matchedRule = rule;
        }
    }

    // Standard RFC 9309: longest match wins; Allow wins ties
    if (bestDisallow > bestAllow) {
        return {
            allowed: false,
            reason: `robots_disallow:${matchedRule}`,
            crawlDelayMs: parsed?.crawlDelayMs || 0
        };
    }
    return {
        allowed: true,
        reason: 'robots_allowed',
        crawlDelayMs: parsed?.crawlDelayMs || 0
    };
}

export class RobotsGuard {
    constructor({ fetchImpl = globalThis.fetch, lookupFn = null, checkDns = true, userAgent = 'MAXResearchBot/1.0' } = {}) {
        this.fetchImpl = fetchImpl;
        this.lookupFn = lookupFn;
        this.checkDns = checkDns;
        this.userAgent = userAgent;
        this.cache = new Map();
    }

    async canFetch(rawUrl, { signal = null } = {}) {
        let parsedUrl;
        try {
            parsedUrl = new URL(String(rawUrl || ''));
        } catch {
            return { allowed: false, reason: 'invalid_url', crawlDelayMs: 0 };
        }

        const origin = parsedUrl.origin;
        let rules = this.cache.get(origin);
        if (!rules) {
            const robotsUrl = `${origin}/robots.txt`;
            try {
                const res = await safeFetchWithRedirects(robotsUrl, {
                    fetchImpl: this.fetchImpl,
                    lookupFn: this.lookupFn,
                    checkDns: this.checkDns,
                    signal,
                    timeoutMs: 6000,
                    maxRedirects: 3,
                    maxBytes: MAX_ROBOTS_BYTES,
                    allowLocal: false,
                    headers: { 'User-Agent': this.userAgent }
                });
                if (res.ok) {
                    rules = parseRobotsTxt(res.text);
                } else if (res.blocked && res.dnsRebinding) {
                    return { allowed: false, reason: res.error || 'robots_ssrf_blocked', crawlDelayMs: 0 };
                } else if (res.status === 401 || res.status === 403) {
                    // RFC 9309: 401/403 on robots.txt can indicate full disallow or access restriction; fail safe only on 403? Standard treats 4xx as allow except explicit disallow.
                    rules = { allow: [], disallow: [], crawlDelayMs: 0 };
                } else {
                    rules = { allow: [], disallow: [], crawlDelayMs: 0 };
                }
            } catch {
                // Network error on robots.txt: proceed cautiously with default crawl delay
                rules = { allow: [], disallow: [], crawlDelayMs: 1000 };
            }
            this.cache.set(origin, rules);
        }

        const pathWithQuery = `${parsedUrl.pathname}${parsedUrl.search || ''}`;
        return evaluateRobotsRules(rules, pathWithQuery);
    }
}
