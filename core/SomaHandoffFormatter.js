// ═══════════════════════════════════════════════════════════════════════════
// SomaHandoffFormatter.js — Clean Max <-> SOMA Discord handoff protocol
// & paragraph/code-fence-aware Discord 2000-char chunker.
//
// Formats exact URLs, relative workspace paths, and a 1-line `Next move:`
// recommendation so SOMA's PeerAgentHandoff.js parser extracts them reliably.
// ═══════════════════════════════════════════════════════════════════════════

import { extractArtifactsFromOutput } from './WarpExecutionBlock.js';

export const DISCORD_MAX_CHUNK_CHARS = 1950;

/**
 * Format clean machine-readable handoff lines for SOMA's PeerAgentHandoff parser:
 *   - Exact URLs (https://...)
 *   - Exact relative file paths (core/..., server/..., src/..., test/..., tests/...)
 *   - 1-line `Next move:` recommendation (max_local vs soma_ready)
 */
export function formatSomaHandoffFooter({
    text = '',
    urls = [],
    paths = [],
    nextMove = '',
    owner = 'soma_ready' // 'max_local' | 'soma_ready'
} = {}) {
    const auto = extractArtifactsFromOutput(text);
    const mergedUrls = [...new Set([...(Array.isArray(urls) ? urls : []), ...auto.extractedUrls])]
        .filter(u => /^https?:\/\//i.test(String(u)))
        .slice(0, 6);
    const mergedPaths = [...new Set([...(Array.isArray(paths) ? paths : []), ...auto.extractedPaths])]
        .map(p => String(p).replace(/\\/g, '/').trim())
        .filter(Boolean)
        .slice(0, 10);

    const lines = [];
    if (mergedPaths.length > 0) {
        lines.push(`Files: ${mergedPaths.join(', ')}`);
    }
    if (mergedUrls.length > 0) {
        lines.push(`URLs: ${mergedUrls.join(' ')}`);
    }
    const moveText = String(nextMove || '').trim()
        || (owner === 'max_local'
            ? 'MAX should execute the follow-up edit/test locally.'
            : 'Ready for SOMA to review or act on.');
    const ownerTag = owner === 'max_local' ? '[MAX local]' : '[SOMA ready]';
    lines.push(`Next move: ${ownerTag} ${moveText}`);

    return lines.join('\n');
}

/**
 * Append a SOMA handoff footer to a Discord message without duplicating an
 * already-present `Next move:` line.
 */
export function appendSomaHandoff(message, options = {}) {
    const base = String(message || '').trim();
    if (!base) return base;
    if (/\bNext move:/i.test(base)) return base;
    const footer = formatSomaHandoffFooter({ ...options, text: base });
    return `${base}\n\n${footer}`;
}

/**
 * Split a long Discord reply into <= maxLen chunks while respecting paragraph
 * breaks and keeping triple-backtick code fences balanced across chunk boundaries.
 */
export function chunkDiscordMessage(text, maxLen = DISCORD_MAX_CHUNK_CHARS) {
    const str = String(text ?? '').trim();
    const limit = Math.max(400, Math.min(2000, Number(maxLen) || DISCORD_MAX_CHUNK_CHARS));
    if (!str) return [''];
    if (str.length <= limit) return [str];

    const lines = str.split('\n');
    const chunks = [];
    let current = [];
    let currentLen = 0;
    let activeFence = null; // e.g. '```js' or '```'

    const flush = () => {
        if (current.length === 0) return;
        let body = current.join('\n');
        if (activeFence) {
            body += '\n```';
        }
        chunks.push(body);
        current = activeFence ? [activeFence] : [];
        currentLen = activeFence ? activeFence.length + 1 : 0;
    };

    for (const rawLine of lines) {
        // Reserve room for closing fence (\n```) if inside a code block
        const reserve = activeFence ? 5 : 0;
        const line = rawLine.length > limit - 20 ? rawLine.slice(0, limit - 24) + '...' : rawLine;

        if (currentLen + line.length + 1 + reserve > limit && current.length > 0) {
            flush();
        }

        current.push(line);
        currentLen += line.length + 1;

        const fenceMatch = line.trim().match(/^```([a-zA-Z0-9_-]*)/);
        if (fenceMatch) {
            activeFence = activeFence ? null : `\`\`\`${fenceMatch[1] || ''}`;
        }
    }

    if (current.length > 0) {
        let body = current.join('\n');
        if (activeFence) body += '\n```';
        if (body.trim() !== '```') chunks.push(body);
    }

    return chunks.length > 0 ? chunks : [str.slice(0, limit)];
}
