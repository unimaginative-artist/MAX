import { jest } from '@jest/globals';
import {
    WebTool,
    MAX_CACHE_ENTRIES,
    _htmlToText,
    _parseDDGResults,
    _parseRssResults,
    _clearWebCache,
    setFetchImpl,
    setBrowserRenderer
} from '../../../tools/WebTool.js';
import {
    validateExternalUrl,
    isThinJsShell,
    isGoogleNewsRedirectUrl,
    resolveRedirectUrl
} from '../../../tools/UrlSafety.js';

describe('WebTool', () => {
    beforeEach(() => {
        _clearWebCache();
        setFetchImpl(null);
        setBrowserRenderer(null);
    });

    afterEach(() => {
        _clearWebCache();
        setFetchImpl(null);
        setBrowserRenderer(null);
    });
    test('_htmlToText strips scripts/styles/nav, decodes entities, preserves paragraphs, and honors maxChars', () => {
        const rawHtml = `
            <html>
                <head><style>.hide { display:none; }</style><script>alert("xss")</script></head>
                <body>
                    <nav>Skip menu</nav>
                    <h1>MAX &amp; SOMA</h1>
                    <p>Engineered for &#39;sovereign&#39; &quot;execution&quot; &lt;v4&gt;.</p>
                    <footer>Copyright 2026</footer>
                </body>
            </html>
        `;

        const text = _htmlToText(rawHtml, 200);
        expect(text).not.toContain('alert');
        expect(text).not.toContain('display:none');
        expect(text).not.toContain('Skip menu');
        expect(text).not.toContain('Copyright');
        expect(text).toContain('MAX & SOMA');
        expect(text).toContain("Engineered for 'sovereign' \"execution\" <v4>.");

        const truncated = _htmlToText(rawHtml, 10);
        expect(truncated.length).toBeLessThanOrEqual(10);
    });

    test('_parseDDGResults extracts decoded external URLs and ignores internal DuckDuckGo links', () => {
        const html = `
            <div class="result">
                <a class="result__a" href="https://duckduckgo.com/ad?x=1">Sponsored</a>
                <span class="result__snippet">Ad snippet</span>
            </div>
            <div class="result">
                <a class="result__a" href="//duckduckgo.com/l/?uddg=https%3A%2F%2Fnodejs.org%2Fapi&rut=abc">Node.js <b>Docs</b></a>
                <a class="result__snippet">Official Node.js runtime documentation &amp; APIs.</a>
            </div>
        `;

        const parsed = _parseDDGResults(html, 5);
        expect(parsed).toHaveLength(1);
        expect(parsed[0].title).toBe('Node.js Docs');
        expect(parsed[0].url).toBe('https://nodejs.org/api');
        expect(parsed[0].snippet).toContain('Official Node.js runtime documentation');
        expect(WebTool.name).toBe('web');
    });

    test('_parseRssResults decodes CDATA and XML entities while honoring result limit', () => {
        const xml = `
            <rss><channel>
                <item>
                    <title><![CDATA[Node.js v24 &amp; Ecosystem Update]]></title>
                    <link>https://example.com/node-24</link>
                    <description><![CDATA[<p>Release highlights &quot;here&quot;.</p>]]></description>
                </item>
                <item>
                    <title>Second Item</title>
                    <link>https://example.com/second</link>
                    <description>Details</description>
                </item>
                <item>
                    <title>Invalid Relative Link</title>
                    <link>/relative/path</link>
                    <description>Should skip</description>
                </item>
            </channel></rss>
        `;

        const parsed = _parseRssResults(xml, 1);
        expect(parsed).toHaveLength(1);
        expect(parsed[0]).toEqual({
            title: 'Node.js v24 & Ecosystem Update',
            url: 'https://example.com/node-24',
            snippet: 'Release highlights "here".'
        });

        const parsedAll = _parseRssResults(xml, 5);
        expect(parsedAll).toHaveLength(2);
    });

    test('exposes scrape action delegating to fetch/research and rejects empty args cleanly', async () => {
        expect(typeof WebTool.actions.scrape).toBe('function');
        const bad = await WebTool.actions.scrape({});
        expect(bad.success).toBe(false);
    });

    test('validateExternalUrl blocks non-HTTP schemes, loopback, RFC1918, metadata & IPv6-mapped internals', () => {
        const blocked = [
            'file:///etc/passwd',
            'javascript:alert(1)',
            'http://localhost:3100/health',
            'http://127.0.0.1:3100/health',
            'http://192.168.1.254:3001',
            'http://10.0.0.5/internal',
            'http://172.16.0.10/admin',
            'http://169.254.169.254/latest/meta-data/',
            'http://[::1]:3100/',
            'http://[::ffff:127.0.0.1]:3100/'
        ];
        for (const u of blocked) {
            const res = validateExternalUrl(u);
            expect(res.valid).toBe(false);
        }

        expect(validateExternalUrl('https://example.com/docs').valid).toBe(true);
        expect(validateExternalUrl('http://127.0.0.1:3100/health', { allowLocal: true }).valid).toBe(true);
    });

    test('web:fetch blocks SSRF URLs cleanly and bypasses Jina when allowLocal is explicitly enabled', async () => {
        const calls = [];
        setFetchImpl(async (u) => {
            calls.push(u);
            return {
                ok: true,
                status: 200,
                headers: { get: () => 'application/json' },
                text: async () => '{"status":"healthy"}'
            };
        });

        const denied = await WebTool.actions.fetch({ url: 'http://127.0.0.1:3100/health' });
        expect(denied.success).toBe(false);
        expect(denied.blocked).toBe(true);
        expect(calls).toHaveLength(0);

        const localRes = await WebTool.actions.fetch({ url: 'http://127.0.0.1:3100/health', allowLocal: true });
        expect(localRes.success).toBe(true);
        expect(localRes.method).toBe('http-json');
        expect(localRes.content).toBe('{"status":"healthy"}');
        expect(calls).toEqual(['http://127.0.0.1:3100/health']);
    });

    test('web:fetch preserves JSON responses intact without HTML stripping', async () => {
        setFetchImpl(async (u) => {
            if (u.startsWith('https://r.jina.ai/')) {
                return { ok: false, status: 400, text: async () => 'skip' };
            }
            return {
                ok: true,
                status: 200,
                headers: { get: () => 'application/json; charset=utf-8' },
                text: async () => '{"repo":"MAX","stars":99,"tags":["<a>raw</a>"]}'
            };
        });

        const res = await WebTool.actions.fetch({ url: 'https://api.github.com/repos/barry/max' });
        expect(res.success).toBe(true);
        expect(res.method).toBe('http-json');
        expect(res.content).toBe('{"repo":"MAX","stars":99,"tags":["<a>raw</a>"]}');
    });

    test('web:fetch escalates to Playwright fallback when Jina fails and HTTP returns a thin JS SPA shell or 403', async () => {
        expect(isThinJsShell('Please enable JavaScript to continue.', '<div id="root"></div><script src="app.js"></script>')).toBe(true);

        setFetchImpl(async (u) => {
            if (u.startsWith('https://r.jina.ai/')) {
                return { ok: false, status: 503, text: async () => 'upstream unavailable' };
            }
            if (u.includes('spa.example.com')) {
                return {
                    ok: true,
                    status: 200,
                    headers: { get: () => 'text/html' },
                    text: async () => '<html><body><div id="root"></div><script src="/bundle.js"></script><noscript>Please enable JavaScript</noscript></body></html>'
                };
            }
            return { ok: false, status: 403, text: async () => 'Forbidden' };
        });

        const renderedCalls = [];
        setBrowserRenderer(async ({ url }) => {
            renderedCalls.push(url);
            return {
                success: true,
                url,
                title: 'Rendered App',
                content: 'Full rendered article content extracted from Chromium DOM after client hydration.'
            };
        });

        const spaRes = await WebTool.actions.fetch({ url: 'https://spa.example.com/dashboard' });
        expect(spaRes.success).toBe(true);
        expect(spaRes.method).toBe('playwright-fallback');
        expect(spaRes.content).toContain('Full rendered article content');

        const blockedRes = await WebTool.actions.fetch({ url: 'https://strict.example.com/article' });
        expect(blockedRes.success).toBe(true);
        expect(blockedRes.method).toBe('playwright-fallback');
        expect(renderedCalls).toEqual([
            'https://spa.example.com/dashboard',
            'https://strict.example.com/article'
        ]);
    });

    test('enforces bounded LRU cache eviction at MAX_CACHE_ENTRIES', async () => {
        expect(MAX_CACHE_ENTRIES).toBe(200);
        const fetchCalls = [];
        setFetchImpl(async (u) => {
            fetchCalls.push(u);
            return {
                ok: true,
                status: 200,
                headers: { get: () => 'text/plain' },
                text: async () => 'A'.repeat(260) + ' content for ' + u
            };
        });

        for (let i = 0; i < MAX_CACHE_ENTRIES + 5; i++) {
            const res = await WebTool.actions.fetch({ url: `https://example.com/page-${i}` });
            expect(res.success).toBe(true);
        }

        const countBeforeRecheck = fetchCalls.length;
        // Newest entry (page-204) must still be cached (0 additional fetch calls)
        await WebTool.actions.fetch({ url: `https://example.com/page-${MAX_CACHE_ENTRIES + 4}` });
        expect(fetchCalls.length).toBe(countBeforeRecheck);

        // Oldest entry (page-0) was evicted and triggers a new Jina fetch
        await WebTool.actions.fetch({ url: 'https://example.com/page-0' });
        expect(fetchCalls.length).toBe(countBeforeRecheck + 1);
    });

    test('detects and unwraps Google News RSS article redirect URLs cleanly', async () => {
        const gnewsUrl = 'https://news.google.com/rss/articles/CBMiWWh0dHBzOi8vZXhhbXBsZS5jb20vbmV3cz9pZD0x?oc=5';
        expect(isGoogleNewsRedirectUrl(gnewsUrl)).toBe(true);
        expect(isGoogleNewsRedirectUrl('https://nodejs.org/en')).toBe(false);

        const requested = [];
        setFetchImpl(async (u) => {
            requested.push(u);
            if (u === gnewsUrl) {
                return {
                    ok: true,
                    status: 200,
                    url: 'https://publisher.example.com/stories/ai-update',
                    text: async () => ''
                };
            }
            if (u === 'https://r.jina.ai/https://publisher.example.com/stories/ai-update') {
                return {
                    ok: true,
                    status: 200,
                    text: async () => '# Publisher Story\n\nDetailed verified journalism body that exceeds shell length thresholds cleanly.'
                };
            }
            return { ok: false, status: 404, text: async () => 'not found' };
        });

        const res = await WebTool.actions.fetch({ url: gnewsUrl });
        expect(res.success).toBe(true);
        expect(res.url).toBe('https://publisher.example.com/stories/ai-update');
        expect(res.method).toBe('jina-odyssey');
        expect(requested).toContain('https://r.jina.ai/https://publisher.example.com/stories/ai-update');

        // Direct resolveRedirectUrl canonical-link fallback test
        const canonicalOut = await resolveRedirectUrl(gnewsUrl, {
            fetchImpl: async () => ({
                ok: true,
                url: gnewsUrl,
                text: async () => '<html><head><link rel="canonical" href="https://canonical.example.com/post-42" /></head></html>'
            })
        });
        expect(canonicalOut).toEqual({ resolved: true, url: 'https://canonical.example.com/post-42' });
    });
});
