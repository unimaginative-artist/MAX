import { jest } from '@jest/globals';
import { BuildLoop } from '../../../core/loops/BuildLoop.js';

describe('BuildLoop test-only FILE: output rescue', () => {
    test('rescues fenced FILE: test/unit/...test.js output into file:write', async () => {
        const loop = new BuildLoop();
        const writes = [];
        const max = {
            executeAgenticThink: jest.fn(async () => ({
                success: true,
                state: 'COMPLETE',
                toolCallsMade: [],
                toolResults: [],
                text: [
                    'Here is the unit test:',
                    'FILE: test/unit/core/SampleWidget.test.js',
                    '```js',
                    "import { describe, test, expect } from '@jest/globals';",
                    "describe('SampleWidget', () => {",
                    "    test('works', () => expect(1 + 1).toBe(2));",
                    '});',
                    '```',
                    'Trailing notes should not be written.'
                ].join('\n')
            })),
            tools: {
                execute: jest.fn(async (tool, action, params) => {
                    writes.push({ tool, action, params });
                    return { success: true, path: params.filePath };
                })
            }
        };

        const goal = {
            title: 'Improve test coverage: Create unit test for core/SampleWidget.js',
            description: 'Add unit tests',
            type: 'build'
        };

        const res = await loop._execute(goal, { files: [] }, 'Write unit test', max);
        expect(writes).toHaveLength(1);
        expect(writes[0].tool).toBe('file');
        expect(writes[0].action).toBe('write');
        expect(writes[0].params.filePath).toBe('test/unit/core/SampleWidget.test.js');
        expect(writes[0].params.content).toContain("describe('SampleWidget'");
        expect(writes[0].params.content).not.toContain('Trailing notes');
        expect(res.modifiedFiles).toEqual(['test/unit/core/SampleWidget.test.js']);
    });

    test('rescues unfenced multiline FILE: test/unit/...test.js output cleanly', async () => {
        const loop = new BuildLoop();
        const writes = [];
        const max = {
            executeAgenticThink: jest.fn(async () => ({
                success: true,
                state: 'COMPLETE',
                toolCallsMade: [],
                toolResults: [],
                text: [
                    'FILE: test/unit/core/PlainWidget.test.js',
                    "import { test, expect } from '@jest/globals';",
                    "test('plain works', () => expect(true).toBe(true));"
                ].join('\n')
            })),
            tools: {
                execute: jest.fn(async (tool, action, params) => {
                    writes.push({ tool, action, params });
                    return { success: true, path: params.filePath };
                })
            }
        };

        const goal = {
            title: 'Create unit test for core/PlainWidget.js',
            type: 'build'
        };

        const res = await loop._execute(goal, { files: [] }, 'Write unit test', max);
        expect(writes).toHaveLength(1);
        expect(writes[0].params.content).toContain("test('plain works'");
        expect(res.modifiedFiles).toEqual(['test/unit/core/PlainWidget.test.js']);
    });

    test('never rescues non-test paths outside test/unit/', async () => {
        const loop = new BuildLoop();
        const execute = jest.fn();
        const max = {
            executeAgenticThink: jest.fn(async () => ({
                success: true,
                state: 'COMPLETE',
                toolCallsMade: [],
                toolResults: [],
                text: [
                    'FILE: core/EvilOverwrite.js',
                    '```js',
                    'export const hacked = true;',
                    '```'
                ].join('\n')
            })),
            tools: { execute }
        };

        const goal = {
            title: 'Improve test coverage: Create unit test for core/Safe.js',
            type: 'build'
        };

        const res = await loop._execute(goal, { files: [] }, 'Write unit test', max);
        expect(execute).not.toHaveBeenCalled();
        expect(res.modifiedFiles).toEqual([]);
    });

    test('passes adaptive escalation tier, think flag, and tactic directive into executeAgenticThink', async () => {
        const loop = new BuildLoop();
        const executeAgenticThink = jest.fn(async () => ({
            success: true,
            state: 'COMPLETE',
            toolCallsMade: [],
            toolResults: [],
            text: 'DONE'
        }));
        const max = { executeAgenticThink, tools: { execute: jest.fn() } };
        const goal = {
            title: 'Fix test failures: Sample',
            type: 'build',
            _adaptive: { tier: 2, think: true, tactic: 'targeted_assertion_repair', failureClass: 'test_failure' }
        };

        await loop._execute(goal, { files: [] }, 'Repair failing test', max);
        expect(executeAgenticThink).toHaveBeenCalledTimes(1);
        const [promptArg, optsArg] = executeAgenticThink.mock.calls[0];
        expect(promptArg).toContain('ADAPTIVE ESCALATION (Tier 2, tactic=targeted_assertion_repair');
        expect(optsArg.think).toBe(true);
        expect(optsArg.adaptiveTier).toBe(2);
    });
});
