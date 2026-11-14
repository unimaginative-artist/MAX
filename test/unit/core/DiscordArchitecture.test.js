import { jest } from '@jest/globals';
import { DiscordUIFactory } from '../../../core/DiscordUIFactory.js';
import { DiscordTool, DiscordStreamMerger, deliverDiscordChatReply } from '../../../tools/DiscordTool.js';

describe('Discord chat reply delivery', () => {
    const mockMessage = () => ({
        id: 'test-message',
        channel: { sendTyping: jest.fn().mockResolvedValue(undefined) },
        reply: jest.fn().mockResolvedValue(undefined)
    });

    test('sends the response once', async () => {
        const msg = mockMessage();
        await deliverDiscordChatReply(msg, {}, async () => 'Hey Barry.');
        expect(msg.reply).toHaveBeenCalledTimes(1);
        expect(msg.reply).toHaveBeenCalledWith(expect.objectContaining({ content: 'Hey Barry.' }));
    });

    test('reports model failures and empty replies in Discord', async () => {
        const failed = mockMessage();
        const empty = mockMessage();
        await deliverDiscordChatReply(failed, {}, async () => { throw new Error('Ollama unavailable'); });
        await deliverDiscordChatReply(empty, {}, async () => '  ');
        expect(failed.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('hit an error') }));
        expect(empty.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('usable answer') }));
    });

    test('aborts a stalled turn and suppresses its late reply', async () => {
        const msg = mockMessage();
        let signal;
        let finish;
        const respond = (_, options) => {
            signal = options.signal;
            return new Promise(resolve => { finish = resolve; });
        };
        await deliverDiscordChatReply(msg, {}, respond, { timeoutMs: 10 });
        expect(signal.aborted).toBe(true);
        expect(msg.reply).toHaveBeenCalledWith(expect.objectContaining({ content: expect.stringContaining('took too long') }));
        finish('Late answer');
        await Promise.resolve();
        expect(msg.reply).toHaveBeenCalledTimes(1);
    });
});

describe('Discord Architecture Suite (v2.0)', () => {
    describe('DiscordStreamMerger', () => {
        test('debounces edits within interval window and flushes on done', async () => {
            const editMock = jest.fn().mockResolvedValue(true);
            const targetMessage = { edit: editMock };
            const merger = new DiscordStreamMerger(targetMessage, 50);

            merger.update({ content: 'Step 1: Inspecting' });
            merger.update({ content: 'Step 2: Testing' });
            merger.update({ content: 'Step 3: Verifying' });

            // Immediately after updates, edit has not been called yet (debounced)
            expect(editMock).not.toHaveBeenCalled();

            await merger.done();

            expect(editMock).toHaveBeenCalledTimes(1);
            expect(editMock).toHaveBeenCalledWith(expect.objectContaining({
                content: 'Step 3: Verifying'
            }));
        });
    });

    describe('DiscordUIFactory Extensions', () => {
        test('createShowcaseEmbed builds formatted embeds for milestones', () => {
            const tradeEmbed = DiscordUIFactory.createShowcaseEmbed({
                type: 'trade_sniper',
                symbol: 'SOL-USD',
                description: 'Long executed at $184.20'
            });
            expect(tradeEmbed.data.title).toContain('Sniper Trade Executed');
            expect(tradeEmbed.data.description).toBe('Long executed at $184.20');

            const patchEmbed = DiscordUIFactory.createShowcaseEmbed({
                type: 'autonomous_patch',
                description: 'Self-modification committed and verified'
            });
            expect(patchEmbed.data.title).toContain('Autonomous Code Patch');

            const squadEmbed = DiscordUIFactory.createShowcaseEmbed({
                type: 'squad_mission',
                description: 'Manus team delivered sprint goal'
            });
            expect(squadEmbed.data.title).toContain('Multi-Agent Team Mission');
        });

        test('createThreadSummaryEmbed builds clean thread link card', () => {
            const embed = DiscordUIFactory.createThreadSummaryEmbed({
                task: 'Refactor database pool',
                threadUrl: 'https://discord.com/channels/123/456',
                durationMs: 4500,
                success: true,
                summary: 'Refactored 3 files'
            });

            expect(embed.data.title).toContain('Task Completed');
            expect(embed.data.description).toContain('dedicated thread');
            expect(embed.data.fields.some(f => f.name.includes('Duration') && f.value.includes('4.5s'))).toBe(true);
        });

        test('createTaskProgressEmbed formats dynamic step and progress bar', () => {
            const embed = DiscordUIFactory.createTaskProgressEmbed({
                task: 'Synthesizing test cases',
                step: 2,
                totalSteps: 4,
                currentAction: 'Running unit tests'
            });

            expect(embed.data.title).toContain('Synthesizing test cases');
            expect(embed.data.description).toContain('**Step 2/4:** Running unit tests');
            expect(embed.data.description).toContain('50%');
        });
    });

    describe('DiscordTool Actions', () => {
        test('createThread and sendShowcase are registered as tool actions', () => {
            expect(typeof DiscordTool.actions.createThread).toBe('function');
            expect(typeof DiscordTool.actions.sendShowcase).toBe('function');
            expect(typeof DiscordTool.createThread).toBe('function');
            expect(typeof DiscordTool.sendShowcase).toBe('function');
            expect(DiscordTool.DiscordStreamMerger).toBe(DiscordStreamMerger);
        });
    });
});
