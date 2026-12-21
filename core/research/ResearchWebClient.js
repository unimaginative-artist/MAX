// ═══════════════════════════════════════════════════════════════════════════
// ResearchWebClient.js — Hardened web search & fetch client for ResearchAgent
// Enforces: SSRF + DNS rebinding, per-hop redirect & domain allowlist checks,
// robots.txt compliance, per-host rate limits, per-page & total job download
// byte caps, untrusted-content prompt-injection sanitization, and optional
// secret-free isolated browser worker escalation.
// ═══════════════════════════════════════════════════════════════════════════

import crypto from 'node:crypto';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {
    validateResolvedUrl,
    readBodyWithLimit,
    isThinJsShell,
    DEFAULT_MAX_REDIRECTS
} from '../../tools/UrlSafety.js';
import { sanitizeWebContent } from '../../tools/WebContentGuard.js';
import { WebTool, _extractLinksFromHtml } from '../../tools/WebTool.js';
import { RobotsGuard } from './RobotsGuard.js';
import { isDomainAllowedByScope, canonicalizeUrl } from './ResearchScope.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ISOLATED_BROWSER_WORKER = path.join(__dirname, 'isolated-browser-worker.mjs');

const RESEARCH_USER_AGENT = 'MAXResearchBot/1.0 (+https://local.max.research; evidence-bot)';

function sleep(ms) {
    if (!ms || ms <= 0) return Promise.resolve();
    return new Promise(resolve => setTimeout(resolve, ms));
}

function stripHtmlToText(html = '') {
    const titleMatch = String(html).match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const title = titleMatch ? titleMatch[1].replace(/\s+/g, ' ').trim() : '';

    const dateMatch =
        String(html).match(/<meta[^>]+(?:property|name)=["'](?:article:published_time|date|pubdate|DC\.date\.issued)["'][^>]+content=["']([^"']+)["']/i) ||
        String(html).match(/<time[^>]+datetime=["']([^"']+)["']/i);
    const publishedDate = dateMatch ? dateMatch[1].trim().slice(0, 32) : null;

    const text = String(html)
        .replace(/<script[\s\S]*?<\/script>/gi, ' ')
        .replace(/<style[\s\S]*?<\/style>/gi, ' ')
        .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
        .replace(/<!--[\s\S]*?-->/g, ' ')
        .replace(/<\/(?:p|div|li|tr|h[1-6]|section|article|blockquote|br)>/gi, '\n')
        .replace(/<[^>]+>/g, ' ')
        .replace(/&nbsp;/gi, ' ')
        .replace(/&amp;/gi, '&')
        .replace(/&lt;/gi, '<')
        .replace(/&gt;/gi, '>')
        .replace(/&quot;/gi, '"')
        .replace(/&#39;/gi, "'")
        .replace(/[ \t]+/g, ' ')
        .replace(/\n{3,}/g, '\n\n')
        .trim();

    return { title, publishedDate, text };
}

function runIsolatedBrowserWorker(url, scope, { timeoutMs = 15000, maxBytes = 1024 * 1024 } = {}) {
    return new Promise((resolve) => {
        // Strictly sanitized environment: zero API keys, zero Discord tokens, zero secrets
        const safeEnv = {
            PATH: process.env.PATH || '',
            SYSTEMROOT: process.env.SYSTEMROOT || '',
            TEMP: process.env.TEMP || process.env.TMP || '',
            TMP: process.env.TMP || process.env.TEMP || '',
            HOME: process.env.HOME || process.env.USERPROFILE || '',
            USERPROFILE: process.env.USERPROFILE || ''
        };
        const payload = JSON.stringify({ url, scope, timeoutMs, maxBytes });
        execFile(
            process.execPath,
            [ISOLATED_BROWSER_WORKER, payload],
            { env: safeEnv, timeout: timeoutMs + 5000, maxBuffer: Math.max(2 * 1024 * 1024, maxBytes * 2) },
            (err, stdout) => {
                if (err) return resolve({ ok: false, error: err.message });
                try {
                    resolve(JSON.parse(String(stdout || '').trim()));
                } catch {
                    resolve({ ok: false, error: 'Invalid isolated browser worker response' });
                }
            }
        );
    });
}

export class ResearchWebClient {
    constructor({
        fetchImpl = globalThis.fetch,
        searchImpl = null,
        lookupFn = null,
        checkDns = true,
        robotsGuard = null,
        browserWorker = null,
        enableBrowserFallback = false
    } = {}) {
        this.fetchImpl = fetchImpl;
        this.searchImpl = searchImpl;
        this.lookupFn = lookupFn;
        this.checkDns = checkDns;
        this.robotsGuard = robotsGuard || new RobotsGuard({
            fetchImpl,
            lookupFn,
            checkDns,
            userAgent: RESEARCH_USER_AGENT
        });
        this.browserWorker = browserWorker || runIsolatedBrowserWorker;
        this.enableBrowserFallback = enableBrowserFallback;
        this._hostLastFetchAt = new Map();
    }

    async _enforceRateLimit(hostname, minDelayMs) {
        if (!minDelayMs || minDelayMs <= 0) return;
        const last = this._hostLastFetchAt.get(hostname) || 0;
        const waitMs = (last + minDelayMs) - Date.now();
        if (waitMs > 0) await sleep(waitMs);
        this._hostLastFetchAt.set(hostname, Date.now());
    }

    async search(query, { scope = {}, limit = 8, signal = null } = {}) {
        try {
            const raw = this.searchImpl
                ? await this.searchImpl(query, { limit, signal, scope })
                : await WebTool.actions.search({ query, limit, signal });

            if (!raw || raw.success === false) {
                return {
                    ok: false,
                    query,
                    results: [],
                    skipped: [],
                    error: raw?.error || 'Search returned failure'
                };
            }

            const items = Array.isArray(raw.results) ? raw.results : [];
            const accepted = [];
            const skipped = [];

            for (const item of items) {
                const url = String(item?.url || '').trim();
                if (!url) continue;
                let hostname = '';
                try {
                    hostname = new URL(url).hostname.toLowerCase();
                } catch {
                    skipped.push({ url, reason: 'invalid_url' });
                    continue;
                }
                const domCheck = isDomainAllowedByScope(hostname, scope);
                if (!domCheck.allowed) {
                    skipped.push({ url, reason: domCheck.reason });
                    continue;
                }
                accepted.push({
                    url,
                    canonicalUrl: canonicalizeUrl(url),
                    title: String(item.title || '').trim(),
                    snippet: String(item.snippet || '').trim(),
                    domain: hostname
                });
            }

            return {
                ok: true,
                query,
                provider: raw.provider || 'web',
                results: accepted,
                skipped
            };
        } catch (err) {
            return {
                ok: false,
                query,
                results: [],
                skipped: [],
                error: err.message
            };
        }
    }

    /**
     * Fetch a single URL with full SSRF, DNS-rebinding, per-hop redirect + allowlist,
     * robots.txt, rate limit, download byte budget, and untrusted-content sanitization.
     */
    async fetchPage(rawUrl, {
        scope = {},
        remainingBytes = 8 * 1024 * 1024,
        signal = null,
        timeoutMs = 15000
    } = {}) {
        const maxPerPage = Math.min(
            Number(scope.maxBytesPerPage || 1024 * 1024),
            Math.max(0, Number(remainingBytes))
        );
        if (maxPerPage <= 0) {
            return { ok: false, blocked: true, status: 'skipped', reason: 'download_budget_exhausted', url: rawUrl };
        }

        let currentUrl = String(rawUrl || '').trim();
        let lastRobotsDelay = 0;

        for (let hop = 0; hop <= DEFAULT_MAX_REDIRECTS; hop++) {
            // 1. SSRF + DNS rebinding check
            const urlCheck = await validateResolvedUrl(currentUrl, {
                allowLocal: false,
                lookupFn: this.lookupFn
            });
            if (!urlCheck.valid) {
                return {
                    ok: false,
                    blocked: true,
                    status: 'blocked',
                    reason: urlCheck.error || 'ssrf_blocked',
                    url: currentUrl
                };
            }

            // 2. Domain allowlist/denylist check on EVERY hop
            const domainCheck = isDomainAllowedByScope(urlCheck.hostname, scope);
            if (!domainCheck.allowed) {
                return {
                    ok: false,
                    blocked: true,
                    status: 'blocked',
                    reason: domainCheck.reason,
                    url: currentUrl
                };
            }

            // 3. robots.txt enforcement
            const robots = await this.robotsGuard.canFetch(urlCheck.url, { signal });
            if (!robots.allowed) {
                return {
                    ok: false,
                    blocked: true,
                    status: 'blocked',
                    reason: robots.reason,
                    url: urlCheck.url
                };
            }
            lastRobotsDelay = Math.max(Number(scope.rateLimitMs || 0), Number(robots.crawlDelayMs || 0));

            // 4. Per-host rate limit
            await this._enforceRateLimit(urlCheck.hostname, lastRobotsDelay);

            // 5. Fetch with manual redirect handling
            let res;
            try {
                const timerSignal = AbortSignal.timeout(timeoutMs);
                const composed = (signal && typeof AbortSignal.any === 'function')
                    ? AbortSignal.any([timerSignal, signal])
                    : timerSignal;
                res = await this.fetchImpl(urlCheck.url, {
                    method: 'GET',
                    redirect: 'manual',
                    signal: composed,
                    headers: {
                        'User-Agent': RESEARCH_USER_AGENT,
                        'Accept': 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.5'
                    }
                });
            } catch (err) {
                return {
                    ok: false,
                    status: 'failed',
                    reason: err.name === 'AbortError' || /timeout/i.test(err.message) ? 'fetch_timeout' : `fetch_error:${err.message}`,
                    url: urlCheck.url
                };
            }

            if (res.status >= 300 && res.status < 400) {
                const loc = res.headers?.get?.('location');
                try { res?.body?.destroy?.(); } catch {}
                try { await res?.body?.cancel?.(); } catch {}
                if (!loc) {
                    return { ok: false, status: 'failed', httpStatus: res.status, reason: `redirect_without_location:${res.status}`, url: urlCheck.url };
                }
                if (hop === DEFAULT_MAX_REDIRECTS) {
                    return { ok: false, blocked: true, status: 'blocked', reason: 'too_many_redirects', url: urlCheck.url };
                }
                try {
                    currentUrl = new URL(loc, urlCheck.url).toString();
                } catch {
                    return { ok: false, blocked: true, status: 'blocked', reason: 'invalid_redirect_url', url: loc };
                }
                continue;
            }

            if (!res.ok) {
                try { res?.body?.destroy?.(); } catch {}
                return {
                    ok: false,
                    status: 'failed',
                    httpStatus: res.status,
                    reason: `http_${res.status}`,
                    url: urlCheck.url
                };
            }

            // 6. Enforce download byte cap while streaming
            const body = await readBodyWithLimit(res, maxPerPage);
            if (!body.ok) {
                return {
                    ok: false,
                    blocked: true,
                    oversized: true,
                    status: 'skipped',
                    httpStatus: res.status,
                    reason: body.error || 'download_limit_exceeded',
                    url: urlCheck.url
                };
            }

            const contentType = String(res.headers?.get?.('content-type') || 'text/html').toLowerCase();
            let title = '';
            let publishedDate = null;
            let rawText = body.text;
            let links = [];

            if (contentType.includes('html') || contentType.includes('xml')) {
                const parsed = stripHtmlToText(body.text);
                title = parsed.title;
                publishedDate = parsed.publishedDate;
                rawText = parsed.text;
                links = _extractLinksFromHtml(body.text, urlCheck.url, { sameOrigin: false, limit: 40 })
                    .map(l => ({ url: l.url, text: l.text }));

                // Optional isolated browser escalation for thin JS shells
                if (this.enableBrowserFallback && isThinJsShell(rawText, body.text)) {
                    const rendered = await this.browserWorker(urlCheck.url, scope, { timeoutMs, maxBytes: maxPerPage });
                    if (rendered?.ok && rendered.text && rendered.text.length > rawText.length) {
                        title = rendered.title || title;
                        rawText = rendered.text;
                        links = Array.isArray(rendered.links) ? rendered.links : links;
                    }
                }
            }

            // 7. Treat ALL web content as untrusted data — strip invisible chars & redact prompt injections
            const guard = sanitizeWebContent(rawText, { url: urlCheck.url, contentType });
            const contentHash = crypto.createHash('sha256').update(guard.text).digest('hex');

            return {
                ok: true,
                status: 'read',
                url: urlCheck.url,
                canonicalUrl: canonicalizeUrl(urlCheck.url),
                domain: urlCheck.hostname,
                httpStatus: res.status,
                contentType,
                title,
                publishedDate,
                bytesDownloaded: body.bytes,
                contentHash,
                text: guard.text,
                securityVerdict: guard.verdict,
                injectionFindings: guard.findings,
                links
            };
        }

        return { ok: false, blocked: true, status: 'blocked', reason: 'too_many_redirects', url: currentUrl };
    }
}
