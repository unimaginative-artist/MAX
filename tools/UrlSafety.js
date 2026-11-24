// ═══════════════════════════════════════════════════════════════════════════
// UrlSafety.js — SSRF URL guard, thin JS-shell detection & redirect unwrapper
// ═══════════════════════════════════════════════════════════════════════════

const BLOCKED_HOSTNAMES = new Set([
    'localhost',
    'metadata',
    'metadata.google.internal'
]);

const GOOGLE_REDIRECT_HOSTS = new Set([
    'news.google.com',
    'consent.google.com'
]);

const BROWSER_USER_AGENT = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';

/**
 * Check whether an IPv4 dotted-quad string falls into loopback, private,
 * CGNAT, link-local, unspecified, or reserved/multicast ranges.
 */
function isPrivateIPv4(ip) {
    const match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(ip);
    if (!match) return false;
    const octets = match.slice(1).map(Number);
    if (octets.some(n => n < 0 || n > 255)) return false;

    const [a, b] = octets;
    return (
        a === 0 ||
        a === 10 ||
        a === 127 ||
        (a === 100 && b >= 64 && b <= 127) ||
        (a === 169 && b === 254) ||
        (a === 172 && b >= 16 && b <= 31) ||
        (a === 192 && b === 168) ||
        a >= 224
    );
}

/**
 * Check whether a normalized hostname or IP literal targets loopback,
 * RFC1918, link-local/metadata, ULA, or internal hostnames.
 */
function isPrivateOrReservedHost(hostname) {
    const clean = String(hostname || '')
        .replace(/^\[|\]$/g, '')
        .split('%')[0]
        .replace(/\.$/, '')
        .toLowerCase();

    if (!clean) return true;
    if (
        BLOCKED_HOSTNAMES.has(clean) ||
        clean.endsWith('.localhost') ||
        clean.endsWith('.local') ||
        clean.endsWith('.internal')
    ) {
        return true;
    }

    if (isPrivateIPv4(clean)) return true;

    // Loopback / unspecified IPv6 literals
    if (
        clean === '::' ||
        clean === '::1' ||
        clean === '0:0:0:0:0:0:0:0' ||
        clean === '0:0:0:0:0:0:0:1'
    ) {
        return true;
    }

    // Link-local (fe80::/10) and unique local (fc00::/7)
    if (/^fe[89ab][0-9a-f]?:/i.test(clean) || /^f[cd][0-9a-f]{2}:/i.test(clean)) {
        return true;
    }

    // IPv4-mapped IPv6 dotted form: ::ffff:127.0.0.1
    const v4MappedDotted = /^(?:::ffff:|0:0:0:0:0:ffff:)(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(clean);
    if (v4MappedDotted && isPrivateIPv4(v4MappedDotted[1])) {
        return true;
    }

    // IPv4-mapped IPv6 normalized WHATWG hex form: ::ffff:7f00:1
    const v4MappedHex = /^(?:::ffff:|0:0:0:0:0:ffff:)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(clean);
    if (v4MappedHex) {
        const hi = parseInt(v4MappedHex[1], 16);
        const lo = parseInt(v4MappedHex[2], 16);
        const ipv4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
        if (isPrivateIPv4(ipv4)) return true;
    }

    return false;
}

/**
 * Validate an external URL for safe HTTP/HTTPS fetching and browser navigation.
 * Blocks non-HTTP(S) schemes and loopback/private/link-local targets unless allowLocal is true.
 */
export function validateExternalUrl(rawUrl, { allowLocal = false } = {}) {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
        return { valid: false, error: 'Invalid URL' };
    }

    const cleaned = rawUrl.trim();
    let parsed;
    try {
        parsed = new URL(cleaned);
    } catch {
        return { valid: false, error: 'Invalid URL' };
    }

    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return { valid: false, error: `Blocked URL scheme (${parsed.protocol}): only http/https allowed` };
    }

    const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!allowLocal && isPrivateOrReservedHost(hostname)) {
        return { valid: false, error: `Blocked URL (${hostname}): private/loopback addresses are disallowed` };
    }

    return { valid: true, url: cleaned, normalizedUrl: parsed.toString(), hostname };
}

/**
 * Detect when HTTP HTML extraction yielded a thin client-rendered SPA shell
 * or JS-required interstitial that should be escalated to Playwright.
 */
export function isThinJsShell(extractedText = '', rawHtml = '') {
    const clean = String(extractedText || '').trim();
    if (clean.length >= 220) return false;

    if (/enable javascript|javascript is required|please turn on javascript|you need to enable javascript|checking your browser|just a moment/i.test(clean)) {
        return true;
    }

    const html = String(rawHtml || '');
    if (
        clean.length < 180 &&
        /<script\b/i.test(html) &&
        (/<div[^>]+id=["'](?:root|__next|app|__nuxt)["']/i.test(html) || /data-reactroot|<noscript\b/i.test(html))
    ) {
        return true;
    }

    return false;
}

/**
 * Check if a URL is a Google News article/RSS wrapper link.
 */
export function isGoogleNewsRedirectUrl(rawUrl = '') {
    try {
        const parsed = new URL(String(rawUrl || '').trim());
        return parsed.hostname.toLowerCase() === 'news.google.com' &&
            /^\/(?:rss\/)?(?:articles|read)\//i.test(parsed.pathname);
    } catch {
        return false;
    }
}

function buildComposedSignal(timeoutMs, callerSignal) {
    const timerSignal = AbortSignal.timeout(timeoutMs);
    if (callerSignal && typeof AbortSignal.any === 'function') {
        return AbortSignal.any([timerSignal, callerSignal]);
    }
    return timerSignal;
}

function isAcceptableResolvedArticle(candidateUrl, { allowGoogleRoot = false } = {}) {
    const check = validateExternalUrl(candidateUrl, { allowLocal: false });
    if (!check.valid) return false;
    if (GOOGLE_REDIRECT_HOSTS.has(check.hostname)) return false;
    if (!allowGoogleRoot && (check.hostname === 'google.com' || check.hostname === 'www.google.com')) {
        return false;
    }
    return true;
}

/**
 * Attempt to unwrap Google News article wrapper links into the underlying publisher URL
 * via standard HTTP redirects or canonical metadata (never bypassing consent/CAPTCHA gates).
 */
export async function resolveRedirectUrl(rawUrl, { fetchImpl = globalThis.fetch, signal = null, timeoutMs = 6000 } = {}) {
    if (!isGoogleNewsRedirectUrl(rawUrl) || typeof fetchImpl !== 'function') {
        return { resolved: false, url: rawUrl };
    }

    try {
        const res = await fetchImpl(rawUrl, {
            method: 'GET',
            redirect: 'follow',
            signal: buildComposedSignal(timeoutMs, signal),
            headers: { 'User-Agent': BROWSER_USER_AGENT }
        });

        if (res?.url && isAcceptableResolvedArticle(res.url, { allowGoogleRoot: true })) {
            return { resolved: true, url: res.url };
        }

        if (res?.ok && typeof res.text === 'function') {
            const html = (await res.text()).slice(0, 65536);
            const canonicalMatch =
                /<link[^>]+rel=["']canonical["'][^>]+href=["'](https?:\/\/[^"']+)["']/i.exec(html) ||
                /<link[^>]+href=["'](https?:\/\/[^"']+)["'][^>]+rel=["']canonical["']/i.exec(html) ||
                /data-n-au=["'](https?:\/\/[^"']+)["']/i.exec(html);

            const candidate = canonicalMatch?.[1];
            if (candidate && isAcceptableResolvedArticle(candidate)) {
                return { resolved: true, url: candidate };
            }
        }
    } catch {
        // Non-fatal: caller retains original URL
    }

    return { resolved: false, url: rawUrl };
}
