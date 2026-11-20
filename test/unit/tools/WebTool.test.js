import { WebTool, _htmlToText, _parseDDGResults } from '../../../tools/WebTool.js';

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
});
