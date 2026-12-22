import { jest } from '@jest/globals';
import {
    gatherDiscordImageEvidence,
    initializeDiscordResearchSubsystem
} from '../../../core/DiscordResearchController.js';

describe('DiscordResearchController — Vision pre-grounding & Research delivery', () => {
    test('gathers fenced visual evidence for up to 3 image attachments and ignores non-images', async () => {
        const execute = jest.fn(async (_tool, _action, { url }) => ({
            success: true,
            model: 'qwen3.5-4b',
            fencedAnalysis: `<untrusted_web_content source="${url}">Screenshot text</untrusted_web_content>`
        }));

        const out = await gatherDiscordImageEvidence({
            attachments: [
                { name: 'a.png', url: 'https://cdn.discordapp.com/a.png', contentType: 'image/png' },
                { name: 'notes.txt', url: 'https://cdn.discordapp.com/notes.txt', contentType: 'text/plain' },
                { name: 'b.webp', url: 'https://cdn.discordapp.com/b.webp', contentType: 'image/webp' }
            ],
            content: 'What is in these screenshots?',
            tools: { execute },
            allowTools: true
        });

        expect(execute).toHaveBeenCalledTimes(2);
        expect(out).toContain('UPLOADED IMAGE ANALYSIS');
        expect(out).toContain('a.png');
        expect(out).toContain('b.webp');
        expect(out).not.toContain('notes.txt');
    });

    test('delivers verified report attachment via discord:reply and falls back to discord:send if reply fails', async () => {
        const calls = [];
        const fakeMax = {
            researchStore: { listResumableJobs: () => [] },
            researchAgent: {
                runJob: jest.fn(async (id) => ({
                    id,
                    status: 'completed',
                    reportPath: '/tmp/res_1.md',
                    reportVerified: true,
                    origin: { channelId: 'ch1', messageId: 'm1' }
                })),
                formatDiscordSummary: () => 'Research complete!'
            },
            tools: {
                execute: jest.fn(async (tool, action, params) => {
                    calls.push({ tool, action, params });
                    if (action === 'reply') return { success: false, error: 'Message deleted' };
                    return { success: true };
                })
            }
        };

        initializeDiscordResearchSubsystem(fakeMax, { DiscordTool: { connected: true }, autoResume: false });
        const finished = await fakeMax._runDiscordResearchJob('res_1', { channelId: 'ch1', messageId: 'm1' });

        expect(finished.status).toBe('completed');
        expect(calls).toHaveLength(2);
        expect(calls[0].action).toBe('reply');
        expect(calls[0].params.files).toEqual([{ attachment: '/tmp/res_1.md', name: 'res_1-report.md' }]);
        expect(calls[1].action).toBe('send');
        expect(calls[1].params.files).toEqual([{ attachment: '/tmp/res_1.md', name: 'res_1-report.md' }]);
    });
});
