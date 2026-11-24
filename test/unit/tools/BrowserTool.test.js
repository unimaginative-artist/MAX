import os from 'os';
import path from 'path';
import fs from 'fs';
import { jest } from '@jest/globals';
import { BrowserTool, setPlaywrightModule, setBrowserIdleTimeout } from '../../../tools/BrowserTool.js';

describe('BrowserTool Suite', () => {
    let mockPage;
    let mockContext;
    let mockBrowser;
    let mockPlaywright;
    let tempScreenshotsDir;

    beforeEach(() => {
        tempScreenshotsDir = path.join(os.tmpdir(), `browser_test_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`);
        fs.mkdirSync(tempScreenshotsDir, { recursive: true });

        mockPage = {
            _closed: false,
            isClosed: jest.fn(() => mockPage._closed),
            goto: jest.fn(async (url) => ({ status: () => 200 })),
            title: jest.fn(async () => 'Test Page Title'),
            url: jest.fn(() => 'https://example.com/test'),
            click: jest.fn(async () => {}),
            getByText: jest.fn(() => ({
                first: () => ({ click: jest.fn(async () => {}) })
            })),
            fill: jest.fn(async () => {}),
            type: jest.fn(async () => {}),
            waitForSelector: jest.fn(async () => {}),
            waitForTimeout: jest.fn(async () => {}),
            evaluate: jest.fn(async (fn, arg) => {
                if (typeof fn === 'function') {
                    // Return simulated documentation text
                    return 'Clean extracted markdown documentation text for testing purposes.';
                }
                return 'simulated_eval_result';
            }),
            screenshot: jest.fn(async (opts) => {
                if (opts?.path) {
                    fs.writeFileSync(opts.path, Buffer.from('fake_png_bytes'));
                }
            }),
            close: jest.fn(async () => { mockPage._closed = true; })
        };

        mockContext = {
            newPage: jest.fn(async () => mockPage),
            close: jest.fn(async () => {})
        };

        mockBrowser = {
            isConnected: jest.fn(() => true),
            newContext: jest.fn(async () => mockContext),
            close: jest.fn(async () => {})
        };

        mockPlaywright = {
            chromium: {
                launch: jest.fn(async () => mockBrowser)
            }
        };

        setPlaywrightModule(mockPlaywright);
    });

    afterEach(async () => {
        try {
            setBrowserIdleTimeout(180_000);
            await BrowserTool.actions.close();
            fs.rmSync(tempScreenshotsDir, { recursive: true, force: true });
        } catch {}
    });

    test('goto navigates to URL and returns status and title', async () => {
        const res = await BrowserTool.actions.goto({ url: 'https://docs.anthropic.com' });
        expect(res.success).toBe(true);
        expect(res.url).toBe('https://example.com/test');
        expect(res.title).toBe('Test Page Title');
        expect(res.status).toBe(200);
        expect(mockPage.goto).toHaveBeenCalledWith('https://docs.anthropic.com', expect.any(Object));
    });

    test('extract extracts cleaned page content', async () => {
        const res = await BrowserTool.actions.extract({});
        expect(res.success).toBe(true);
        expect(res.content).toContain('Clean extracted markdown documentation');
        expect(mockPage.evaluate).toHaveBeenCalled();
    });

    test('screenshot saves PNG file and returns metadata', async () => {
        const res = await BrowserTool.actions.screenshot({ name: 'test_shot' });
        expect(res.success).toBe(true);
        expect(res.path).toBeDefined();
        expect(res.filename).toContain('test_shot');
        expect(mockPage.screenshot).toHaveBeenCalled();
    });

    test('chartScreenshot captures TradingView chart for requested symbol and timeframe', async () => {
        const res = await BrowserTool.actions.chartScreenshot({
            symbol: 'SOLUSD',
            interval: '15M',
            theme: 'dark'
        });

        expect(res.success).toBe(true);
        expect(res.symbol).toBe('SOLUSD');
        expect(res.interval).toBe('15M');
        expect(res.url).toContain('symbol=SOLUSD&interval=15M');
        expect(res.filename).toContain('chart_SOLUSD_15M');
        expect(mockPage.goto).toHaveBeenCalledWith(expect.stringContaining('tradingview.com/chart'), expect.any(Object));
        expect(mockPage.screenshot).toHaveBeenCalled();
    });

    test('scrapeDocs extracts documentation text and handles missing url cleanly', async () => {
        // Missing URL
        const errRes = await BrowserTool.actions.scrapeDocs({});
        expect(errRes.success).toBe(false);
        expect(errRes.error).toContain('url parameter is required');

        // Valid URL
        const res = await BrowserTool.actions.scrapeDocs({ url: 'https://nodejs.org/api/fs.html' });
        expect(res.success).toBe(true);
        expect(res.title).toBe('Test Page Title');
        expect(res.content).toContain('Clean extracted markdown documentation');
        expect(res.length).toBeGreaterThan(0);
    });

    test('eval, wait, and click execute page methods', async () => {
        const evalRes = await BrowserTool.actions.eval({ code: '1 + 1' });
        expect(evalRes.success).toBe(true);

        const waitRes = await BrowserTool.actions.wait({ selector: '.main-container' });
        expect(waitRes.success).toBe(true);
        expect(mockPage.waitForSelector).toHaveBeenCalledWith('.main-container', expect.any(Object));

        const clickRes = await BrowserTool.actions.click({ selector: '#submit-btn' });
        expect(clickRes.success).toBe(true);
        expect(mockPage.click).toHaveBeenCalledWith('#submit-btn', expect.any(Object));
    });

    test('close tears down page, context, and browser instance', async () => {
        await BrowserTool.actions.goto({ url: 'https://example.com' });
        const closeRes = await BrowserTool.actions.close();
        expect(closeRes.success).toBe(true);
        expect(mockPage.close).toHaveBeenCalled();
        expect(mockContext.close).toHaveBeenCalled();
        expect(mockBrowser.close).toHaveBeenCalled();
    });

    test('blocks SSRF internal/file URLs before launching browser and supports allowLocal opt-in', async () => {
        const unsafe = [
            'file:///etc/passwd',
            'http://127.0.0.1:3100/health',
            'http://192.168.1.254:3001/api',
            'http://169.254.169.254/latest/meta-data/'
        ];

        for (const u of unsafe) {
            const g = await BrowserTool.actions.goto({ url: u });
            expect(g.success).toBe(false);
            expect(g.blocked).toBe(true);

            const s = await BrowserTool.actions.scrapeDocs({ url: u });
            expect(s.success).toBe(false);
            expect(s.blocked).toBe(true);

            const r = await BrowserTool.actions.renderPage({ url: u });
            expect(r.success).toBe(false);
            expect(r.blocked).toBe(true);
        }

        expect(mockPlaywright.chromium.launch).not.toHaveBeenCalled();

        const allowed = await BrowserTool.actions.goto({ url: 'http://127.0.0.1:3100/health', allowLocal: true });
        expect(allowed.success).toBe(true);
        expect(mockPlaywright.chromium.launch).toHaveBeenCalledTimes(1);
    });

    test('isolates scrapeDocs, chartScreenshot, and renderPage in ephemeral pages without touching interactive _page', async () => {
        const makePage = (label) => ({
            _closed: false,
            _label: label,
            isClosed: jest.fn(() => false),
            goto: jest.fn(async () => ({ status: () => 200 })),
            title: jest.fn(async () => `Title ${label}`),
            url: jest.fn(() => `https://example.com/${label}`),
            waitForTimeout: jest.fn(async () => {}),
            waitForLoadState: jest.fn(async () => {}),
            evaluate: jest.fn(async () => `Rendered text from ${label} page with sufficient detail.`),
            screenshot: jest.fn(async (opts) => {
                if (opts?.path) fs.writeFileSync(opts.path, Buffer.from('png'));
            }),
            close: jest.fn(async function () { this._closed = true; })
        });

        const pages = [makePage('interactive'), makePage('docs'), makePage('chart'), makePage('render')];
        let idx = 0;
        mockContext.newPage = jest.fn(async () => pages[idx++]);

        const navRes = await BrowserTool.actions.goto({ url: 'https://example.com/app' });
        expect(navRes.success).toBe(true);
        expect(pages[0].goto).toHaveBeenCalledTimes(1);

        const docsRes = await BrowserTool.actions.scrapeDocs({ url: 'https://docs.example.com/guide' });
        expect(docsRes.success).toBe(true);
        expect(pages[1].close).toHaveBeenCalledTimes(1);

        const chartRes = await BrowserTool.actions.chartScreenshot({ symbol: 'BTCUSD' });
        expect(chartRes.success).toBe(true);
        expect(pages[2].close).toHaveBeenCalledTimes(1);

        const renderRes = await BrowserTool.actions.renderPage({ url: 'https://spa.example.com' });
        expect(renderRes.success).toBe(true);
        expect(renderRes.method).toBe('playwright-fallback');
        expect(renderRes.title).toBe('Title render');
        expect(renderRes.content).toContain('Rendered text from render');
        expect(pages[3].close).toHaveBeenCalledTimes(1);

        // Interactive page stayed open and untouched by ephemeral scrapes
        expect(pages[0].close).not.toHaveBeenCalled();
        expect(pages[0].goto).toHaveBeenCalledTimes(1);
    });

    test('auto-closes idle browser after configured idle timeout', async () => {
        setBrowserIdleTimeout(40);
        await BrowserTool.actions.goto({ url: 'https://example.com/idle-check' });
        expect(mockBrowser.close).not.toHaveBeenCalled();

        await new Promise(resolve => setTimeout(resolve, 110));
        expect(mockBrowser.close).toHaveBeenCalledTimes(1);
        expect(mockContext.close).toHaveBeenCalledTimes(1);
    });

    test('extract performs non-destructive DOM cloning instead of removing nodes from live document', async () => {
        const navRemove = jest.fn();
        const clonedNavRemove = jest.fn();
        const clonedMain = {
            innerText: 'Clean cloned article content',
            querySelectorAll: jest.fn((sel) => sel === 'nav' ? [{ remove: clonedNavRemove }] : [])
        };
        const liveMain = {
            innerText: 'Original main',
            cloneNode: jest.fn(() => clonedMain),
            querySelectorAll: jest.fn(() => [{ remove: navRemove }])
        };

        globalThis.document = {
            body: liveMain,
            querySelector: jest.fn((sel) => (sel === 'main' || sel === 'article' ? liveMain : null))
        };

        try {
            mockPage.evaluate.mockImplementationOnce(async (fn, arg) => fn(arg));
            const res = await BrowserTool.actions.extract({});
            expect(res.success).toBe(true);
            expect(res.content).toBe('Clean cloned article content');
            expect(liveMain.cloneNode).toHaveBeenCalledWith(true);
            expect(clonedNavRemove).toHaveBeenCalled();
            expect(navRemove).not.toHaveBeenCalled();
        } finally {
            delete globalThis.document;
        }
    });
});
