// ═══════════════════════════════════════════════════════════════════════════
// isolated-browser-worker.mjs — Secret-free isolated Playwright worker
// Runs in a stripped child process (no API keys, no Discord tokens, no .env).
// Blocks all private/loopback/metadata network requests and disallowed domains
// at the Playwright route layer before any request leaves the browser.
// ═══════════════════════════════════════════════════════════════════════════

import { validateResolvedUrl } from '../../tools/UrlSafety.js';
import { isDomainAllowedByScope } from './ResearchScope.js';

async function main() {
    const rawInput = process.argv[2];
    if (!rawInput) {
        process.stdout.write(JSON.stringify({ ok: false, error: 'Missing worker payload' }));
        process.exit(1);
    }

    const { url, scope = {}, timeoutMs = 15000, maxBytes = 1024 * 1024 } = JSON.parse(rawInput);

    // Pre-flight SSRF + domain check before launching browser
    const precheck = await validateResolvedUrl(url, { allowLocal: false });
    if (!precheck.valid) {
        process.stdout.write(JSON.stringify({ ok: false, blocked: true, error: precheck.error }));
        process.exit(0);
    }
    const domCheck = isDomainAllowedByScope(precheck.hostname, scope);
    if (!domCheck.allowed) {
        process.stdout.write(JSON.stringify({ ok: false, blocked: true, error: domCheck.reason }));
        process.exit(0);
    }

    let playwright;
    try {
        playwright = await import('playwright');
    } catch {
        process.stdout.write(JSON.stringify({ ok: false, error: 'Playwright not installed in isolated worker' }));
        process.exit(0);
    }

    const browser = await playwright.chromium.launch({
        headless: true,
        args: ['--no-sandbox', '--disable-dev-shm-usage']
    });

    try {
        const context = await browser.newContext({
            userAgent: 'MAXResearchBot/1.0 (Isolated)',
            javaScriptEnabled: true,
            acceptDownloads: false
        });
        const page = await context.newPage();

        await page.route('**/*', async (route) => {
            const reqUrl = route.request().url();
            const check = await validateResolvedUrl(reqUrl, { allowLocal: false });
            if (!check.valid) return route.abort('blockedbyclient');
            if (route.request().isNavigationRequest()) {
                const dCheck = isDomainAllowedByScope(check.hostname, scope);
                if (!dCheck.allowed) return route.abort('blockedbyclient');
            }
            return route.continue();
        });

        await page.goto(precheck.url, { waitUntil: 'domcontentloaded', timeout: timeoutMs });
        const finalUrl = page.url();
        const finalCheck = await validateResolvedUrl(finalUrl, { allowLocal: false });
        if (!finalCheck.valid || !isDomainAllowedByScope(finalCheck.hostname, scope).allowed) {
            process.stdout.write(JSON.stringify({ ok: false, blocked: true, error: 'Blocked final browser URL' }));
            return;
        }

        const data = await page.evaluate(() => ({
            title: document.title || '',
            text: document.body?.innerText || '',
            links: Array.from(document.querySelectorAll('a[href]'))
                .slice(0, 60)
                .map(a => ({ url: a.href, text: (a.innerText || '').trim().slice(0, 120) }))
        }));

        const text = String(data.text || '').slice(0, maxBytes);
        process.stdout.write(JSON.stringify({
            ok: true,
            url: finalUrl,
            title: data.title,
            text,
            bytes: Buffer.byteLength(text, 'utf8'),
            links: data.links
        }));
    } catch (err) {
        process.stdout.write(JSON.stringify({ ok: false, error: err.message }));
    } finally {
        await browser.close().catch(() => {});
    }
}

main().catch(err => {
    process.stdout.write(JSON.stringify({ ok: false, error: err.message }));
    process.exit(1);
});
