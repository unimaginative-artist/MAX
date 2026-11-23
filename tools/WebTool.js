// ═══════════════════════════════════════════════════════════════════════════
// WebTool.js — web search and page fetch
// Search: DuckDuckGo HTML scraping (actual results, not the limited instant API)
// Fetch: smart HTML→text extraction that preserves structure
// Cache: 10-minute in-memory cache to avoid re-fetching the same pages
// ═══════════════════════════════════════════════════════════════════════════

import fetch from 'node-fetch';

// 10-minute cache for successful search/fetch results + 15m Brave 429 cooldown
const _cache   = new Map();
const CACHE_MS = 10 * 60 * 1000;
let _braveCooldownUntil = 0;

function _cached(key, fn) {
    const hit = _cache.get(key);
    if (hit && Date.now() - hit.ts < CACHE_MS) return Promise.resolve(hit.value);
    return fn().then(val => {
        if (val?.success !== false) {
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
        const title  = _decodeEntities(titleM?.[1] || '');
        const url    = _decodeEntities(linkM?.[1] || '');
        const snippet = _decodeEntities(descM?.[1] || '');
        if (!title || !/^https?:\/\//i.test(url)) continue;
        results.push({ title, snippet, url });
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
        async search({ query, limit, maxResults = 6 }) {
            const count = Number(limit || maxResults) || 6;
            const encoded = encodeURIComponent(String(query || '').trim());
            if (!encoded) return { success: false, query, error: 'query required' };

            return _cached(`search:${query}:${count}`, async () => {
                // ── Layer 1: Priority Search (Brave — respects 429 cooldown) ──
                if (process.env.BRAVE_SEARCH_API_KEY && Date.now() >= _braveCooldownUntil) {
                    try {
                        const res = await fetch(`https://api.search.brave.com/res/v1/web/search?q=${encoded}&count=${count}`, {
                            headers: { 'X-Subscription-Token': process.env.BRAVE_SEARCH_API_KEY },
                            signal: AbortSignal.timeout(10000)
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
                        const res = await fetch(`https://news.google.com/rss/search?q=${encoded}&hl=en-US&gl=US&ceid=US:en`, {
                            signal: AbortSignal.timeout(10000),
                            headers: { 'User-Agent': 'MAX-Agent/1.0' }
                        });
                        if (!res.ok) return null;
                        const results = _parseRssResults(await res.text(), count);
                        return results.length > 0 ? { success: true, query, source: 'google-news-rss', results } : null;
                    } catch { return null; }
                };

                const tryBingRss = async () => {
                    try {
                        const res = await fetch(`https://www.bing.com/search?format=rss&q=${encoded}`, {
                            signal: AbortSignal.timeout(10000),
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
                        const res = await fetch(`https://html.duckduckgo.com/html/?q=${encoded}`, {
                            signal: AbortSignal.timeout(10000),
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
                            fetch(`https://hn.algolia.com/api/v1/search?query=${encoded}&hitsPerPage=${count}`, {
                                signal: AbortSignal.timeout(8000)
                            }).catch(() => null),
                            fetch(`https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encoded}&srlimit=${count}&format=json`, {
                                signal: AbortSignal.timeout(8000),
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
                    const out = await layer();
                    if (out?.success && out.results?.length > 0) return out;
                }

                return { success: false, query, error: 'All search layers failed' };
            });
        },

        async fetch({ url, maxChars = 15000 }) {
            return _cached(`fetch:${url}`, async () => {
                // ── THE ODYSSEY GATEWAY: Jina Reader Protocol (Clean Markdown) ──
                let jinaError = null;
                try {
                    console.log(`  [Odyssey] 🌀 Deep Scrape: ${url}`);
                    const readerUrl = `https://r.jina.ai/${url}`;
                    const res = await fetch(readerUrl, {
                        signal:  AbortSignal.timeout(20000),
                        headers: {
                            'Accept': 'text/plain',
                            'X-No-Cache': 'true'
                        }
                    });

                    if (res.ok) {
                        const markdown = await res.text();
                        return {
                            success: true,
                            url,
                            content: markdown.slice(0, maxChars),
                            method: 'jina-odyssey',
                            length: markdown.length
                        };
                    } else {
                        let body = '';
                        try { body = (await res.text()).slice(0, 200); } catch (_) { /* body unreadable */ }
                        jinaError = `HTTP ${res.status}: ${body}`;
                    }
                } catch (err) {
                    jinaError = err.message;
                    console.warn(`[Odyssey] Jina scrape failed: ${err.message}. Falling back...`);
                }

                // ── STANDALONE FALLBACK: Mimic Browser ───────────────────────
                try {
                    const res = await fetch(url, {
                        signal:  AbortSignal.timeout(15000),
                        headers: {
                            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
                            'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,webp,*/*;q=0.8'
                        }
                    });

                    if (!res.ok) return { success: false, url, error: `HTTP ${res.status}`, jinaError: jinaError };
                    const raw = await res.text();
                    const text = _htmlToText(raw, maxChars);

                    return { success: true, url, content: text, method: 'browser-mimic' };
                } catch (err) {
                    return { success: false, url, error: err.message, jinaError: jinaError };
                }
            });
        },

        async scrape({ url, query, maxChars = 8000 } = {}) {
            if (url) {
                return await WebTool.actions.fetch({ url, maxChars });
            }
            if (query) {
                return await WebTool.actions.research({ query, maxChars });
            }
            return { success: false, error: 'url or query required for web:scrape' };
        },

        // Convenience: search then fetch the top result's content
        async research({ query, maxChars = 6000 }) {
            const searched = await WebTool.actions.search({ query, maxResults: 3 });
            if (!searched.success || searched.results.length === 0) {
                return { success: false, query, error: 'No results found' };
            }

            const top    = searched.results[0];
            const page   = await WebTool.actions.fetch({ url: top.url, maxChars });
            const others = searched.results.slice(1).map(r => `• ${r.title}: ${r.snippet}`).join('\n');

            return {
                success:  true,
                query,
                primary:  { ...top, content: page.content || top.snippet },
                related:  others,
                allUrls:  searched.results.map(r => r.url)
            };
        }
    }
};
