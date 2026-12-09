/**
 * ToolCallDecoder: reads tool calls a model wrote in a native function-calling form instead of
 * MAX's text protocol `TOOL:<tool>:<action>:{json}`, and turns each one into the SAME call object
 * ToolRegistry.parseToolCalls returns: { raw, toolName, actionName, params } (+ form).
 *
 * Why: several local models (Qwen and Hermes-style chat templates in particular) answer in their own
 * tool-call format when no output format is forced, e.g.
 *   <tool_call>\n<function=file:read>\n<parameter=filePath>\na.txt\n</parameter>\n</function>\n</tool_call>
 * MAX did not read these, so the reply counted as narrative prose and the job ended after the format
 * corrections, although the model had asked for a valid action.
 *
 * This module only DECODES. It never executes, approves or checks policy: every call it returns goes
 * back to the caller's normal path (MAX.executeAgenticThink: approval gate -> ToolRegistry.execute,
 * which resolves the name and runs the AutonomyPolicy wrapper). It marks nothing as trusted and adds
 * no flags. Keys starting with "__" (internal / provenance keys such as __source, __approvedExternal)
 * are removed from decoded arguments at any depth: model text can never supply them through this path.
 *
 * Forms accepted (only consulted when the text protocol found no call; see ToolRegistry.decodeToolCalls):
 *   function-parameter   <tool_call><function=NAME><parameter=KEY>VALUE</parameter>...</function></tool_call>
 *                        (also without the <tool_call> wrapper; one leading and one trailing newline of a
 *                        VALUE belong to the template, not to the value)
 *   function-inline-json <function=NAME:{json}  (+ optional further <parameter=...> blocks; a stray
 *                        </parameter> after the JSON is ignored)
 *   tool_call-json       <tool_call>{"name": NAME, "arguments": {...} | "<json string>"}</tool_call>
 *   openai-tool_calls    {"tool_calls": [{"type":"function","function":{"name":NAME,"arguments":...}}]}
 *   bare-json            a reply that is only {"name":..,"arguments":..} / {"tool":..,"action":..,"params":..}
 *   fenced-json          the same JSON shapes inside a ``` fence
 *   The JSON forms outside <tool_call> are NOT read when the reply has a DONE: / BLOCKED: line (that
 *   reply is a final answer; its JSON is the answer), and a JSON object without a call shape
 *   (e.g. {"mean": 1.5}) is never a call.
 *
 * NAME -> tool:action, in this order (one table, nothing fuzzy):
 *   1. "<tool>:<action>" or "<tool>.<action>" with <tool> a registered tool.
 *   2. NATIVE_NAME_TABLE below (exact, case-insensitive), only if the mapped tool is registered.
 *   3. "<tool>" alone (registered) with exactly one parameter named after one of that tool's actions,
 *      whose value is a JSON object (that action, those arguments + the other parameters) or which is
 *      an empty wrapper left open around the other parameters (that action, the other parameters).
 *   The action must then be one the tool lists (actions or actionDocs), compared case-insensitively and
 *   returned in the tool's own spelling. No alias or heuristic is applied here.
 *
 * Refused (the whole reply: nothing in it runs, and the caller tells the model why, with the valid names):
 *   an unknown tool or action, a tool name without an action, a <tool_call> block that is not a call,
 *   arguments that are not a JSON object, and a parameter given twice with different values.
 *
 * Parameter values written as text are converted only where the tool documents the type (actionDocs
 * params): number, boolean, object/array. Everything else stays a string.
 */

export const NATIVE_NAME_TABLE = Object.freeze({
    read_file: ['file', 'read'], file_read: ['file', 'read'],
    write_file: ['file', 'write'], file_write: ['file', 'write'], create_file: ['file', 'write'],
    replace_in_file: ['file', 'replace'], file_replace: ['file', 'replace'],
    patch_file: ['file', 'patch'], file_patch: ['file', 'patch'],
    list_files: ['file', 'list'], list_directory: ['file', 'list'], list_dir: ['file', 'list'], file_list: ['file', 'list'],
    search_files: ['file', 'search'], file_search: ['file', 'search'],
    grep: ['file', 'grep'], file_grep: ['file', 'grep'],
    run_command: ['shell', 'run'], run_shell_command: ['shell', 'run'], execute_command: ['shell', 'run'], shell_run: ['shell', 'run'], bash: ['shell', 'run'],
    record_observation: ['observation', 'record'], observation_record: ['observation', 'record'],
});

// Shown once in the first format-correction prompt of a job (MAX.executeAgenticThink).
export const ACCEPTED_FORMS_LINE = 'Accepted call forms: TOOL:file:read:{"filePath":"a.txt"} (preferred, one per line), or <tool_call>{"name":"file:read","arguments":{"filePath":"a.txt"}}</tool_call>.';

const FINAL_LINE = /^[ \t>*_`]*(DONE|BLOCKED):/m;
const INTERNAL_KEY = /^__/;

/** Copy of a decoded argument object without "__" keys, at any depth (arrays included). */
export function stripInternalKeys(value, depth = 0) {
    if (depth > 16) return Array.isArray(value) ? [] : {};
    if (Array.isArray(value)) return value.map((v) => (v && typeof v === 'object' ? stripInternalKeys(v, depth + 1) : v));
    if (!value || typeof value !== 'object') return {};
    const out = {};
    for (const key of Object.keys(value)) {
        if (INTERNAL_KEY.test(key)) continue;
        const v = value[key];
        out[key] = v && typeof v === 'object' ? stripInternalKeys(v, depth + 1) : v;
    }
    return out;
}

/** Index just past a balanced JSON object/array starting at text[start] ('{' or '['), or -1. */
function balancedEnd(text, start) {
    const open = text[start];
    const close = open === '{' ? '}' : ']';
    let depth = 0; let inStr = false; let esc = false;
    for (let i = start; i < text.length; i++) {
        const c = text[i];
        if (inStr) {
            if (esc) esc = false;
            else if (c === '\\') esc = true;
            else if (c === '"') inStr = false;
            continue;
        }
        if (c === '"') inStr = true;
        else if (c === open) depth++;
        else if (c === close) { depth--; if (depth === 0) return i + 1; }
    }
    return -1;
}

function tryJson(s) {
    try { return { ok: true, value: JSON.parse(s) }; } catch (err) { return { ok: false, error: err.message }; }
}

const isPlainObject = (v) => !!v && typeof v === 'object' && !Array.isArray(v);

/** Arguments as given (object, JSON string, or absent) -> { args } or { error }. */
function argsFrom(given) {
    if (given === undefined || given === null) return { args: {} };
    if (isPlainObject(given)) return { args: given };
    if (typeof given === 'string') {
        const trimmed = given.trim();
        if (trimmed === '') return { args: {} };
        const p = tryJson(trimmed);
        if (p.ok && isPlainObject(p.value)) return { args: p.value };
        return { error: p.ok ? 'arguments must be a JSON object' : `arguments are not valid JSON (${p.error})` };
    }
    return { error: 'arguments must be a JSON object' };
}

/** Call-shaped JSON -> [{ name, given, form }] ; anything else -> null (not a call). */
function jsonShapes(value, form) {
    if (Array.isArray(value)) {
        if (value.length === 0) return null;
        const parts = value.map((v) => jsonShapes(v, form));
        return parts.every(Boolean) ? parts.flat() : null;
    }
    if (!isPlainObject(value)) return null;
    if (Array.isArray(value.tool_calls)) {
        const out = [];
        for (const el of value.tool_calls) {
            const fn = isPlainObject(el?.function) ? el.function : el;
            if (!fn || typeof fn.name !== 'string') return null;
            out.push({ name: fn.name, given: fn.arguments ?? fn.parameters, form: 'openai-tool_calls' });
        }
        return out.length ? out : null;
    }
    if (isPlainObject(value.function) && typeof value.function.name === 'string') {
        return [{ name: value.function.name, given: value.function.arguments ?? value.function.parameters, form }];
    }
    if (typeof value.name === 'string' && ('arguments' in value || 'parameters' in value)) {
        return [{ name: value.name, given: value.arguments ?? value.parameters, form }];
    }
    if (typeof value.tool === 'string' && typeof value.action === 'string') {
        return [{ name: `${value.tool}:${value.action}`, given: value.params ?? value.args ?? value.arguments ?? value.parameters, form }];
    }
    return null;
}

/** One <function=...> block -> { name, inline (args|error), params: [[key, text]], wrappers, form }. */
function functionBlock(block) {
    const at = block.indexOf('<function=');
    const nameStart = at + '<function='.length;
    const idm = /^[A-Za-z0-9_.:\-]*/.exec(block.slice(nameStart));
    let name = idm[0];
    let rest = nameStart + name.length;
    let inline = null;
    let form = 'function-parameter';
    if (block[rest] === '{' && name.endsWith(':')) {
        const end = balancedEnd(block, rest);
        const raw = end > 0 ? block.slice(rest, end) : block.slice(rest).split('\n')[0];
        const p = end > 0 ? tryJson(raw) : { ok: false, error: 'unbalanced JSON object' };
        inline = p.ok && isPlainObject(p.value) ? { args: p.value } : { error: p.ok ? 'arguments must be a JSON object' : p.error };
        rest = end > 0 ? end : rest + raw.length;
        form = 'function-inline-json';
    }
    name = name.replace(/:+$/, '');
    let body = block.slice(rest);
    const close = body.indexOf('</function>');
    if (close >= 0) body = body.slice(0, close);
    // A parameter opened and immediately followed by another <parameter=...> wraps the others and has
    // no value of its own (<function=shell><parameter=run><parameter=command>...). Its name is kept as
    // a wrapper (rule 3 may read it as the action) and the opener is removed.
    const wrappers = [];
    body = body.replace(/<parameter=([^>\n]+)>\s*(?=<parameter=)/g, (_, k) => { wrappers.push(k.trim()); return ''; });
    const params = [];
    const re = /<parameter=([^>\n]+)>([\s\S]*?)<\/parameter>/g;
    let m;
    while ((m = re.exec(body))) {
        let v = m[2];
        if (v.startsWith('\r\n')) v = v.slice(2); else if (v.startsWith('\n')) v = v.slice(1);
        if (v.endsWith('\r\n')) v = v.slice(0, -2); else if (v.endsWith('\n')) v = v.slice(0, -1);
        params.push([m[1].trim(), v]);
    }
    return { name, inline, params, wrappers, form };
}

/** Split the reply into <tool_call> bodies, or bare <function=...> blocks when there is no wrapper. */
function xmlBlocks(text) {
    const blocks = [];
    if (text.includes('<tool_call>')) {
        const parts = text.split('<tool_call>').slice(1);
        for (const part of parts) {
            const end = part.indexOf('</tool_call>');
            blocks.push(end >= 0 ? part.slice(0, end) : part);
        }
        return blocks;
    }
    if (text.includes('<function=')) {
        const parts = text.split('<function=').slice(1);
        for (const part of parts) blocks.push('<function=' + part);
    }
    return blocks;
}

function coerce(ctx, tool, action, key, value) {
    if (typeof value !== 'string') return value;
    const type = String(ctx.paramType(tool, action, key) || '').toLowerCase();
    const s = value.trim();
    if ((type === 'number' || type === 'integer') && /^-?\d+(\.\d+)?$/.test(s)) return Number(s);
    if (type === 'boolean' && /^(true|false)$/i.test(s)) return s.toLowerCase() === 'true';
    if ((type === 'object' || type === 'array') && /^[[{]/.test(s)) {
        const p = tryJson(s);
        if (p.ok) return p.value;
    }
    return value;
}

/** The tool's own spelling of an action it lists, or null. */
function canonicalAction(ctx, tool, action) {
    const want = String(action || '').toLowerCase();
    return ctx.actionsOf(tool).find((a) => a.toLowerCase() === want) || null;
}

/**
 * @param {string} text model reply
 * @param {object} ctx  from ToolRegistry: canonicalTool(name) -> name|null, actionsOf(tool) -> string[],
 *                      paramType(tool, action, key) -> string|undefined, validNames() -> string[]
 * @returns {{calls: Array, refusals: string[], form: string|null, forms: object}}
 */
export function decodeNativeToolCalls(text, ctx) {
    const result = { calls: [], refusals: [], form: null, forms: {} };
    if (!text || typeof text !== 'string') return result;

    // 1. Collect raw entries: { name, given|inline, params, form }.
    const entries = [];
    for (const block of xmlBlocks(text)) {
        const trimmed = block.trim();
        if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
            const end = balancedEnd(trimmed, 0);
            const p = end > 0 ? tryJson(trimmed.slice(0, end)) : { ok: false, error: 'unbalanced JSON' };
            const shapes = p.ok ? jsonShapes(p.value, 'tool_call-json') : null;
            if (!shapes) { result.refusals.push(`A <tool_call> block is not a readable call (${p.ok ? 'no "name" and "arguments"' : p.error}); nothing was run.`); continue; }
            for (const s of shapes) entries.push({ name: s.name, given: s.given, params: [], form: s.form === 'openai-tool_calls' ? s.form : 'tool_call-json' });
        } else if (trimmed.includes('<function=')) {
            const fb = functionBlock(trimmed);
            entries.push({ name: fb.name, inline: fb.inline, params: fb.params, wrappers: fb.wrappers, form: fb.form });
        } else {
            result.refusals.push('A <tool_call> block has no <function=...> and no JSON call; nothing was run.');
        }
    }
    if (entries.length === 0 && result.refusals.length === 0 && !FINAL_LINE.test(text)) {
        const candidates = [];
        const fence = /```[A-Za-z0-9_-]*[ \t]*\r?\n?([\s\S]*?)```/g;
        let m;
        while ((m = fence.exec(text))) candidates.push({ s: m[1].trim(), form: 'fenced-json' });
        const whole = text.trim();
        if (whole.startsWith('{') || whole.startsWith('[')) candidates.push({ s: whole, form: 'bare-json' });
        for (const c of candidates) {
            if (!(c.s.startsWith('{') || c.s.startsWith('['))) continue;
            const p = tryJson(c.s);
            const shapes = p.ok ? jsonShapes(p.value, c.form) : null;
            if (!shapes) continue; // not a call (e.g. an answer object)
            for (const s of shapes) entries.push({ name: s.name, given: s.given, params: [], form: s.form });
            break; // the first call-shaped candidate only
        }
    }

    // 2. Map each entry onto the registered tool:action set and build params.
    const valid = () => ctx.validNames().join(', ');
    const decoded = [];
    for (const e of entries) {
        const label = String(e.name || '').slice(0, 80);
        const named = mapName(e.name, ctx);
        if (!named) {
            result.refusals.push(`Unknown tool name "${label}" in a ${e.form} call; nothing in that reply was run. Valid names: ${valid()}.`);
            continue;
        }
        const tool = named.tool;
        let action = named.action;
        let args = {};
        let parseError = null;
        if (e.inline) {
            if (e.inline.error) parseError = e.inline.error; else args = { ...e.inline.args };
        } else if (e.given !== undefined || e.form !== 'function-parameter') {
            const a = argsFrom(e.given);
            if (a.error) parseError = a.error; else args = { ...a.args };
        }
        let params = e.params;
        if (!action) {
            // Rule 3: tool-only name; ONE parameter named after an action: either its value is the JSON
            // arguments, or it is an empty wrapper around the other parameters. Anything else is refused.
            const actions = ctx.actionsOf(tool).map((x) => x.toLowerCase());
            const hits = params.filter(([k, v]) => actions.includes(k.toLowerCase()) && isPlainObject(tryJson(v.trim()).value));
            const wraps = (e.wrappers || []).filter((k) => actions.includes(k.toLowerCase()));
            if (hits.length + wraps.length !== 1) {
                result.refusals.push(`"${label}" names a tool but no action; nothing in that reply was run. Valid names: ${valid()}.`);
                continue;
            }
            action = hits.length ? hits[0][0] : wraps[0];
            if (hits.length) {
                args = { ...JSON.parse(hits[0][1].trim()) };
                params = params.filter((p) => p !== hits[0]);
            }
        }
        const act = canonicalAction(ctx, tool, action);
        if (!act) {
            result.refusals.push(`Unknown action "${String(action).slice(0, 80)}" for tool "${tool}" in a ${e.form} call; nothing in that reply was run. Valid names: ${valid()}.`);
            continue;
        }
        if (parseError) {
            result.refusals.push(`The ${e.form} call to ${tool}:${act} has malformed arguments (${parseError}); nothing in that reply was run.`);
            continue;
        }
        let conflict = null;
        for (const [k, v] of params) {
            const val = coerce(ctx, tool, act, k, v);
            if (Object.hasOwn(args, k) && JSON.stringify(args[k]) !== JSON.stringify(val)) { conflict = k; break; }
            args[k] = val;
        }
        if (conflict) {
            result.refusals.push(`The ${e.form} call to ${tool}:${act} gives parameter "${conflict.slice(0, 80)}" twice with different values; nothing in that reply was run.`);
            continue;
        }
        // Model text: internal keys never survive decoding.
        const clean = stripInternalKeys(args);
        decoded.push({
            raw: `TOOL:${tool}:${act}:${JSON.stringify(clean)}`,
            toolName: tool,
            actionName: act,
            params: clean,
            form: e.form,
        });
    }

    // Any refused call refuses the whole reply: nothing runs, the model is told why (no partial guess).
    if (result.refusals.length) return result;
    result.calls = decoded;
    for (const c of decoded) result.forms[c.form] = (result.forms[c.form] || 0) + 1;
    result.form = decoded[0]?.form || null;
    return result;
}

function mapName(rawName, ctx) {
    const name = String(rawName || '').trim();
    if (!name) return null;
    const sep = name.search(/[:.]/);
    if (sep > 0) {
        const tool = ctx.canonicalTool(name.slice(0, sep));
        const action = name.slice(sep + 1);
        if (tool && action && !/[:.]/.test(action)) return { tool, action };
    }
    const row = Object.hasOwn(NATIVE_NAME_TABLE, name.toLowerCase()) ? NATIVE_NAME_TABLE[name.toLowerCase()] : null;
    if (row) {
        const tool = ctx.canonicalTool(row[0]);
        return tool ? { tool, action: row[1] } : null;
    }
    const tool = ctx.canonicalTool(name);
    if (tool) return { tool, action: null };
    return null;
}
