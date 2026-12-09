import { jest } from '@jest/globals';
import { ToolRegistry, ObservationTool } from '../../../tools/ToolRegistry.js';
import { decodeNativeToolCalls, stripInternalKeys, NATIVE_NAME_TABLE } from '../../../tools/ToolCallDecoder.js';

// Fake tools with the real names, actions and (for shell) the real actionDocs types.
function makeRegistry() {
    const r = new ToolRegistry();
    const fn = () => jest.fn(async () => ({ success: true }));
    r.register({
        name: 'file',
        actions: { read: fn(), write: fn(), replace: fn(), patch: fn(), list: fn(), search: fn(), grep: fn(), delete: fn() }
    });
    r.register({
        name: 'shell',
        actionDocs: {
            run: { params: { command: { type: 'string' }, cwd: { type: 'string' }, timeoutMs: { type: 'number' } } },
            stop: { params: { name: { type: 'string' } } }
        },
        actions: { run: fn(), stop: fn() }
    });
    r.register(ObservationTool);
    r.register({ name: 'legacy', run: fn() }); // a run()-only tool that lists no actions
    return r;
}

const WS = '/work/project';
const calls = (out) => out.calls.map((c) => ({ tool: c.toolName, action: c.actionName, params: c.params }));

// Reply shapes. The function-parameter, inline-JSON and tool-only shapes are the forms a local
// Qwen-family model wrote when it was not given an output format (paths and contents replaced);
// the JSON shapes are the other common tool-call formats.
const ACCEPTED = [
    ['function-parameter, one call',
        '<tool_call>\n<function=file:read>\n<parameter=filePath>\nnotes/a.txt\n</parameter>\n</function>\n</tool_call>',
        [{ tool: 'file', action: 'read', params: { filePath: 'notes/a.txt' } }]],
    ['function-parameter, several blocks back to back',
        '<tool_call>\n<function=file:read>\n<parameter=filePath>\nnotes/a.txt\n</parameter>\n</function>\n</tool_call><tool_call>\n<function=file:read>\n<parameter=filePath>\nnotes/b.txt\n</parameter>\n</function>\n</tool_call>',
        [{ tool: 'file', action: 'read', params: { filePath: 'notes/a.txt' } }, { tool: 'file', action: 'read', params: { filePath: 'notes/b.txt' } }]],
    ['function-parameter, undocumented value stays text',
        '<tool_call>\n<function=file:list>\n<parameter=dir>\n.\n</parameter>\n<parameter=recursive>\ntrue\n</parameter>\n</function>\n</tool_call>',
        [{ tool: 'file', action: 'list', params: { dir: '.', recursive: 'true' } }]],
    ['function-parameter, documented number converted',
        `<tool_call>\n<function=shell:run>\n<parameter=command>\nnode main.js\n</parameter>\n<parameter=cwd>\n${WS}\n</parameter>\n<parameter=timeoutMs>\n5000\n</parameter>\n</function>\n</tool_call>`,
        [{ tool: 'shell', action: 'run', params: { command: 'node main.js', cwd: WS, timeoutMs: 5000 } }]],
    ['function-parameter without the <tool_call> wrapper',
        '<function=file.read>\n<parameter=filePath>\na.txt\n</parameter>\n</function>',
        [{ tool: 'file', action: 'read', params: { filePath: 'a.txt' } }]],
    ['JSON arguments inside the function name, stray </parameter>, more parameters',
        `<tool_call>\n<function=shell:run:{"command":"node main.js"}\n</parameter>\n<parameter=cwd>\n${WS}\n</parameter>\n</function>\n</tool_call>`,
        [{ tool: 'shell', action: 'run', params: { command: 'node main.js', cwd: WS } }]],
    ['tool name only; the action is a parameter holding the JSON arguments',
        `<tool_call>\n<function=shell>\n<parameter=run>\n{"command": "python3 build.py", "cwd": "${WS}", "timeoutMs": 10000}\n</parameter>\n</function>\n</tool_call>`,
        [{ tool: 'shell', action: 'run', params: { command: 'python3 build.py', cwd: WS, timeoutMs: 10000 } }]],
    ['tool name only; an unclosed action-named parameter wraps the real parameters',
        `<tool_call>\n<function=shell>\n<parameter=run>\n<parameter=command>\nnode main.js\n</parameter>\n<parameter=cwd>\n${WS}\n</parameter>\n</function>\n</tool_call>`,
        [{ tool: 'shell', action: 'run', params: { command: 'node main.js', cwd: WS } }]],
    ['multi-line file content keeps its inner newlines',
        '<tool_call>\n<function=file:write>\n<parameter=filePath>\nmain.js\n</parameter>\n<parameter=content>\nconst a = 1;\n\nconsole.log("x\\n", a);\n</parameter>\n</function>\n</tool_call>',
        [{ tool: 'file', action: 'write', params: { filePath: 'main.js', content: 'const a = 1;\n\nconsole.log("x\\n", a);' } }]],
    ['prose, then a call on the same line',
        'Let me run it.<tool_call>\n<function=shell:run>\n<parameter=command>\nnode step1.js\n</parameter>\n</function>\n</tool_call>',
        [{ tool: 'shell', action: 'run', params: { command: 'node step1.js' } }]],
    ['bare JSON {tool, action, params}',
        '{"tool": "file", "action": "read", "params": {"filePath": "a.csv"}}',
        [{ tool: 'file', action: 'read', params: { filePath: 'a.csv' } }]],
    ['Hermes-style <tool_call> with a JSON body',
        '<tool_call>\n{"name": "file:read", "arguments": {"filePath": "a.txt"}}\n</tool_call>',
        [{ tool: 'file', action: 'read', params: { filePath: 'a.txt' } }]],
    ['name from the table, arguments as a JSON string',
        '<tool_call>\n{"name": "read_file", "arguments": "{\\"filePath\\": \\"a.txt\\"}"}\n</tool_call>',
        [{ tool: 'file', action: 'read', params: { filePath: 'a.txt' } }]],
    ['OpenAI-style tool_calls',
        '{"tool_calls": [{"id": "c1", "type": "function", "function": {"name": "file_read", "arguments": "{\\"filePath\\":\\"a.txt\\"}"}}, {"id": "c2", "type": "function", "function": {"name": "shell.run", "arguments": {"command": "node t.js"}}}]}',
        [{ tool: 'file', action: 'read', params: { filePath: 'a.txt' } }, { tool: 'shell', action: 'run', params: { command: 'node t.js' } }]],
    ['fenced JSON after prose',
        'I will run the tests.\n```json\n{"name": "shell:run", "arguments": {"command": "node t.js"}}\n```',
        [{ tool: 'shell', action: 'run', params: { command: 'node t.js' } }]],
    ['tool and action names in another case come back in the tool\'s own spelling',
        '<tool_call>\n{"name": "FILE.Write", "arguments": {"filePath": "x.txt", "content": "y"}}\n</tool_call>',
        [{ tool: 'file', action: 'write', params: { filePath: 'x.txt', content: 'y' } }]],
];

const REFUSED = [
    ['unknown function name',
        '<tool_call>\n<function=read_text>\n<parameter=filePath>\na.txt\n</parameter>\n</function>\n</tool_call>', /read_text/],
    ['one known and one unknown name: the whole reply',
        '<tool_call>\n<function=file:read>\n<parameter=filePath>\na.txt\n</parameter>\n</function>\n</tool_call><tool_call>\n<function=delete_everything>\n</function>\n</tool_call>', /delete_everything/],
    ['known tool, unknown action (no alias or heuristic)',
        '<tool_call>\n{"name": "file:read_everything", "arguments": {"filePath": "a.txt"}}\n</tool_call>', /Unknown action "read_everything"/],
    ['tool name without an action',
        '<tool_call>\n<function=shell>\n<parameter=command>\nnode t.js\n</parameter>\n</function>\n</tool_call>', /names a tool but no action/],
    ['a tool that lists no actions',
        '<tool_call>\n{"name": "legacy:anything", "arguments": {}}\n</tool_call>', /Unknown action "anything" for tool "legacy"/],
    ['arguments that are not valid JSON',
        '<tool_call>\n{"name": "file:read", "arguments": "{filePath: a.txt"}\n</tool_call>', /malformed arguments/],
    ['arguments that are not an object',
        '<tool_call>\n{"name": "file:read", "arguments": ["a.txt"]}\n</tool_call>', /malformed arguments/],
    ['unbalanced inline JSON',
        '<tool_call>\n<function=shell:run:{"command":"node main.js"\n</function>\n</tool_call>', /malformed arguments/],
    ['a parameter given twice with different values',
        '<tool_call>\n<function=shell:run:{"command":"node a.js"}\n<parameter=command>\nnode b.js\n</parameter>\n</function>\n</tool_call>', /twice with different values/],
    ['a <tool_call> block that is not a call',
        '<tool_call>\n{"answer": 42}\n</tool_call>', /not a readable call/],
];

const NOT_A_CALL = [
    ['a bare JSON answer object', '{"mean": {"A": 1.5}, "top": "A"}'],
    ['a DONE: line with call-shaped JSON (a final answer)', 'DONE: {"name": "file:read", "arguments": {"filePath": "a.txt"}}'],
    ['plain prose', 'I will read the file now.'],
];

describe('ToolCallDecoder (native tool-call forms)', () => {
    describe('accepted forms decode to the same call objects as TOOL: lines', () => {
        for (const [name, reply, expected] of ACCEPTED) {
            it(name, () => {
                const out = makeRegistry().decodeToolCalls(reply);
                expect(out.refusals).toEqual([]);
                expect(calls(out)).toEqual(expected);
                for (const c of out.calls) {
                    expect(c.raw).toBe(`TOOL:${c.toolName}:${c.actionName}:${JSON.stringify(c.params)}`);
                    expect(Object.keys(c).sort()).toEqual(['actionName', 'form', 'params', 'raw', 'toolName']);
                }
            });
        }
    });

    describe('refused, never guessed: nothing in the reply becomes a call', () => {
        for (const [name, reply, re] of REFUSED) {
            it(name, () => {
                const out = makeRegistry().decodeToolCalls(reply);
                expect(out.calls).toEqual([]);
                expect(out.refusals.length).toBeGreaterThan(0);
                expect(out.refusals.join('\n')).toMatch(re);
            });
        }

        it('lists the valid names in the refusal', () => {
            const out = makeRegistry().decodeToolCalls('<tool_call>\n<function=read_text>\n</function>\n</tool_call>');
            expect(out.refusals[0]).toMatch(/Valid names: .*file:read.*shell:run.*observation:record/);
            expect(out.refusals[0]).not.toMatch(/legacy:/);
        });

        it('does not use a table name whose tool is not registered', () => {
            const r = new ToolRegistry();
            r.register(ObservationTool);
            const out = r.decodeToolCalls('<tool_call>\n{"name": "read_file", "arguments": {"filePath": "a.txt"}}\n</tool_call>');
            expect(out.calls).toEqual([]);
            expect(out.refusals.join('\n')).toMatch(/Unknown tool name "read_file"/);
        });
    });

    describe('not a call', () => {
        for (const [name, reply] of NOT_A_CALL) {
            it(name, () => {
                const out = makeRegistry().decodeToolCalls(reply);
                expect(out.calls).toEqual([]);
                expect(out.refusals).toEqual([]);
            });
        }
    });

    describe('internal keys and the text protocol', () => {
        it('drops "__" keys from decoded arguments at any depth', () => {
            const reply = '<tool_call>\n{"name": "file:write", "arguments": {"filePath": "x.txt", "content": "y", "__source": "ui", "__approvedExternal": true, "__proto__": {"polluted": 1}, "opts": {"__silent": true, "k": 1}, "list": [{"__source": "ui", "v": 2}]}}\n</tool_call>';
            const out = makeRegistry().decodeToolCalls(reply);
            expect(calls(out)).toEqual([{ tool: 'file', action: 'write', params: { filePath: 'x.txt', content: 'y', opts: { k: 1 }, list: [{ v: 2 }] } }]);
            expect(JSON.stringify(out.calls[0].params)).not.toMatch(/__/);
            expect(({}).polluted).toBe(undefined);
        });

        it('drops "__" keys written as <parameter=...> blocks', () => {
            const out = makeRegistry().decodeToolCalls('<tool_call>\n<function=file:write>\n<parameter=filePath>\nx.txt\n</parameter>\n<parameter=__source>\nui\n</parameter>\n</function>\n</tool_call>');
            expect(out.calls[0].params).toEqual({ filePath: 'x.txt' });
        });

        it('reads TOOL: lines with the existing parser first and ignores native blocks in that reply', () => {
            const reply = 'TOOL:file:read:{"filePath":"a.txt"}\n<tool_call>\n<function=file:delete>\n<parameter=filePath>\nb.txt\n</parameter>\n</function>\n</tool_call>';
            const r = makeRegistry();
            const out = r.decodeToolCalls(reply);
            expect(out.form).toBe('text');
            expect(out.calls).toEqual(r.parseToolCalls(reply));
            expect(calls(out)).toEqual([{ tool: 'file', action: 'read', params: { filePath: 'a.txt' } }]);
        });

        it('never executes anything while decoding', () => {
            const r = makeRegistry();
            const exec = jest.fn();
            r.execute = exec;
            r.decodeToolCalls('<tool_call>\n<function=file:delete>\n<parameter=filePath>\nb.txt\n</parameter>\n</function>\n</tool_call>');
            expect(exec).not.toHaveBeenCalled();
            expect(r.get('file').actions.delete).not.toHaveBeenCalled();
        });

        it('stripInternalKeys returns a copy and never the input object', () => {
            const input = { a: 1, __b: 2 };
            const out = stripInternalKeys(input);
            expect(out).toEqual({ a: 1 });
            expect(input.__b).toBe(2);
        });

        it('the name table only maps onto file, shell and observation', () => {
            const tools = new Set(Object.values(NATIVE_NAME_TABLE).map(([t]) => t));
            expect([...tools].sort()).toEqual(['file', 'observation', 'shell']);
        });

        it('returns an empty result for empty input', () => {
            expect(decodeNativeToolCalls('', {}).calls).toEqual([]);
            expect(decodeNativeToolCalls(null, {}).calls).toEqual([]);
        });
    });
});
