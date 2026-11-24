import path from 'path';
import fs   from 'fs';
import { EventEmitter } from 'events';
import { validateExternalUrl } from './UrlSafety.js';
import { sanitizeWebContent } from './WebContentGuard.js';

const screenshotDir = path.join(process.cwd(), '.max', 'screenshots');
const browserEvents = new EventEmitter();

let _browser = null;
let _context = null;
let _page    = null;
let _pw      = null;
let _idleTimer = null;
let _idleTimeoutMs = 180_000;
let _activeEphemeralPages = 0;
const _pageAllowLocal = new WeakMap();
const _hardenedPages = new WeakSet();

export function setPlaywrightModule(customPw) {
    _pw = customPw;
}

export function setBrowserIdleTimeout(ms) {
    _idleTimeoutMs = Math.max(0, Number(ms) || 0);
}

function clearIdleTimer() {
    if (_idleTimer) {
        clearTimeout(_idleTimer);
        _idleTimer = null;
    }
}

function touchIdleTimer() {
    clearIdleTimer();
    if (_idleTimeoutMs <= 0) return;
    _idleTimer = setTimeout(() => {
        _idleTimer = null;
        if (_activeEphemeralPages === 0) {
            BrowserTool.actions.close().catch(() => {});
        } else {
            touchIdleTimer();
        }
    }, _idleTimeoutMs);
    _idleTimer.unref?.();
}

async function pw() {
    if (!_pw) {
        try {
            _pw = await import('playwright');
        } catch {
            throw new Error('Playwright not installed — run: npm install playwright && npx playwright install chromium');
        }
    }
    return _pw;
}

function hardenPage(page, allowLocal) {
    if (!page) return page;
    if (allowLocal !== undefined) {
        _pageAllowLocal.set(page, !!allowLocal);
    }
    if (!_hardenedPages.has(page)) {
        _hardenedPages.add(page);
        page.on?.('dialog', (dialog) => { dialog?.dismiss?.().catch?.(() => {}); });
        page.on?.('popup', (popup) => { popup?.close?.().catch?.(() => {}); });
    }
    return page;
}

async function createHardenedContext(browser) {
    const ctx = await browser.newContext({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/120 Safari/537.36',
        viewport:  { width: 1280, height: 800 },
        acceptDownloads: false
    });
    if (typeof ctx.route === 'function') {
        await ctx.route('**/*', async (route) => {
            const req = route.request();
            const reqUrl = req.url();
            if (/^(?:about:blank|data:|blob:)/i.test(reqUrl)) {
                return route.continue();
            }
            let pageLocal = false;
            try {
                const p = req.frame?.()?.page?.();
                if (p) pageLocal = _pageAllowLocal.get(p) === true;
            } catch {}
            const check = validateExternalUrl(reqUrl, { allowLocal: pageLocal });
            if (!check.valid) {
                console.warn(`[BrowserTool] 🛡️ Blocked subresource/navigation request: ${reqUrl} (${check.error})`);
                return route.abort('blockedbyclient');
            }
            return route.continue();
        });
    }
    return ctx;
}

async function ensureContext() {
    const { chromium } = await pw();
    if (!_browser || !_browser.isConnected()) {
        const launchArgs = (process.platform === 'win32' && process.env.MAX_BROWSER_NO_SANDBOX !== 'true')
            ? []
            : ['--no-sandbox'];
        _browser = await chromium.launch({ headless: true, args: launchArgs });
        _context = await createHardenedContext(_browser);
    } else if (!_context) {
        _context = await createHardenedContext(_browser);
    }
    touchIdleTimer();
    return _context;
}

async function getPage({ allowLocal } = {}) {
    const ctx = await ensureContext();
    if (!_page || _page.isClosed()) {
        _page = await ctx.newPage();
    }
    hardenPage(_page, allowLocal);
    touchIdleTimer();
    return _page;
}

async function withEphemeralPage(fn, { allowLocal = false } = {}) {
    const ctx = await ensureContext();
    _activeEphemeralPages++;
    const page = hardenPage(await ctx.newPage(), allowLocal);
    try {
        return await fn(page);
    } finally {
        try {
            if (!page.isClosed?.()) await page.close();
        } catch {}
        _activeEphemeralPages = Math.max(0, _activeEphemeralPages - 1);
        touchIdleTimer();
    }
}

function extractCleanDomText(selector = null) {
    if (selector) {
        const el = document.querySelector(selector);
        return el ? (el.innerText || el.textContent || '').trim() : '';
    }
    const contentSelectors = ['article', 'main', '[role="main"]', '.documentation', '.docs-content', '.content', '#content'];
    let target = null;
    for (const sel of contentSelectors) {
        const el = document.querySelector(sel);
        if (el && (el.innerText || el.textContent || '').trim().length > 100) {
            target = el;
            break;
        }
    }
    target = target || document.body;
    if (!target) return '';

    const hiddenIndices = new Set();
    if (typeof window !== 'undefined' && typeof window.getComputedStyle === 'function' && typeof target.querySelectorAll === 'function') {
        const liveAll = target.querySelectorAll('*');
        for (let i = 0; i < liveAll.length; i++) {
            const cs = window.getComputedStyle(liveAll[i]);
            if (cs && (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0 || parseFloat(cs.fontSize) === 0)) {
                hiddenIndices.add(i);
            }
        }
    }

    const clone = target.cloneNode(true);
    if (hiddenIndices.size > 0 && typeof clone.querySelectorAll === 'function') {
        const clonedAll = clone.querySelectorAll('*');
        const toRemove = [];
        hiddenIndices.forEach(idx => {
            if (clonedAll[idx]) toRemove.push(clonedAll[idx]);
        });
        toRemove.forEach(el => el.remove?.());
    }
    ['script', 'style', 'nav', 'footer', 'header', 'aside', 'iframe', 'noscript', 'template', '[hidden]', '[aria-hidden="true"]', '.ad', '.ads', '.cookie-banner'].forEach(sel => {
        clone.querySelectorAll(sel).forEach(el => el.remove());
    });
    return (clone.innerText || clone.textContent || '').trim();
}

export const BrowserTool = {
    name: 'browser',
    events: browserEvents,
    onAction: (listener) => {
        browserEvents.on('action', listener);
        return () => browserEvents.off('action', listener);
    },
    emitAction: (actionName, data = {}) => {
        const payload = { action: actionName, ...data, ts: Date.now() };
        browserEvents.emit('action', payload);
        return payload;
    },
    _copilotUnsub: null,
    enableCopilotStreaming: (somaUrl = 'http://192.168.1.254:3001') => {
        if (BrowserTool._copilotUnsub) BrowserTool._copilotUnsub();
        BrowserTool._copilotUnsub = BrowserTool.onAction((actionData) => {
            BrowserTool.streamToSoma({ action: actionData }, somaUrl).catch(() => {});
        });
        return true;
    },
    disableCopilotStreaming: () => {
        if (BrowserTool._copilotUnsub) {
            BrowserTool._copilotUnsub();
            BrowserTool._copilotUnsub = null;
        }
    },
    streamToSoma: async (payload, somaBaseUrl = 'http://192.168.1.254:3001') => {
        let restResult = null;
        let lastError = null;

        // 1. Try REST stream endpoint
        try {
            const controller = new AbortController();
            const timeout = setTimeout(() => controller.abort(), 2000);
            const res = await fetch(`${somaBaseUrl}/api/aperture/portal/session/stream`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload),
                signal: controller.signal
            });
            clearTimeout(timeout);
            if (res.ok) {
                restResult = await res.json();
            } else {
                lastError = `HTTP ${res.status}`;
            }
        } catch (err) {
            lastError = err.message;
        }

        // 2. Dual Streaming: Also dispatch to SOMA's WebSocket signal bus
        let wsDispatched = false;
        try {
            const { WebSocket } = await import('ws');
            const wsUrl = somaBaseUrl.replace(/^http/, 'ws') + '/ws';
            const ws = new WebSocket(wsUrl);
            await new Promise((resolve) => {
                const timer = setTimeout(() => { try { ws.terminate(); } catch {} resolve(); }, 1500);
                ws.on('open', () => {
                    wsDispatched = true;
                    const wsMsg = {
                        topic: 'soma.activity',
                        source: 'max_copilot',
                        data: {
                            type: 'browser_action',
                            action: payload.action || payload,
                            url: payload.url || payload.action?.url || null,
                            title: `MAX Copilot: ${payload.action?.action || payload.action?.type || payload.action || 'action'}`,
                            summary: `Browser event streamed from MAX to SOMA`,
                            timestamp: Date.now()
                        }
                    };
                    ws.send(JSON.stringify(wsMsg));
                    clearTimeout(timer);
                    setTimeout(() => { try { ws.close(); } catch {} resolve(); }, 100);
                });
                ws.on('error', (e) => {
                    lastError = e.message;
                    clearTimeout(timer);
                    resolve();
                });
            });
        } catch (e) {
            if (!lastError) lastError = e.message;
        }

        if (!restResult?.success && !wsDispatched) {
            return { success: false, error: lastError || 'Streaming unreachable' };
        }
        return { success: true, rest: restResult, wsDispatched };
    },
    description: `Control a real Chromium browser for web automation, research, and testing.
Actions:
  goto       → navigate to a URL: TOOL:browser:goto:{"url":"https://example.com"}
  click      → click an element: TOOL:browser:click:{"selector":"button#submit"}  OR  {"text":"Sign in"}
  type       → fill a field: TOOL:browser:type:{"selector":"input[name=q]","text":"query"}
  extract    → get page text as clean markdown: TOOL:browser:extract:{}
  screenshot → save a screenshot: TOOL:browser:screenshot:{"name":"result"}
  chartScreenshot → capture TradingView chart: TOOL:browser:chartScreenshot:{"symbol":"BTCUSD","interval":"1H"}
  scrapeDocs → clean documentation extraction: TOOL:browser:scrapeDocs:{"url":"https://docs..."}
  renderPage → render a JS/SPA page cleanly in an isolated tab: TOOL:browser:renderPage:{"url":"https://..."}
  eval       → run JavaScript on the page: TOOL:browser:eval:{"code":"document.title"}
  wait       → wait for selector to appear: TOOL:browser:wait:{"selector":".loaded"}
  close      → close the browser: TOOL:browser:close:{}

Use browser:goto + browser:extract (or browser:renderPage) as a high-fidelity alternative to web:search for pages that block scrapers.`,

    actions: {
        goto: async ({ url, waitUntil = 'domcontentloaded', allowLocal = false }) => {
            const check = validateExternalUrl(url, { allowLocal });
            if (!check.valid) return { success: false, url, error: check.error, blocked: true };

            const page = await getPage({ allowLocal });
            const res  = await page.goto(check.url, { waitUntil, timeout: 30_000 });
            const title = await page.title();
            touchIdleTimer();
            const result = { success: true, url: page.url(), title, status: res?.status() };
            BrowserTool.emitAction('navigate', { url: page.url(), title, status: res?.status() });
            return result;
        },

        click: async ({ selector, text }) => {
            const page = await getPage();
            if (text) await page.getByText(text, { exact: false }).first().click({ timeout: 10_000 });
            else await page.click(selector, { timeout: 10_000 });
            await page.waitForTimeout(400);
            touchIdleTimer();
            BrowserTool.emitAction('click', { selector, text, x: 50, y: 50 });
            return { success: true };
        },

        type: async ({ selector, text, clear = true }) => {
            const page = await getPage();
            await page.waitForSelector(selector, { timeout: 8_000 });
            if (clear) await page.fill(selector, '');
            await page.type(selector, String(text), { delay: 25 });
            touchIdleTimer();
            BrowserTool.emitAction('type', { selector, text });
            return { success: true };
        },

        extract: async ({ selector } = {}) => {
            const page = await getPage();
            const url  = page.url();
            const rawContent = await page.evaluate(extractCleanDomText, selector || null);
            const guard = sanitizeWebContent(rawContent || '', { url });
            touchIdleTimer();
            return {
                success: true,
                url,
                content: guard.text.slice(0, 10_000),
                security: {
                    verdict: guard.verdict,
                    riskScore: guard.riskScore,
                    quarantined: guard.quarantined,
                    findings: guard.findings
                }
            };
        },

        screenshot: async ({ name = 'shot', fullPage = false } = {}) => {
            const page = await getPage();
            if (!fs.existsSync(screenshotDir)) fs.mkdirSync(screenshotDir, { recursive: true });
            const filename = `${name}_${Date.now()}.png`;
            const filepath = path.join(screenshotDir, filename);
            await page.screenshot({ path: filepath, fullPage });
            touchIdleTimer();
            const result = { success: true, path: filepath, filename };
            BrowserTool.emitAction('screenshot', { path: filepath, filename });
            return result;
        },

        chartScreenshot: async ({ symbol = 'BTCUSD', interval = '1H', theme = 'dark', name = null } = {}) => {
            const cleanSymbol = String(symbol).replace(/[^a-zA-Z0-9]/g, '').toUpperCase() || 'BTCUSD';
            const cleanInterval = String(interval).toUpperCase();
            const targetUrl = `https://www.tradingview.com/chart/?symbol=${cleanSymbol}&interval=${cleanInterval}&theme=${theme}`;

            return withEphemeralPage(async (page) => {
                await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 30_000 });
                await page.waitForTimeout(2000); // Allow TradingView canvas to render candles

                if (!fs.existsSync(screenshotDir)) fs.mkdirSync(screenshotDir, { recursive: true });
                const shotName = name || `chart_${cleanSymbol}_${cleanInterval}`;
                const filename = `${shotName}_${Date.now()}.png`;
                const filepath = path.join(screenshotDir, filename);
                await page.screenshot({ path: filepath, fullPage: false });

                const result = {
                    success: true,
                    symbol: cleanSymbol,
                    interval: cleanInterval,
                    url: targetUrl,
                    path: filepath,
                    filename,
                    timestamp: Date.now()
                };
                BrowserTool.emitAction('chartScreenshot', { symbol: cleanSymbol, interval: cleanInterval, path: filepath, filename });
                return result;
            });
        },

        scrapeDocs: async ({ url, maxChars = 15_000, allowLocal = false } = {}) => {
            if (!url) return { success: false, error: 'url parameter is required' };
            const check = validateExternalUrl(url, { allowLocal });
            if (!check.valid) return { success: false, url, error: check.error, blocked: true };

            return withEphemeralPage(async (page) => {
                const res = await page.goto(check.url, { waitUntil: 'domcontentloaded', timeout: 30_000 });
                const title = await page.title();
                const rawText = String(await page.evaluate(extractCleanDomText, null) || '');
                const guard = sanitizeWebContent(rawText, { url: page.url() });
                const cap = Math.max(1000, maxChars);

                return {
                    success: true,
                    url: page.url(),
                    title,
                    status: res?.status(),
                    content: guard.text.slice(0, cap),
                    length: Math.min(guard.text.length, cap),
                    security: {
                        verdict: guard.verdict,
                        riskScore: guard.riskScore,
                        quarantined: guard.quarantined,
                        findings: guard.findings
                    }
                };
            }, { allowLocal });
        },

        renderPage: async ({ url, maxChars = 15_000, waitUntil = 'domcontentloaded', allowLocal = false } = {}) => {
            if (!url) return { success: false, error: 'url parameter is required' };
            const check = validateExternalUrl(url, { allowLocal });
            if (!check.valid) return { success: false, url, error: check.error, blocked: true };

            return withEphemeralPage(async (page) => {
                const res = await page.goto(check.url, { waitUntil, timeout: 25_000 });
                await Promise.resolve(page.waitForLoadState?.('networkidle', { timeout: 2500 })).catch(() => {});
                const title = await page.title();
                const rawText = String(await page.evaluate(extractCleanDomText, null) || '');
                const guard = sanitizeWebContent(rawText, { url: page.url() });

                return {
                    success: true,
                    url: page.url(),
                    title,
                    status: res?.status(),
                    content: guard.text.slice(0, maxChars),
                    method: 'playwright-fallback',
                    length: guard.text.length,
                    security: {
                        verdict: guard.verdict,
                        riskScore: guard.riskScore,
                        quarantined: guard.quarantined,
                        findings: guard.findings
                    }
                };
            }, { allowLocal });
        },

        eval: async ({ code }) => {
            const page   = await getPage();
            const result = await page.evaluate(code);
            touchIdleTimer();
            return { success: true, result: String(result ?? '').slice(0, 3_000) };
        },

        wait: async ({ selector, timeout = 10_000 }) => {
            const page = await getPage();
            await page.waitForSelector(selector, { timeout });
            touchIdleTimer();
            return { success: true, selector };
        },

        close: async () => {
            clearIdleTimer();
            if (_page)    { try { await _page.close();    } catch {} _page    = null; }
            if (_context) { try { await _context.close(); } catch {} _context = null; }
            if (_browser) { try { await _browser.close(); } catch {} _browser = null; }
            return { success: true };
        }
    }
};
