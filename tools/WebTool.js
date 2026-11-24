// ═══════════════════════════════════════════════════════════════════════════
// WebTool.js — web search and page fetch
// Search: DuckDuckGo HTML scraping (actual results, not the limited instant API)
// Fetch: smart HTML→text extraction that preserves structure
// Cache: 10-minute in-memory cache to avoid re-fetching the same pages
// ═══════════════════════════════════════════════════════════════════════════

import fetch from 'node-fetch';
import {
    validateExternalUrl,
    isThinJsShell,
    isGoogleNewsRedirectUrl,
    resolveRedirectUrl
} from './UrlSafety.js';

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

export const WebTool = {
    name: 'web',
    description: 'The Odyssey Gateway — High-fidelity web search and deep Markdown scraping.',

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
                if (isGoogleNewsRedirectUrl(targetUrl)) {
                    const unwrapped = await resolveRedirectUrl(targetUrl, { fetchImpl: _fetchImpl, signal });
                    if (unwrapped.resolved) targetUrl = unwrapped.url;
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
                            const markdown = await res.text();
                            if (markdown.trim().length > 0 && !isThinJsShell(markdown)) {
                                return {
                                    success: true,
                                    url: targetUrl,
                                    content: markdown.slice(0, maxChars),
                                    method: 'jina-odyssey',
                                    length: markdown.length
                                };
                            }
                            jinaError = 'Jina returned empty or thin JS shell';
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

                // ── Tier 2: Direct HTTP Fetch (JSON passthrough or _htmlToText) ───────────
                let httpError = null;
                let thinShellFallbackText = '';
                if (!signal?.aborted) {
                    try {
                        const res = await _fetchImpl(targetUrl, {
                            signal: _withTimeoutSignal(15000, signal),
                            headers: {
                                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.9,*/*;q=0.8'
                            }
                        });

                        if (res.ok) {
                            const contentType = res.headers?.get?.('content-type') || '';
                            if (/application\/(?:[\w.+-]+\+)?json/i.test(contentType)) {
                                const rawJson = await res.text();
                                return {
                                    success: true,
                                    url: targetUrl,
                                    content: rawJson.slice(0, maxChars),
                                    method: 'http-json',
                                    contentType,
                                    length: rawJson.length
                                };
                            }

                            const raw = await res.text();
                            const text = _htmlToText(raw, maxChars);
                            if (!isThinJsShell(text, raw) || noBrowserFallback) {
                                return {
                                    success: true,
                                    url: targetUrl,
                                    content: text,
                                    method: 'browser-mimic',
                                    length: text.length
                                };
                            }
                            thinShellFallbackText = text;
                        } else {
                            httpError = `HTTP ${res.status}`;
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
                            return {
                                success: true,
                                url: rendered.url || targetUrl,
                                title: rendered.title,
                                content: String(rendered.content).slice(0, maxChars),
                                method: 'playwright-fallback',
                                length: String(rendered.content).length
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
                        browserError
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
        }
    }
};
