import { jest } from '@jest/globals';
import { assertSafeWorkspacePath, FileTools } from '../../../tools/FileTools.js';
import { ToolRegistry, ObservationTool } from '../../../tools/ToolRegistry.js';
import { MAX } from '../../../core/MAX.js';

describe('ExecutionEngine & Security Contracts', () => {
    describe('FileTools path containment', () => {
        it('rejects path traversal attempts outside workspace root', async () => {
            expect(() => assertSafeWorkspacePath('../secret.txt')).toThrow(/path traversal denied/i);
            expect(() => assertSafeWorkspacePath('../../windows/system32')).toThrow(/path traversal denied/i);
        });

        it('allows valid paths within workspace root', () => {
            const resolved = assertSafeWorkspacePath('src/index.js');
            expect(resolved).toBeTruthy();
        });

        it('returns success: false when tool action receives traversal path', async () => {
            const res = await FileTools.actions.read({ filePath: '../outside.txt' });
            expect(res.success).toBe(false);
            expect(res.error).toMatch(/path traversal denied/i);
        });
    });

    describe('ToolRegistry structured enforcement', () => {
        it('registers and executes ObservationTool', async () => {
            const registry = new ToolRegistry();
            registry.register(ObservationTool);
            const res = await registry.execute('observation', 'record', {
                summary: 'Found 5 references',
                evidence: ['core/MAX.js:10', 'core/AgentLoop.js:20']
            });
            expect(res.success).toBe(true);
            expect(res.type).toBe('inspection');
            expect(res.summary).toBe('Found 5 references');
            expect(res.evidence).toHaveLength(2);
        });

        it('rejects malformed json parameter payload', async () => {
            const registry = new ToolRegistry();
            registry.register(ObservationTool);
            const res = await registry.executeLLMToolCall('TOOL:observation:record:{unquoted_json');
            expect(res.success).toBe(false);
            expect(res.error).toMatch(/malformed/i);
        });
    });

    describe('MAX.execute() execution contract', () => {
        it('returns canonical contract for inspection execution', async () => {
            const max = new MAX({ mode: 'chat' });
            let turn = 0;
            max.brain = {
                _ready: true,
                getStatus: () => ({ backend: 'mock', smart: { ready: true } }),
                think: jest.fn(async () => {
                    turn++;
                    if (turn === 1) {
                        return { text: 'TOOL:file:grep:{"pattern":"execute","dir":"tools"}' };
                    }
                    if (turn === 2) {
                        return { text: 'TOOL:observation:record:{"summary":"found execute method","evidence":["tools/ToolRegistry.js:102"]}' };
                    }
                    return { text: 'Task completed. Found execute method in ToolRegistry.' };
                })
            };
            max.agentBrain = max.brain;
            max.tools.register(FileTools);
            max.tools.register(ObservationTool);
            max._ready = true;

            const result = await max.execute('Search tools for execute', { mode: 'inspect' });
            expect(result).toHaveProperty('success');
            expect(result).toHaveProperty('state');
            expect(result).toHaveProperty('summary');
            expect(result).toHaveProperty('evidence');
            expect(result).toHaveProperty('toolsUsed');
            expect(result).toHaveProperty('toolResults');
            expect(result).toHaveProperty('verification');
            expect(result).toHaveProperty('errors');
            expect(result).toHaveProperty('nextStep');

            expect(result.success).toBe(true);
            expect(result.state).toBe('completed');
            expect(result.toolsUsed).toContain('file.grep');
            expect(result.toolsUsed).toContain('observation.record');
            expect(result.evidence.length).toBeGreaterThan(0);
        });

        it('rejects pure narrative prose in execution mode without tools', async () => {
            const max = new MAX({ mode: 'chat' });
            max.brain = {
                _ready: true,
                getStatus: () => ({ backend: 'mock', smart: { ready: true } }),
                think: jest.fn(async () => {
                    return { text: 'I checked all the files and everything is working properly!' };
                })
            };
            max.agentBrain = max.brain;
            max._ready = true;

            const result = await max.execute('Check file integrity', { mode: 'inspect' });
            expect(result.success).toBe(false);
            expect(['incomplete', 'blocked', 'failed']).toContain(result.state);
            expect(result.toolsUsed).toHaveLength(0);
        });
    });

    describe('agentic loop results', () => {
        // A MAX whose model replies with the given texts in order, and a fake shell
        // tool whose run() answers from `runs` in order (ShellTool's result shape).
        function scriptedMax(replies, runs) {
            const max = new MAX({ mode: 'chat' });
            let turn = 0;
            max.brain = {
                _ready: true,
                getStatus: () => ({ backend: 'mock', smart: { ready: true } }),
                think: jest.fn(async () => ({ text: replies[Math.min(turn++, replies.length - 1)] }))
            };
            max.agentBrain = max.brain;
            let run = 0;
            max.tools.register({ name: 'shell', actions: { run: async ({ command }) => ({ command, ...runs[Math.min(run++, runs.length - 1)] }) } });
            max._ready = true;
            return max;
        }
        const FAIL = { success: false, code: 1, stdout: '1 failing', stderr: 'AssertionError: expected 2 to equal 3' };
        const PASS = { success: true, code: 0, stdout: '3 passing', stderr: '' };

        it('a failed shell step keeps its exit code, stdout and stderr in the receipt and the feedback', async () => {
            const max = scriptedMax(['TOOL:shell:run:{"command":"node test.js"}', 'DONE: tests ran'], [FAIL]);
            const result = await max.executeAgenticThink('Run the tests', {});
            const receipt = result.toolResults[0];
            expect(receipt.success).toBe(false);
            expect(receipt.code).toBe(1);
            expect(receipt.stderr).toMatch(/AssertionError/);
            expect(receipt.error).toBe('Exit code 1');
            const secondCall = max.brain.think.mock.calls[1][1];
            expect(JSON.stringify(secondCall.messages)).toMatch(/AssertionError/);
        });

        it('a failed step that was never redone ends incomplete, not completed', async () => {
            const max = scriptedMax(['TOOL:shell:run:{"command":"node test.js"}', 'DONE: fixed it'], [FAIL]);
            const result = await max.executeAgenticThink('Fix the tests', {});
            expect(result.success).toBe(false);
            expect(result.state).toBe('incomplete');
            expect(result.failedSteps).toHaveLength(1);
        });

        it('a failed step redone successfully later still completes', async () => {
            const max = scriptedMax([
                'TOOL:shell:run:{"command":"node test.js"}',
                'TOOL:shell:run:{"command":"node test.js"}',
                'DONE: tests pass now'
            ], [FAIL, PASS]);
            const result = await max.executeAgenticThink('Fix the tests', {});
            expect(result.success).toBe(true);
            expect(result.state).toBe('completed');
        });

        it('the word "blocked" in prose does not end the run as blocked', async () => {
            const max = scriptedMax([
                'TOOL:shell:run:{"command":"node test.js"}',
                'The first request was blocked by a typo; it runs now. DONE: all good'
            ], [PASS]);
            const result = await max.executeAgenticThink('Run the tests', {});
            expect(result.state).toBe('completed');
        });

        it('a "BLOCKED:" line ends the run as blocked with its reason', async () => {
            const max = scriptedMax(['Checked the task.\nBLOCKED: the input file data.csv is not in the workspace'], [PASS]);
            const result = await max.executeAgenticThink('Summarise data.csv', {});
            expect(result.state).toBe('blocked');
            expect(result.summary).toBe('the input file data.csv is not in the workspace');
        });
    });
});
