import { jest } from '@jest/globals';
import { WebTool, _htmlToText, _parseDDGResults, _parseRssResults } from '../../../tools/WebTool.js';

describe('WebTool', () => {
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
});
