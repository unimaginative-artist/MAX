import { DiscordBotExchangeGuard } from '../../../core/DiscordBotExchangeGuard.js';

describe('DiscordBotExchangeGuard — SOMA <-> MAX bounded Discord exchange', () => {
    test('allows SOMA bot up to 10 replies, blocks 11th, and resets on human message', () => {
        const guard = new DiscordBotExchangeGuard({ maxReplies: 10 });

        // Reject random third-party bot
        const randomBot = guard.evaluateBotMessage({
            channelId: 'chan-soma',
            authorId: '999',
            authorUsername: 'MEE6',
            mentionedSelf: true
        });
        expect(randomBot.allowed).toBe(false);
        expect(randomBot.reason).toBe('unrecognized_bot');

        // Reject unaddressed SOMA message
        const unaddressed = guard.evaluateBotMessage({
            channelId: 'chan-soma',
            authorId: '111',
            authorUsername: 'SOMA',
            mentionedSelf: false,
            repliedToSelf: false
        });
        expect(unaddressed.allowed).toBe(false);
        expect(unaddressed.reason).toBe('not_addressed_to_max');

        // Allow turns 1..10
        for (let i = 1; i <= 10; i++) {
            const res = guard.evaluateBotMessage({
                channelId: 'chan-soma',
                authorId: '111',
                authorUsername: 'SOMA',
                mentionedSelf: true
            });
            expect(res.allowed).toBe(true);
            expect(res.turnNumber).toBe(i);
            expect(res.isFinalTurn).toBe(i === 10);
        }

        // 11th turn blocked
        const blocked = guard.evaluateBotMessage({
            channelId: 'chan-soma',
            authorId: '111',
            authorUsername: 'SOMA',
            repliedToSelf: true
        });
        expect(blocked.allowed).toBe(false);
        expect(blocked.reason).toBe('bot_reply_limit_reached');

        // Human message resets counter
        guard.recordHumanTurn('chan-soma');
        const afterHuman = guard.evaluateBotMessage({
            channelId: 'chan-soma',
            authorId: '111',
            authorUsername: 'SOMA',
            mentionedSelf: true
        });
        expect(afterHuman.allowed).toBe(true);
        expect(afterHuman.turnNumber).toBe(1);
    });

    test('enforces explicit SOMA_DISCORD_BOT_ID allowlist when configured', () => {
        const guard = new DiscordBotExchangeGuard({ maxReplies: 10, allowedBotIds: ['123456789012345678'] });
        expect(guard.isAllowedPeerBot({ authorId: '123456789012345678', authorUsername: 'OtherName' })).toBe(true);
        expect(guard.isAllowedPeerBot({ authorId: '999999999999999999', authorUsername: 'SOMA' })).toBe(false);
    });
});
