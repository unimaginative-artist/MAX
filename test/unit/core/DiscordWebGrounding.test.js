import { jest } from '@jest/globals';
import {
    gatherDiscordWebEvidence,
    formatDiscordWebTurn,
    DISCORD_WEB_EVIDENCE_MAX_CHARS,
    DISCORD_WEB_REPLY_MAX_TOKENS
} from '../../../core/DiscordRouter.js';

describe('Discord Web Grounding', () => {
    test('injects explicit ## Failed Scrapes notice when URL fetch fails so model does not guess content', async () => {
        const execute = jest.fn(async () => ({ success: false, error: 'HTTP 403' }));

        const res = await gatherDiscordWebEvidence({
            content: 'scrape https://blocked.example.com/report',
            history: [],
            tools: { execute },
            allowTools: true
        });

        expect(execute).toHaveBeenCalledTimes(1);
        expect(execute).toHaveBeenCalledWith('web', 'fetch', expect.objectContaining({
            url: 'https://blocked.example.com/report',
            maxChars: 3500
        }));
        expect(res.scrapedCount).toBe(0);
        expect(res.failures).toEqual([{ url: 'https://blocked.example.com/report', error: 'HTTP 403' }]);
        expect(res.liveWebEvidence).toContain('## Failed Scrapes (DO NOT invent or guess content for these URLs');
        expect(res.liveWebEvidence).toContain('- https://blocked.example.com/report: HTTP 403');
    });

    test('injects scraped page evidence and expands formatDiscordWebTurn reply budget to 550 tokens / 6500 chars', async () => {
        const longEvidenceBody = 'Rendered documentation section. '.repeat(250);
        const execute = jest.fn(async () => ({
            success: true,
            method: 'playwright-fallback',
            content: longEvidenceBody
        }));

        const res = await gatherDiscordWebEvidence({
            content: 'summarize https://spa.example.com/docs',
            history: [],
            tools: { execute },
            allowTools: true
        });

        expect(res.scrapedCount).toBe(1);
        expect(res.failures).toHaveLength(0);
        expect(res.liveWebEvidence).toContain('## Scraped Page (https://spa.example.com/docs, method=playwright-fallback):');

        const hugeEvidence = `\n\n${'X'.repeat(8000)}`;
        const webTurn = formatDiscordWebTurn('summarize https://spa.example.com/docs', hugeEvidence);
        expect(DISCORD_WEB_EVIDENCE_MAX_CHARS).toBe(6500);
        expect(DISCORD_WEB_REPLY_MAX_TOKENS).toBe(550);
        expect(webTurn.maxTokens).toBe(550);
        expect(webTurn.userTurnContent.length).toBeLessThanOrEqual(
            'summarize https://spa.example.com/docs\n\nUse and cite the following scraped web evidence:'.length + 6500
        );

        // Non-web chat turns preserve compact token caps
        expect(formatDiscordWebTurn('Hey MAX', '').maxTokens).toBe(120);
        expect(formatDiscordWebTurn('A'.repeat(180), '').maxTokens).toBe(240);
    });

    test('runs web:search + top-2 scrape for topic lookups and blocks tools for unauthorized users', async () => {
        const execute = jest.fn(async (tool, action, params) => {
            if (action === 'search') {
                return {
                    success: true,
                    source: 'bing-rss',
                    results: [
                        { title: 'Result 1', url: 'https://a.example.com/1', snippet: 'One' },
                        { title: 'Result 2', url: 'https://b.example.com/2', snippet: 'Two' },
                        { title: 'Result 3', url: 'https://c.example.com/3', snippet: 'Three' }
                    ]
                };
            }
            return { success: true, content: `Content for ${params.url}` };
        });

        const unauth = await gatherDiscordWebEvidence({
            content: 'scrape the web for AI agent benchmarks',
            history: [],
            tools: { execute },
            allowTools: false
        });
        expect(execute).not.toHaveBeenCalled();
        expect(unauth.liveWebEvidence).toBe('');

        const auth = await gatherDiscordWebEvidence({
            content: 'scrape the web for AI agent benchmarks',
            history: [],
            tools: { execute },
            allowTools: true
        });
        expect(execute).toHaveBeenCalledWith('web', 'search', expect.objectContaining({ query: 'AI agent benchmarks', limit: 5 }));
        expect(execute).toHaveBeenCalledWith('web', 'fetch', expect.objectContaining({ url: 'https://a.example.com/1', maxChars: 2200 }));
        expect(execute).toHaveBeenCalledWith('web', 'fetch', expect.objectContaining({ url: 'https://b.example.com/2', maxChars: 2200 }));
        expect(auth.liveWebEvidence).toContain('## Live Web Search Results (Source: bing-rss, Query: "AI agent benchmarks")');
        expect(auth.liveWebEvidence).toContain('### Scraped Excerpt (https://a.example.com/1):');
    });

    test('uses prior non-web history turn or default tech news fallback for vague queries', async () => {
        const execute = jest.fn(async () => ({
            success: true,
            source: 'google-news-rss',
            results: [{ title: 'Headline', url: 'https://news.example.com/1', snippet: 'Snippet' }]
        }));

        await gatherDiscordWebEvidence({
            content: 'search the web and surprise me',
            history: [
                { role: 'user', content: 'Tell me about Nvidia Blackwell GPU benchmarks' },
                { role: 'assistant', content: 'Sure.' }
            ],
            tools: { execute },
            allowTools: true
        });
        expect(execute).toHaveBeenCalledWith('web', 'search', expect.objectContaining({
            query: 'Tell me about Nvidia Blackwell GPU benchmarks'
        }));

        execute.mockClear();
        await gatherDiscordWebEvidence({
            content: 'search the web and surprise me',
            history: [],
            tools: { execute },
            allowTools: true
        });
        expect(execute).toHaveBeenCalledWith('web', 'search', expect.objectContaining({
            query: 'latest breaking technology AI news today'
        }));
    });
});
