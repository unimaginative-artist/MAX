import {
    formatSomaHandoffFooter,
    appendSomaHandoff,
    chunkDiscordMessage
} from '../../core/SomaHandoffFormatter.js';
import { DiscordBotExchangeGuard } from '../../core/DiscordBotExchangeGuard.js';

describe('SomaHandoffFormatter — Phase 3 Max <-> SOMA Discord handoff & chunking', () => {
    test('formatSomaHandoffFooter emits exact URLs, relative file paths, and 1-line Next move', () => {
        const footer = formatSomaHandoffFooter({
            text: 'Checked core/MAX.js and server/server.js against https://docs.discord.js.org/guide',
            paths: ['tools/ShellTool.js'],
            owner: 'soma_ready',
            nextMove: 'Ready for SOMA to integrate into Machine A workflow.'
        });
        expect(footer).toContain('Files: tools/ShellTool.js, core/MAX.js, server/server.js');
        expect(footer).toContain('URLs: https://docs.discord.js.org/guide');
        expect(footer).toContain('Next move: [SOMA ready] Ready for SOMA to integrate into Machine A workflow.');
    });

    test('appendSomaHandoff does not duplicate Next move if already present', () => {
        const already = 'Checked core/MAX.js.\n\nNext move: [MAX local] Run Jest.';
        expect(appendSomaHandoff(already)).toBe(already);
    });

    test('chunkDiscordMessage keeps all chunks <= 2000 chars and balances code fences cleanly', () => {
        const longCode = '```js\n' + Array.from({ length: 80 }, (_, i) => `const line_${i} = "value_${i}_padding_text";`).join('\n') + '\n```';
        const chunks = chunkDiscordMessage(longCode, 600);
        expect(chunks.length).toBeGreaterThan(2);
        for (const c of chunks) {
            expect(c.length).toBeLessThanOrEqual(600);
            const fenceCount = (c.match(/```/g) || []).length;
            expect(fenceCount % 2).toBe(0); // Every chunk has balanced opening/closing fences!
        }
    });

    test('DiscordBotExchangeGuard allows passive SOMA recognition without auto-replying when not addressed', () => {
        const guard = new DiscordBotExchangeGuard({ allowedBotIds: ['soma_bot_1'] });
        expect(guard.isAllowedPeerBot({ authorId: 'soma_bot_1', authorUsername: 'SOMA' })).toBe(true);
        const gate = guard.evaluateBotMessage({
            channelId: 'shared_ch',
            authorId: 'soma_bot_1',
            authorUsername: 'SOMA',
            mentionedSelf: false,
            repliedToSelf: false
        });
        expect(gate.allowed).toBe(false);
        expect(gate.reason).toBe('not_addressed_to_max');
    });
});
