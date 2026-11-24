import { jest } from '@jest/globals';
import {
    WebTool,
    _extractLinksFromHtml,
    _extractTablesFromHtml,
    _clearWebCache,
    setFetchImpl,
    setBrowserRenderer
} from '../../../tools/WebTool.js';
import { ToolRegistry } from '../../../tools/ToolRegistry.js';

describe('WebTool Structured Extraction & Bounded Crawl', () => {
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

    test('_extractLinksFromHtml resolves relative links, deduplicates hashes, filters schemes and obeys sameOrigin + limit', () => {
        const html = `
            <a href="#top">Back to top</a>
            <a href="javascript:void(0)">JS</a>
            <a href="mailto:test@example.com">Email</a>
            <a href="/docs/intro#section-1">Intro <b>Guide</b></a>
            <a href="/docs/intro#section-2">Duplicate Intro</a>
            <a href="/docs/api">API Ref</a>
            <a href="https://external.other.com/blog">External Blog</a>
            <a href="/docs/extra">Extra Link</a>
        `;

        const sameOriginLinks = _extractLinksFromHtml(html, 'https://docs.example.com/start', { sameOrigin: true, limit: 10 });
        expect(sameOriginLinks).toEqual([
            { text: 'Intro Guide', url: 'https://docs.example.com/docs/intro' },
            { text: 'API Ref', url: 'https://docs.example.com/docs/api' },
            { text: 'Extra Link', url: 'https://docs.example.com/docs/extra' }
        ]);

        const allLimited = _extractLinksFromHtml(html, 'https://docs.example.com/start', { sameOrigin: false, limit: 4 });
        expect(allLimited).toHaveLength(4);
        expect(allLimited.map(l => l.url)).toContain('https://external.other.com/blog');
    });

    test('_extractTablesFromHtml extracts headers, rows, entities, Markdown preview and honors limits', () => {
        const html = `
            <table></table>
            <table>
                <thead><tr><th>Tool &amp; Scope</th><th>Status</th></tr></thead>
                <tbody>
                    <tr><td>web:fetch</td><td>&quot;Ready&quot;</td></tr>
                    <tr><td>web:crawl</td><td>Bounded</td></tr>
                    <tr><td>web:extra</td><td>Trimmed Row</td></tr>
                </tbody>
            </table>
            <table>
                <tr><th>Second Table</th></tr>
                <tr><td>Row A</td></tr>
            </table>
        `;

        const parsed = _extractTablesFromHtml(html, { maxTables: 1, maxRows: 2 });
        expect(parsed).toHaveLength(1);
        expect(parsed[0].headers).toEqual(['Tool & Scope', 'Status']);
        expect(parsed[0].rows).toEqual([
            ['web:fetch', '"Ready"'],
            ['web:crawl', 'Bounded']
        ]);
        expect(parsed[0].rowCount).toBe(2);
        expect(parsed[0].markdown).toContain('| Tool & Scope | Status |');
        expect(parsed[0].markdown).toContain('| web:fetch | "Ready" |');
    });

    test('web:extractLinks and web:extractTables block SSRF targets and extract HTML cleanly', async () => {
        const calls = [];
        setFetchImpl(async (url) => {
            calls.push(url);
            return {
                ok: true,
                status: 200,
                url,
                text: async () => `
                    <html><body>
                        <a href="/guide">Guide</a>
                        <table><tr><th>Key</th><th>Val</th></tr><tr><td>port</td><td>3100</td></tr></table>
                    </body></html>
                `
            };
        });

        expect((await WebTool.actions.extractLinks({ url: 'http://127.0.0.1:3100/health' })).blocked).toBe(true);
        expect((await WebTool.actions.extractTables({ url: 'file:///etc/passwd' })).blocked).toBe(true);
        expect(calls).toHaveLength(0);

        const linksRes = await WebTool.actions.extractLinks({ url: 'https://example.com/home', sameOrigin: true });
        expect(linksRes.success).toBe(true);
        expect(linksRes.count).toBe(1);
        expect(linksRes.links[0].url).toBe('https://example.com/guide');

        const tablesRes = await WebTool.actions.extractTables({ url: 'https://example.com/home' });
        expect(tablesRes.success).toBe(true);
        expect(tablesRes.count).toBe(1);
        expect(tablesRes.tables[0].rows).toEqual([['port', '3100']]);
    });

    test('web:crawl enforces SSRF block, skips external/binary URLs, and clamps maxPages at 10', async () => {
        const blockedCrawl = await WebTool.actions.crawl({ url: 'http://192.168.1.254:3001/' });
        expect(blockedCrawl.success).toBe(false);
        expect(blockedCrawl.blocked).toBe(true);

        const subLinks = Array.from({ length: 15 }, (_, i) => `<a href="/page-${i}">Page ${i}</a>`).join('\n');
        const rootHtml = `
            <html><body>
                ${subLinks}
                <a href="/assets/logo.png">Logo PNG</a>
                <a href="/files/manual.pdf">Manual PDF</a>
                <a href="/bundle.zip">Zip</a>
                <a href="https://offsite.example.org/other">Offsite</a>
            </body></html>
        `;

        const longBody = 'Detailed documentation text '.repeat(12);
        setFetchImpl(async (u) => {
            if (u.startsWith('https://r.jina.ai/')) {
                const rawUrl = u.slice('https://r.jina.ai/'.length);
                return {
                    ok: true,
                    status: 200,
                    text: async () => `Markdown for ${rawUrl}: ${longBody}`
                };
            }
            if (u === 'https://docs.site.test/root') {
                return {
                    ok: true,
                    status: 200,
                    url: u,
                    text: async () => rootHtml
                };
            }
            return { ok: false, status: 404, text: async () => 'Not found' };
        });

        const crawlRes = await WebTool.actions.crawl({
            url: 'https://docs.site.test/root',
            maxPages: 50,
            delayMs: 0
        });

        expect(crawlRes.success).toBe(true);
        expect(crawlRes.maxPages).toBe(10);
        expect(crawlRes.pagesScraped).toBe(10);
        expect(crawlRes.pages.every(p => !/\.(?:png|pdf|zip)$/i.test(p.url))).toBe(true);
        expect(crawlRes.pages.every(p => p.url.startsWith('https://docs.site.test/'))).toBe(true);
    });

    test('web:crawl stops gracefully when AbortController aborts mid-crawl', async () => {
        const controller = new AbortController();
        setFetchImpl(async (u) => {
            if (u === 'https://abort.test/start') {
                return {
                    ok: true,
                    status: 200,
                    url: u,
                    text: async () => '<a href="/next-1">Next 1</a><a href="/next-2">Next 2</a>'
                };
            }
            if (u === 'https://r.jina.ai/https://abort.test/start') {
                controller.abort();
                return { ok: true, status: 200, text: async () => 'Root loaded text '.repeat(20) };
            }
            return { ok: true, status: 200, text: async () => 'Subpage text '.repeat(20) };
        });

        const res = await WebTool.actions.crawl({
            url: 'https://abort.test/start',
            maxPages: 5,
            delayMs: 0,
            signal: controller.signal
        });

        expect(res.success).toBe(true);
        expect(res.pagesScraped).toBe(1);
    });

    test('ToolRegistry resolves natural web aliases to canonical WebTool actions', () => {
        const registry = new ToolRegistry();
        registry.register(WebTool);

        expect(registry.resolveCall('web', 'links')).toMatchObject({ success: true, toolName: 'web', action: 'extractLinks' });
        expect(registry.resolveCall('web', 'extract_links')).toMatchObject({ success: true, toolName: 'web', action: 'extractLinks' });
        expect(registry.resolveCall('web', 'tables')).toMatchObject({ success: true, toolName: 'web', action: 'extractTables' });
        expect(registry.resolveCall('web', 'extract_tables')).toMatchObject({ success: true, toolName: 'web', action: 'extractTables' });
        expect(registry.resolveCall('web', 'spider')).toMatchObject({ success: true, toolName: 'web', action: 'crawl' });
        expect(registry.resolveCall('web', 'crawl_site')).toMatchObject({ success: true, toolName: 'web', action: 'crawl' });
        expect(registry.resolveCall('web', 'scrape')).toMatchObject({ success: true, toolName: 'web', action: 'scrape' });
    });
});
