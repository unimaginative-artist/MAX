// ═══════════════════════════════════════════════════════════════════════════
// WebTool.js — web search and page fetch
// Search: DuckDuckGo HTML scraping (actual results, not the limited instant API)
// Fetch: smart HTML→text extraction that preserves structure
// Cache: 10-minute in-memory cache to avoid re-fetching the same pages
// ═══════════════════════════════════════════════════════════════════════════

import fetch from 'node-fetch';
import {
    validateExternalUrl,
    validateResolvedUrl,
    isThinJsShell,
    isGoogleNewsRedirectUrl,
    resolveRedirectUrl,
    safeFetchWithRedirects,
    readBodyWithLimit,
    hasCustomDnsLookup,
    DEFAULT_MAX_RESPONSE_BYTES
} from './UrlSafety.js';
import { sanitizeWebContent } from './WebContentGuard.js';

function _shouldCheckDns() {
    return hasCustomDnsLookup() || _fetchImpl === fetch;
}

function _formatGuardPayload(guard) {
    return {
        verdict: guard.verdict,
        riskScore: guard.riskScore,
        quarantined: guard.quarantined,
        findings: guard.findings
    };
}

// 10-minute LRU cache (capped at MAX_CACHE_ENTRIES) + 15m Brave 429 cooldown
export const MAX_CACHE_ENTRIES = 200;
const _cache   = new Map();
const CACHE_MS = 10 * 60 * 1000;
let _braveCooldownUntil = 0;

let _fetchImpl = fetch;
export function setFetchImpl(fn) {
    _fetchImpl = typeof fn === 'function' ? fn : fetch;
}

let _browserRenderer = null;
export function setBrowserRenderer(fn) {
    _browserRenderer = typeof fn === 'function' ? fn : null;
}

export function _clearWebCache() {
    _cache.clear();
}

async function _getBrowserRenderer() {
    if (_browserRenderer) return _browserRenderer;
    const { BrowserTool } = await import('./BrowserTool.js');
    return BrowserTool.actions.renderPage;
}

function _withTimeoutSignal(timeoutMs, callerSignal = null) {
    const timer = AbortSignal.timeout(timeoutMs);
    if (callerSignal && typeof AbortSignal.any === 'function') {
        return AbortSignal.any([timer, callerSignal]);
    }
    return timer;
}

function _cached(key, fn, { signal = null } = {}) {
    const hit = _cache.get(key);
    if (hit) {
        if (Date.now() - hit.ts < CACHE_MS) {
            // Refresh recency for LRU eviction
            _cache.delete(key);
            _cache.set(key, hit);
            return Promise.resolve(hit.value);
        }
        _cache.delete(key);
    }
    return fn().then(val => {
        if (val?.success !== false && !signal?.aborted) {
            _cache.delete(key);
            while (_cache.size >= MAX_CACHE_ENTRIES) {
                const oldestKey = _cache.keys().next().value;
                if (oldestKey === undefined) break;
                _cache.delete(oldestKey);
            }
            _cache.set(key, { value: val, ts: Date.now() });
        }
        return val;
    });
}

function _decodeEntities(str = '') {
    return String(str || '')
        .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
        .replace(/<[^>]+>/g, '')
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'")
        .replace(/&nbsp;/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
}

export function _parseRssResults(xml, maxResults = 6) {
    const results = [];
    const items = String(xml || '').match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || [];
    for (const item of items) {
        if (results.length >= maxResults) break;
        const titleM = item.match(/<title>([\s\S]*?)<\/title>/i);
        const linkM  = item.match(/<link>([\s\S]*?)<\/link>/i);
        const descM  = item.match(/<description>([\s\S]*?)<\/description>/i);
        const srcM   = item.match(/<source\b[^>]*\burl=["'](https?:\/\/[^"']+)["'][^>]*>/i);
        const title  = _decodeEntities(titleM?.[1] || '');
        const url    = _decodeEntities(linkM?.[1] || '');
        const snippet = _decodeEntities(descM?.[1] || '');
        if (!title || !/^https?:\/\//i.test(url)) continue;
        const entry = { title, snippet, url };
        if (srcM?.[1]) entry.sourceUrl = _decodeEntities(srcM[1]);
        results.push(entry);
    }
    return results;
}

// Strip HTML down to readable text while preserving useful structure
export function _htmlToText(html, maxChars = 8000) {
    return html
        // Remove noise blocks entirely
        .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
        .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
        .replace(/<nav[^>]*>[\s\S]*?<\/nav>/gi, '')
        .replace(/<footer[^>]*>[\s\S]*?<\/footer>/gi, '')
        .replace(/<header[^>]*>[\s\S]*?<\/header>/gi, '')
        .replace(/<!--[\s\S]*?-->/g, '')
        // Preserve structure with newlines
        .replace(/<br\s*\/?>/gi, '\n')
        .replace(/<\/?(h[1-6]|p|li|tr|div|section|article)[^>]*>/gi, '\n')
        // Strip remaining tags
        .replace(/<[^>]+>/g, '')
        // Decode common HTML entities
        .replace(/&amp;/g,  '&')
        .replace(/&lt;/g,   '<')
        .replace(/&gt;/g,   '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g,  "'")
        .replace(/&nbsp;/g, ' ')
        // Normalize whitespace
        .replace(/[ \t]{2,}/g, ' ')
        .replace(/\n{3,}/g,    '\n\n')
        .trim()
        .slice(0, maxChars);
}

// Parse DuckDuckGo HTML search results page
export function _parseDDGResults(html, maxResults) {
    const results = [];

    // Extract result blocks — DDG wraps each in a <div class="result">
    const blocks = html.match(/<div[^>]+class="[^"]*result[^"]*"[^>]*>[\s\S]*?(?=<div[^>]+class="[^"]*result[^"]*"|$)/g) || [];

    for (const block of blocks) {
        if (results.length >= maxResults) break;

        // Title + URL from <a> with class result__a
        const linkMatch  = block.match(/<a[^>]+class="[^"]*result__a[^"]*"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
        // Snippet from result__snippet
        const snipMatch  = block.match(/class="[^"]*result__snippet[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span|a)>/i);

        if (!linkMatch) continue;

        const rawHref = linkMatch[1];
        let url = rawHref;
        const uddgMatch = rawHref.match(/[?&]uddg=([^&]+)/i);
        if (uddgMatch) {
            try { url = decodeURIComponent(uddgMatch[1]); } catch { url = rawHref; }
        }
        const title   = linkMatch[2].replace(/<[^>]+>/g, '').trim();
        const snippet = snipMatch ? snipMatch[1].replace(/<[^>]+>/g, '').replace(/&[a-z]+;/g, ' ').trim() : '';

        // Skip DDG internal links
        if (!url.startsWith('http') || url.includes('duckduckgo.com')) continue;

        results.push({ title, snippet, url });
    }

    return results;
}

const BINARY_EXT_RE = /\.(?:png|jpe?g|gif|webp|svg|ico|pdf|zip|tar|gz|mp4|mp3|wav|woff2?|ttf|eot|exe|dmg|bin)(?:\?.*)?$/i;

/**
 * Extract, resolve, deduplicate, and filter hyperlinks from raw HTML.
 */
export function _extractLinksFromHtml(html = '', baseUrl = 'https://example.com', { sameOrigin = false, limit = 50 } = {}) {
    let base;
    try {
        base = new URL(baseUrl);
    } catch {
        return [];
    }

    const max = Math.max(1, Math.min(Number(limit) || 50, 200));
    const links = [];
    const seen = new Set();
    const anchorRe = /<a\b[^>]*\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'<>`]+))[^>]*>([\s\S]*?)<\/a>/gi;

    let match;
    while ((match = anchorRe.exec(String(html || ''))) !== null) {
        if (links.length >= max) break;
        const rawHref = (match[1] ?? match[2] ?? match[3] ?? '').trim();
        if (!rawHref || rawHref.startsWith('#') || /^(?:javascript|mailto|tel|data):/i.test(rawHref)) continue;

        let resolved;
        try {
            resolved = new URL(rawHref, base);
        } catch {
            continue;
        }
        if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') continue;
        resolved.hash = '';

        if (sameOrigin && resolved.origin !== base.origin) continue;
        const href = resolved.toString();
        if (seen.has(href)) continue;
        seen.add(href);

        const text = _decodeEntities(match[4] || '') || resolved.pathname || href;
        links.push({ text, url: href });
    }

    return links;
}

/**
 * Extract structured HTML tables with headers, rows, and a compact Markdown preview.
 */
export function _extractTablesFromHtml(html = '', { maxTables = 5, maxRows = 50 } = {}) {
    const tableCap = Math.max(1, Math.min(Number(maxTables) || 5, 20));
    const rowCap = Math.max(1, Math.min(Number(maxRows) || 50, 200));
    const tables = [];
    const tableRe = /<table\b[^>]*>([\s\S]*?)<\/table>/gi;
    const escapeCell = (val) => String(val ?? '').replace(/\|/g, '\\|');

    let tableMatch;
    while ((tableMatch = tableRe.exec(String(html || ''))) !== null) {
        if (tables.length >= tableCap) break;
        const tableHtml = tableMatch[1];
        let headers = [];
        const rows = [];
        const trRe = /<tr\b[^>]*>([\s\S]*?)<\/tr>/gi;

        let trMatch;
        while ((trMatch = trRe.exec(tableHtml)) !== null) {
            const cells = [];
            const cellRe = /<(th|td)\b[^>]*>([\s\S]*?)<\/\1>/gi;
            let cellMatch;
            while ((cellMatch = cellRe.exec(trMatch[1])) !== null) {
                cells.push({
                    tag: cellMatch[1].toLowerCase(),
                    val: _decodeEntities(cellMatch[2])
                });
            }
            if (cells.length === 0 || cells.every(c => !c.val)) continue;

            if (headers.length === 0 && cells.every(c => c.tag === 'th')) {
                headers = cells.map(c => c.val);
            } else if (rows.length < rowCap) {
                rows.push(cells.map(c => c.val));
            }
        }

        if (headers.length === 0 && rows.length === 0) continue;

        const cols = Math.max(headers.length, ...rows.map(r => r.length), 1);
        const mdHeader = headers.length > 0
            ? Array.from({ length: cols }, (_, i) => escapeCell(headers[i] ?? ''))
            : Array.from({ length: cols }, (_, i) => `Col ${i + 1}`);
        const mdLines = [
            `| ${mdHeader.join(' | ')} |`,
            `| ${Array(cols).fill('---').join(' | ')} |`
        ];
        for (const r of rows.slice(0, 25)) {
            mdLines.push(`| ${Array.from({ length: cols }, (_, i) => escapeCell(r[i] ?? '')).join(' | ')} |`);
        }

        tables.push({
            headers,
            rows,
            rowCount: rows.length,
            markdown: mdLines.join('\n')
        });
    }

    return tables;
}

async function _fetchRawHtml(url, { signal = null, allowLocal = false } = {}) {
    try {
        const res = await safeFetchWithRedirects(url, {
            fetchImpl: _fetchImpl,
            signal,
            timeoutMs: 15000,
            maxBytes: DEFAULT_MAX_RESPONSE_BYTES,
            allowLocal,
            checkDns: _shouldCheckDns(),
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,*/*;q=0.8'
            }
        });
        if (!res.ok) {
            return {
                success: false,
                url: res.url || url,
                error: res.error || `HTTP ${res.status}`,
                blocked: !!res.blocked,
                oversized: !!res.oversized,
                dnsRebinding: !!res.dnsRebinding
            };
        }
        return { success: true, url: res.url || url, html: res.text };
    } catch (err) {
        return { success: false, url, error: err.message };
    }
}

export const WebTool = {
    name: 'web',
    description: 'The Odyssey Gateway — Web search, 3-tier scraping, structured link/table extraction & bounded crawling.',

    actions: {
        async search({ query, limit, maxResults = 6, signal = null }) {
            const count = Number(limit || maxResults) || 6;
            const encoded = encodeURIComponent(String(query || '').trim());
            if (!encoded) return { success: false, query, error: 'query required' };

            return _cached(`search:${query}:${count}`, async () => {
                // ── Layer 1: Priority Search (Brave — respects 429 cooldown) ──
                if (process.env.BRAVE_SEARCH_API_KEY && Date.now() >= _braveCooldownUntil) {
                    try {
                        const res = await _fetchImpl(`https://api.search.brave.com/res/v1/web/search?q=${encoded}&count=${count}`, {
                            headers: { 'X-Subscription-Token': process.env.BRAVE_SEARCH_API_KEY },
                            signal: _withTimeoutSignal(10000, signal)
                        });
                        if (res.status === 429) {
                            _braveCooldownUntil = Date.now() + 15 * 60 * 1000;
                            console.warn('[Odyssey] Brave Search hit HTTP 429 quota — cooling down 15m and failing over.');
                        } else if (res.ok) {
                            const data = await res.json();
                            const results = (data.web?.results || []).slice(0, count).map(r => ({
                                title: r.title,
                                snippet: r.description,
                                url: r.url
                            }));
                            if (results.length > 0) return { success: true, query, source: 'brave', results };
                        }
                    } catch (err) { console.warn(`[Odyssey] Brave search failed: ${err.message}`); }
                }

                const tryGoogleNewsRss = async () => {
                    try {
                        const res = await _fetchImpl(`https://news.google.com/rss/search?q=${encoded}&hl=en-US&gl=US&ceid=US:en`, {
                            signal: _withTimeoutSignal(10000, signal),
                            headers: { 'User-Agent': 'MAX-Agent/1.0' }
                        });
                        if (!res.ok) return null;
                        const results = _parseRssResults(await res.text(), count);
                        return results.length > 0 ? { success: true, query, source: 'google-news-rss', results } : null;
                    } catch { return null; }
                };

                const tryBingRss = async () => {
                    try {
                        const res = await _fetchImpl(`https://www.bing.com/search?format=rss&q=${encoded}`, {
                            signal: _withTimeoutSignal(10000, signal),
                            headers: {
                                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                                'Accept': 'application/rss+xml, application/xml, text/xml'
                            }
                        });
                        if (!res.ok) return null;
                        const results = _parseRssResults(await res.text(), count);
                        return results.length > 0 ? { success: true, query, source: 'bing-rss', results } : null;
                    } catch { return null; }
                };

                const tryDdgHtml = async () => {
                    try {
                        const res = await _fetchImpl(`https://html.duckduckgo.com/html/?q=${encoded}`, {
                            signal: _withTimeoutSignal(10000, signal),
                            headers: {
                                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                                'Accept': 'text/html'
                            }
                        });
                        // Only parse HTTP 200 search pages; skip 202 anti-bot challenge responses cleanly
                        if (res.status !== 200) return null;
                        const results = _parseDDGResults(await res.text(), count);
                        return results.length > 0 ? { success: true, query, source: 'odyssey-ddg', results } : null;
                    } catch { return null; }
                };

                const tryPublicApis = async () => {
                    const combined = [];
                    try {
                        const [hnRes, wikiRes] = await Promise.all([
                            _fetchImpl(`https://hn.algolia.com/api/v1/search?query=${encoded}&hitsPerPage=${count}`, {
                                signal: _withTimeoutSignal(8000, signal)
                            }).catch(() => null),
                            _fetchImpl(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encoded}&srlimit=${count}&format=json`, {
                                signal: _withTimeoutSignal(8000, signal),
                                headers: { 'User-Agent': 'MAX-Agent/1.0' }
                            }).catch(() => null)
                        ]);
                        if (hnRes?.ok) {
                            const hn = await hnRes.json().catch(() => null);
                            for (const hit of (hn?.hits || [])) {
                                const url = hit.url || (hit.objectID ? `https://news.ycombinator.com/item?id=${hit.objectID}` : '');
                                if (hit.title && url) {
                                    combined.push({ title: hit.title, snippet: hit.story_text || `HN discussion (${hit.points || 0} pts)`, url });
                                }
                            }
                        }
                        if (wikiRes?.ok) {
                            const wk = await wikiRes.json().catch(() => null);
                            for (const item of (wk?.query?.search || [])) {
                                const url = `https://en.wikipedia.org/wiki/${encodeURIComponent(String(item.title || '').replace(/ /g, '_'))}`;
                                combined.push({ title: item.title, snippet: _decodeEntities(item.snippet || ''), url });
                            }
                        }
                    } catch { /* non-fatal */ }
                    return combined.length > 0
                        ? { success: true, query, source: 'public-json', results: combined.slice(0, count) }
                        : null;
                };

                const isNewsQuery = /\b(?:news|breaking|today|latest|current|headline|surprise)\b/i.test(query);
                const waterfall = isNewsQuery
                    ? [tryGoogleNewsRss, tryBingRss, tryDdgHtml, tryPublicApis]
                    : [tryBingRss, tryGoogleNewsRss, tryDdgHtml, tryPublicApis];

                for (const layer of waterfall) {
                    if (signal?.aborted) break;
                    const out = await layer();
                    if (out?.success && out.results?.length > 0) return out;
                }

                return { success: false, query, error: 'All search layers failed' };
            }, { signal });
        },

        async fetch({ url, maxChars = 15000, signal = null, allowLocal = false, noBrowserFallback = false } = {}) {
            const check = validateExternalUrl(url, { allowLocal });
            if (!check.valid) {
                return { success: false, url, error: check.error, blocked: true };
            }

            const cacheKey = `fetch:${check.normalizedUrl || check.url}:${maxChars}:${allowLocal ? 'local' : 'ext'}:${noBrowserFallback ? 'nob' : 'bf'}`;
            return _cached(cacheKey, async () => {
                let targetUrl = check.url;
                if (!allowLocal && _shouldCheckDns()) {
                    const dnsCheck = await validateResolvedUrl(targetUrl, { allowLocal });
                    if (!dnsCheck.valid) {
                        return {
                            success: false,
                            url: targetUrl,
                            error: dnsCheck.error,
                            blocked: !!dnsCheck.blocked,
                            dnsRebinding: !!dnsCheck.dnsRebinding
                        };
                    }
                }

                if (isGoogleNewsRedirectUrl(targetUrl)) {
                    const unwrapped = await resolveRedirectUrl(targetUrl, { fetchImpl: _fetchImpl, signal });
                    if (unwrapped.resolved) {
                        targetUrl = unwrapped.url;
                        if (!allowLocal && _shouldCheckDns()) {
                            const postUnwrapDns = await validateResolvedUrl(targetUrl, { allowLocal });
                            if (!postUnwrapDns.valid) {
                                return {
                                    success: false,
                                    url: targetUrl,
                                    error: postUnwrapDns.error,
                                    blocked: !!postUnwrapDns.blocked,
                                    dnsRebinding: !!postUnwrapDns.dnsRebinding
                                };
                            }
                        }
                    }
                }

                // ── Tier 1: Jina Reader Protocol (Clean Markdown, skipped for allowLocal) ──
                let jinaError = null;
                if (!allowLocal) {
                    try {
                        console.log(`  [Odyssey] 🌀 Deep Scrape: ${targetUrl}`);
                        const readerUrl = `https://r.jina.ai/${targetUrl}`;
                        const res = await _fetchImpl(readerUrl, {
                            signal: _withTimeoutSignal(20000, signal),
                            headers: {
                                'Accept': 'text/plain',
                                'X-No-Cache': 'true'
                            }
                        });

                        if (res.ok) {
                            const body = await readBodyWithLimit(res, DEFAULT_MAX_RESPONSE_BYTES);
                            if (!body.ok) {
                                jinaError = body.error;
                            } else {
                                const markdown = body.text;
                                if (markdown.trim().length > 0 && !isThinJsShell(markdown)) {
                                    const guard = sanitizeWebContent(markdown, { url: targetUrl });
                                    return {
                                        success: true,
                                        url: targetUrl,
                                        content: guard.text.slice(0, maxChars),
                                        method: 'jina-odyssey',
                                        length: guard.text.length,
                                        security: _formatGuardPayload(guard)
                                    };
                                }
                                jinaError = 'Jina returned empty or thin JS shell';
                            }
                        } else {
                            let body = '';
                            try { body = (await res.text()).slice(0, 200); } catch (_) { /* body unreadable */ }
                            jinaError = `HTTP ${res.status}: ${body}`;
                        }
                    } catch (err) {
                        jinaError = err.message;
                        console.warn(`[Odyssey] Jina scrape failed: ${err.message}. Falling back...`);
                    }
                }

                // ── Tier 2: Direct HTTP Fetch (per-hop SSRF + DNS + 2MB stream cap) ─────
                let httpError = null;
                let thinShellFallbackText = '';
                let thinShellSecurity = null;
                if (!signal?.aborted) {
                    try {
                        const res = await safeFetchWithRedirects(targetUrl, {
                            fetchImpl: _fetchImpl,
                            signal,
                            timeoutMs: 15000,
                            maxBytes: DEFAULT_MAX_RESPONSE_BYTES,
                            allowLocal,
                            checkDns: _shouldCheckDns(),
                            headers: {
                                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.9,*/*;q=0.8'
                            }
                        });

                        if (res.blocked) {
                            return {
                                success: false,
                                url: res.url || targetUrl,
                                error: res.error,
                                blocked: true,
                                oversized: !!res.oversized,
                                dnsRebinding: !!res.dnsRebinding
                            };
                        }

                        if (res.ok) {
                            targetUrl = res.url || targetUrl;
                            const contentType = res.headers?.get?.('content-type') || '';
                            if (/application\/(?:[\w.+-]+\+)?json/i.test(contentType)) {
                                const guard = sanitizeWebContent(res.text, { url: targetUrl, contentType });
                                return {
                                    success: true,
                                    url: targetUrl,
                                    content: guard.text.slice(0, maxChars),
                                    method: 'http-json',
                                    contentType,
                                    length: guard.text.length,
                                    security: _formatGuardPayload(guard)
                                };
                            }

                            const text = _htmlToText(res.text, maxChars);
                            const guard = sanitizeWebContent(text, { url: targetUrl });
                            if (!isThinJsShell(text, res.text) || noBrowserFallback) {
                                return {
                                    success: true,
                                    url: targetUrl,
                                    content: guard.text.slice(0, maxChars),
                                    method: 'browser-mimic',
                                    length: guard.text.length,
                                    security: _formatGuardPayload(guard)
                                };
                            }
                            thinShellFallbackText = guard.text;
                            thinShellSecurity = _formatGuardPayload(guard);
                        } else {
                            httpError = res.error || `HTTP ${res.status}`;
                        }
                    } catch (err) {
                        httpError = err.message;
                    }
                }

                // ── Tier 3: Headless Playwright Fallback (JS SPAs / 403s) ──────────────────
                let browserError = null;
                if (!noBrowserFallback && !signal?.aborted) {
                    try {
                        const renderer = await _getBrowserRenderer();
                        const rendered = await renderer({ url: targetUrl, maxChars, allowLocal });
                        if (rendered?.success && String(rendered.content || '').trim().length > 0) {
                            const guard = sanitizeWebContent(rendered.content, { url: rendered.url || targetUrl });
                            return {
                                success: true,
                                url: rendered.url || targetUrl,
                                title: rendered.title,
                                content: guard.text.slice(0, maxChars),
                                method: 'playwright-fallback',
                                length: guard.text.length,
                                security: _formatGuardPayload(guard)
                            };
                        }
                        browserError = rendered?.error || 'empty render';
                    } catch (err) {
                        browserError = err.message;
                    }
                }

                if (thinShellFallbackText) {
                    return {
                        success: true,
                        url: targetUrl,
                        content: thinShellFallbackText,
                        method: 'browser-mimic',
                        warning: 'thin-js-shell',
                        browserError,
                        security: thinShellSecurity
                    };
                }

                return {
                    success: false,
                    url: targetUrl,
                    error: httpError || jinaError || browserError || 'Fetch failed',
                    jinaError,
                    browserError
                };
            }, { signal });
        },

        async scrape({ url, query, maxChars = 8000, signal = null, allowLocal = false } = {}) {
            if (url) {
                return await WebTool.actions.fetch({ url, maxChars, signal, allowLocal });
            }
            if (query) {
                return await WebTool.actions.research({ query, maxChars, signal });
            }
            return { success: false, error: 'url or query required for web:scrape' };
        },

        // Convenience: search then fetch the top result's content
        async research({ query, maxChars = 6000, signal = null }) {
            const searched = await WebTool.actions.search({ query, maxResults: 3, signal });
            if (!searched.success || searched.results.length === 0) {
                return { success: false, query, error: 'No results found' };
            }

            let primary = searched.results[0];
            let page = await WebTool.actions.fetch({ url: primary.url, maxChars, signal });

            // If a Google News wrapper still fails to resolve/scrape, try next search result cleanly
            if (!page?.success && isGoogleNewsRedirectUrl(primary.url)) {
                const alt = searched.results.slice(1).find(r => !isGoogleNewsRedirectUrl(r.url));
                if (alt) {
                    const altPage = await WebTool.actions.fetch({ url: alt.url, maxChars, signal });
                    if (altPage?.success) {
                        primary = alt;
                        page = altPage;
                    }
                }
            }

            const others = searched.results.slice(1).map(r => `• ${r.title}: ${r.snippet}`).join('\n');

            return {
                success:  true,
                query,
                primary:  { ...primary, url: page?.url || primary.url, content: page?.content || primary.snippet },
                related:  others,
                allUrls:  searched.results.map(r => r.url)
            };
        },

        async extractLinks({ url, sameOrigin = false, limit = 50, allowLocal = false, signal = null } = {}) {
            const raw = await _fetchRawHtml(url, { signal, allowLocal });
            if (!raw.success) return raw;
            const safeRawLinks = _extractLinksFromHtml(raw.html, raw.url, { sameOrigin, limit })
                .filter(l => validateExternalUrl(l.url, { allowLocal }).valid);

            let maxRisk = 0;
            const allFindings = [];
            const links = safeRawLinks.map(l => {
                const g = sanitizeWebContent(l.text, { url: l.url });
                if (g.riskScore > maxRisk) maxRisk = g.riskScore;
                if (g.findings.length > 0) allFindings.push(...g.findings);
                return { text: g.text, url: l.url };
            });
            const hasCritical = allFindings.some(f => f.severity === 'critical');
            const verdict = (maxRisk >= 50 || hasCritical) ? 'hostile' : (maxRisk >= 20 ? 'suspicious' : 'clean');
            return {
                success: true,
                url: raw.url,
                count: links.length,
                links,
                security: { verdict, riskScore: maxRisk, quarantined: allFindings.length > 0, findings: allFindings }
            };
        },

        async extractTables({ url, maxTables = 5, maxRows = 50, allowLocal = false, signal = null } = {}) {
            const raw = await _fetchRawHtml(url, { signal, allowLocal });
            if (!raw.success) return raw;
            const parsedTables = _extractTablesFromHtml(raw.html, { maxTables, maxRows });

            let maxRisk = 0;
            const allFindings = [];
            const sanitizeCell = (v) => {
                const g = sanitizeWebContent(v, { url: raw.url });
                if (g.riskScore > maxRisk) maxRisk = g.riskScore;
                if (g.findings.length > 0) allFindings.push(...g.findings);
                return g.text;
            };

            const tables = parsedTables.map(t => ({
                headers: t.headers.map(sanitizeCell),
                rows: t.rows.map(r => r.map(sanitizeCell)),
                rowCount: t.rowCount,
                markdown: sanitizeWebContent(t.markdown, { url: raw.url }).text
            }));
            const hasCritical = allFindings.some(f => f.severity === 'critical');
            const verdict = (maxRisk >= 50 || hasCritical) ? 'hostile' : (maxRisk >= 20 ? 'suspicious' : 'clean');
            return {
                success: true,
                url: raw.url,
                count: tables.length,
                tables,
                security: { verdict, riskScore: maxRisk, quarantined: allFindings.length > 0, findings: allFindings }
            };
        },

        async crawl({ url, maxPages = 5, maxCharsPerPage = 4000, delayMs = 250, allowLocal = false, noBrowserFallback = false, signal = null } = {}) {
            const check = validateExternalUrl(url, { allowLocal });
            if (!check.valid) return { success: false, url, error: check.error, blocked: true };

            const pageLimit = Math.min(Math.max(1, Number(maxPages) || 5), 10);
            const politeDelay = Math.max(0, Math.min(Number(delayMs ?? 250), 2000));

            const rootPage = await WebTool.actions.fetch({ url: check.url, maxChars: maxCharsPerPage, signal, allowLocal, noBrowserFallback });
            if (!rootPage?.success) {
                return {
                    success: false,
                    rootUrl: check.url,
                    pagesScraped: 0,
                    maxPages: pageLimit,
                    pages: [],
                    errors: [{ url: check.url, error: rootPage?.error || 'Root fetch failed' }]
                };
            }

            const pages = [{ url: rootPage.url || check.url, method: rootPage.method, content: rootPage.content }];
            const errors = [];
            const visited = new Set([check.normalizedUrl || check.url, rootPage.url || check.url]);

            if (pageLimit > 1 && !signal?.aborted) {
                const linksRes = await WebTool.actions.extractLinks({ url: check.url, sameOrigin: true, limit: 50, allowLocal, signal });
                for (const link of (linksRes?.links || [])) {
                    if (pages.length >= pageLimit || signal?.aborted) break;
                    if (visited.has(link.url) || BINARY_EXT_RE.test(link.url)) continue;
                    visited.add(link.url);

                    if (politeDelay > 0) {
                        await new Promise(resolve => setTimeout(resolve, politeDelay));
                    }
                    if (signal?.aborted) break;

                    const sub = await WebTool.actions.fetch({ url: link.url, maxChars: maxCharsPerPage, signal, allowLocal, noBrowserFallback });
                    if (sub?.success) {
                        if (sub.url) visited.add(sub.url);
                        pages.push({ url: sub.url || link.url, method: sub.method, content: sub.content });
                    } else {
                        errors.push({ url: link.url, error: sub?.error || 'Fetch failed' });
                    }
                }
            }

            return {
                success: true,
                rootUrl: check.url,
                pagesScraped: pages.length,
                maxPages: pageLimit,
                pages,
                errors
            };
        }
    }
};
