
/**
 * ToolRegistry — The central repository for all MAX tools.
 * Handles registration, discovery, and execution of both internal and SOMA tools.
 */
import { decodeNativeToolCalls } from './ToolCallDecoder.js';

const ACTION_ALIASES = new Map([
    ['shell.runstateful', 'run'],
    ['shell.run_stateful', 'run'],
    ['diagnostics.check', 'status'],
    ['diagnostics.inspect', 'status'],
    ['diagnostics.health', 'status'],
    ['diagnostics.audit', 'run'],
    ['system.health', 'diagnostics'],
    ['system.check', 'diagnostics'],
    ['system.audit', 'diagnostics'],
    ['web.browser', 'fetch'],
    ['web.launch', 'fetch'],
    ['web.open', 'fetch'],
    ['web.navigate', 'fetch'],
    ['web.visit', 'fetch'],
]);

const TOOL_ALIASES = {
    'health': 'diagnostics',
    'system_diagnostics': 'diagnostics',
    'system_status': 'system',
    'sys': 'system',
    'computer_control': 'web',
    'browser': 'web',
    'terminal': 'shell',
    'bash': 'shell',
    'sh': 'shell',
    'grep': 'file'
};

/**
 * Keys starting with "__" (__source, __approvedExternal, __applyProposal, ...)
 * carry provenance and approvals that only MAX's own code may set when it calls
 * tools.execute() directly. A tool call parsed from model text must never carry
 * them, otherwise the model can write "__source":"ui" and pass AutonomyPolicy as
 * if a human had clicked in the UI.
 */
export function stripInternalParams(params) {
    if (!params || typeof params !== 'object' || Array.isArray(params)) return params;
    const clean = {};
    for (const [key, value] of Object.entries(params)) {
        if (!key.startsWith('__')) clean[key] = value;
    }
    return clean;
}

export class ToolRegistry {
    constructor() {
        this._tools = new Map();
    }

    /**
     * Register a new tool or toolset.
     * @param {Object} tool - { name, description, actions: { actionName: fn } }
     */
    register(tool) {
        if (!tool.name) throw new Error('Tool must have a name');
        this._tools.set(tool.name, tool);
    }

    get(name)  { return this._tools.get(name); }
    has(name)  { return this._tools.has(name); }

    /**
     * List all registered tools and their actions.
     */
    list() {
        return [...this._tools.values()].map(t => ({
            name:        t.name,
            description: t.description,
            actions:     t.actions ? Object.keys(t.actions) : []
        }));
    }

    /**
     * Resolve model-generated names before policy evaluation or execution.
     * Object-based tools get strict action validation; class-based tools
     * retain their own dynamic action dispatch through run().
     */
    resolveCall(toolName, action) {
        let requestedTool = String(toolName || '').trim();
        let requestedAction = String(action || '').trim();
        // Normalize compound model syntax: "file[read]", "file(read)", "file.read", "file:read", "file/read"
        const bracketMatch = requestedTool.match(/^([a-zA-Z0-9_-]+)\s*[\[(]\s*['"]?([a-zA-Z0-9_.-]+)['"]?\s*[\])]$/);
        if (bracketMatch) {
            requestedTool = bracketMatch[1];
            if (!requestedAction) requestedAction = bracketMatch[2];
        } else if (/[.:/]/.test(requestedTool) && !this._tools.has(requestedTool)) {
            const parts = requestedTool.split(/[.:/]/);
            if (parts.length === 2 && parts[0] && parts[1]) {
                requestedTool = parts[0];
                if (!requestedAction) requestedAction = parts[1];
            }
        }
        let canonicalTool = [...this._tools.keys()].find(
            name => name.toLowerCase() === requestedTool.toLowerCase()
        );
        if (!canonicalTool) {
            const mapped = TOOL_ALIASES[requestedTool.toLowerCase()];
            if (mapped) {
                canonicalTool = [...this._tools.keys()].find(
                    name => name.toLowerCase() === mapped
                );
            }
        }
        if (!canonicalTool) {
            return {
                success: false,
                error: `Unknown tool: ${requestedTool}. Available: ${[...this._tools.keys()].join(', ')}`
            };
        }

        const tool = this._tools.get(canonicalTool);
        let alias = ACTION_ALIASES.get(`${canonicalTool.toLowerCase()}.${requestedAction.toLowerCase()}`);

        // Intelligent semantic heuristic fallback for local LLM variations
        if (!alias && tool.actions) {
            const reqLower = requestedAction.toLowerCase();
            if (canonicalTool.toLowerCase() === 'file') {
                if (reqLower.startsWith('read') || reqLower.includes('.txt') || reqLower.includes('.js') || reqLower.includes('.md')) alias = 'read';
                else if (reqLower.startsWith('write') || reqLower.startsWith('create') || reqLower.startsWith('save')) alias = 'write';
                else if (reqLower.startsWith('list') || reqLower.startsWith('dir') || reqLower === 'ls') alias = 'list';
                else if (reqLower.startsWith('search') || reqLower.startsWith('find')) alias = 'search';
                else if (reqLower.startsWith('delete') || reqLower.startsWith('remove') || reqLower === 'rm') alias = 'delete';
                else if (reqLower.startsWith('replace') || reqLower.startsWith('edit') || reqLower.startsWith('update')) alias = 'replace';
            } else if (canonicalTool.toLowerCase() === 'shell') {
                if (['exec', 'execute', 'cmd', 'command', 'sh', 'bash', 'run_command', 'runcommand'].includes(reqLower)) alias = 'run';
            } else if (canonicalTool.toLowerCase() === 'web') {
                if (['search_web', 'google', 'query', 'find'].includes(reqLower)) alias = 'search';
                else if (['get', 'url', 'download', 'read'].includes(reqLower)) alias = 'fetch';
                else if (['links', 'extract_links', 'get_links'].includes(reqLower)) alias = 'extractLinks';
                else if (['tables', 'extract_tables', 'get_tables'].includes(reqLower)) alias = 'extractTables';
                else if (['spider', 'site_crawl', 'crawl_site'].includes(reqLower)) alias = 'crawl';
            } else if (canonicalTool.toLowerCase() === 'diagnostics') {
                if (['check', 'inspect', 'health', 'info', 'quick', 'state'].includes(reqLower)) alias = 'status';
                else if (['scan', 'audit', 'test', 'all'].includes(reqLower)) alias = 'run';
                else if (['mem', 'ram'].includes(reqLower)) alias = 'memory';
            } else if (canonicalTool.toLowerCase() === 'system') {
                if (['diagnostics', 'health', 'audit', 'scan'].includes(reqLower)) alias = 'diagnostics';
                else if (['status', 'info', 'quick', 'state'].includes(reqLower)) alias = 'status';
            }
        }
        const candidate = alias || requestedAction;

        if (tool.actions) {
            const canonicalAction = Object.keys(tool.actions).find(
                name => name.toLowerCase() === candidate.toLowerCase()
            );
            if (!canonicalAction || typeof tool.actions[canonicalAction] !== 'function') {
                return {
                    success: false,
                    error: `Unknown action ${requestedAction} for tool ${canonicalTool}. Valid actions: ${Object.keys(tool.actions).join(', ')}`
                };
            }
            return { success: true, toolName: canonicalTool, action: canonicalAction, aliased: !!alias };
        }

        if (typeof tool.run === 'function') {
            return { success: true, toolName: canonicalTool, action: candidate, aliased: !!alias };
        }

        return { success: false, error: `Tool ${canonicalTool} has no executable actions` };
    }

    /**
     * Execute a specific tool action.
     */
    async execute(toolName, action, params = {}) {
        try {
            if (params && params.__parseError) {
                return { success: false, error: `Malformed tool parameters: ${params.__parseError}. Raw: ${params.rawParams || ''}` };
            }
            const resolved = this.resolveCall(toolName, action);
            if (!resolved.success) return { success: false, error: resolved.error };
            const tool = this._tools.get(resolved.toolName);
            const resolvedAction = resolved.action;
            let result;
            // Handle Object-based tools (actions map)
            if (tool.actions) {
                result = await tool.actions[resolvedAction](params);
            } else if (typeof tool.run === 'function') {
                // Handle Class-based tools (run method)
                result = await tool.run({ action: resolvedAction, ...params });
            } else {
                return { success: false, error: `Action ${resolvedAction} not supported by tool ${resolved.toolName}` };
            }
            if (result && typeof result === 'object' && typeof result.success === 'boolean') {
                return result;
            }
            return { success: true, result };
        } catch (err) {
            return { success: false, error: err.message };
        }
    }

    /**
     * Parse all tool calls found within the provided text.
     * Supports nested braces, string literals, and simple string fallbacks.
     */
    parseToolCalls(text) {
        const results = [];
        if (!text) return results;
        let index = 0;
        
        while (true) {
            const nextTool = text.indexOf('TOOL:', index);
            if (nextTool === -1) break;
            
            // Extract the tool and action name (supports TOOL:tool:action, TOOL: tool:action, TOOL:tool:{...}, and TOOL:tool{...})
            const sliced = text.slice(nextTool);
            const match = sliced.match(/^TOOL:\s*([a-zA-Z0-9_-]+)(?::([a-zA-Z0-9_-]+))?/);
            if (!match) {
                index = nextTool + 5;
                continue;
            }
            
            const [fullPrefix, rawTool, rawAction] = match;
            let toolName = rawTool;
            let actionName = rawAction || null;
            let rawCall = fullPrefix;
            let params = {};
            let paramString = '';
            
            let checkIdx = nextTool + fullPrefix.length;
            while (checkIdx < text.length && (text[checkIdx] === ':' || /\s/.test(text[checkIdx]))) {
                checkIdx++;
            }
            
            if (checkIdx < text.length && text[checkIdx] === '{') {
                const paramStart = checkIdx;
                // Balanced JSON parser
                let braceCount = 0;
                let inString = null;
                let escapeNext = false;
                let jsonEnd = -1;
                
                for (let i = checkIdx; i < text.length; i++) {
                    const c = text[i];
                    if (escapeNext) {
                        escapeNext = false;
                        continue;
                    }
                    if (c === '\\') {
                        escapeNext = true;
                        continue;
                    }
                    if (inString) {
                        if (c === inString) {
                            inString = null;
                        }
                        continue;
                    }
                    if (c === '"' || c === "'" || c === '`') {
                        inString = c;
                        continue;
                    }
                    if (c === '{') {
                        braceCount++;
                    } else if (c === '}') {
                        braceCount--;
                        if (braceCount === 0) {
                            jsonEnd = i;
                            break;
                        }
                    }
                }
                
                if (jsonEnd !== -1) {
                    paramString = text.slice(paramStart, jsonEnd + 1);
                    rawCall = text.slice(nextTool, jsonEnd + 1);
                    try {
                        params = stripInternalParams(JSON.parse(paramString.trim()));
                    } catch (err) {
                        params = { __parseError: err.message, rawParams: paramString };
                    }
                    index = jsonEnd + 1;
                } else {
                    // Unbalanced JSON fallback
                    const nextNewline = text.indexOf('\n', paramStart);
                    const endIdx = nextNewline !== -1 ? nextNewline : text.length;
                    paramString = text.slice(paramStart, endIdx);
                    rawCall = text.slice(nextTool, endIdx);
                    params = { __parseError: 'Unbalanced JSON object in tool call', rawParams: paramString.trim() };
                    index = endIdx;
                }

                if (!params.__parseError && typeof params === 'object') {
                    if (params.args && typeof params.args === 'object') {
                        params = { ...params.args, ...params };
                    }
                    if (params.params && typeof params.params === 'object') {
                        params = { ...params.params, ...params };
                    }
                    if (!actionName) {
                        actionName = params.action || params.actionType || params.action_name || params.type || null;
                    }
                    if (!actionName) {
                        if (params.query) actionName = 'search';
                        else if (params.url) actionName = 'fetch';
                        else if (params.command) actionName = 'run';
                        else if (params.path || params.filePath) actionName = 'read';
                        else actionName = 'default';
                    }
                }
            } else if (text[nextTool + fullPrefix.length] === ':') {
                const paramStart = nextTool + fullPrefix.length + 1;
                const nextNewline = text.indexOf('\n', paramStart);
                const endIdx = nextNewline !== -1 ? nextNewline : text.length;
                paramString = text.slice(paramStart, endIdx);
                rawCall = text.slice(nextTool, endIdx);
                const isRawAllowed = ['shell:run', 'shell:exec', 'shell:runstateful', 'shell:run_stateful'].includes(`${toolName.toLowerCase()}:${(actionName || '').toLowerCase()}`);
                if (isRawAllowed) {
                    params = { value: paramString.trim(), command: paramString.trim() };
                } else {
                    params = { __parseError: 'Tool parameters must be a valid JSON object starting with {', rawParams: paramString.trim() };
                }
                index = endIdx;
            } else {
                index = nextTool + fullPrefix.length;
            }
            
            results.push({
                raw: rawCall,
                toolName,
                actionName,
                params
            });
        }

        // Fallback: rescue fenced JSON tool calls emitted by local models (e.g. ```json {"tool":"file:list","dir":"."} ```)
        if (results.length === 0) {
            const fenceRe = /```(?:json)?\s*\n?([\s\S]*?)```/gi;
            let fm;
            while ((fm = fenceRe.exec(text)) !== null) {
                const candidate = fm[1].trim();
                if (!candidate.startsWith('{') || !candidate.endsWith('}')) continue;
                let parsedObj;
                try {
                    parsedObj = JSON.parse(candidate);
                } catch {
                    continue;
                }
                if (!parsedObj || typeof parsedObj !== 'object' || typeof parsedObj.tool !== 'string') continue;

                let toolName = parsedObj.tool.trim();
                let actionName = parsedObj.action || parsedObj.action_name || parsedObj.actionName || null;
                if (toolName.includes(':')) {
                    const [t, a] = toolName.split(':', 2);
                    toolName = t.trim();
                    if (!actionName && a) actionName = a.trim();
                } else if (toolName.includes('.')) {
                    const [t, a] = toolName.split('.', 2);
                    toolName = t.trim();
                    if (!actionName && a) actionName = a.trim();
                }
                if (!/^[a-zA-Z0-9_-]+$/.test(toolName)) continue;
                // Only accept recognized tools when registry is populated to avoid false positives on prose JSON
                if (this._tools.size > 0 && !this._tools.has(toolName)) continue;

                const nested = (parsedObj.params && typeof parsedObj.params === 'object')
                    ? parsedObj.params
                    : (parsedObj.args && typeof parsedObj.args === 'object' ? parsedObj.args : {});
                const params = stripInternalParams({ ...parsedObj, ...nested });
                delete params.tool;
                delete params.action;
                delete params.action_name;
                delete params.actionName;
                delete params.params;
                delete params.args;

                if (!actionName) {
                    if (params.query) actionName = 'search';
                    else if (params.url) actionName = 'fetch';
                    else if (params.command) actionName = 'run';
                    else if (params.path || params.filePath) actionName = 'read';
                    else actionName = 'default';
                }

                results.push({
                    raw: `TOOL:${toolName}:${actionName}:${JSON.stringify(params)}`,
                    toolName,
                    actionName,
                    params
                });
            }
        }

        return results;
    }

    /**
     * Unified entry point for reading calls from a model reply: MAX's text protocol first,
     * falling back to native forms (<tool_call>, <function=..>, OpenAI tool_calls, fenced/bare JSON).
     */
    decodeToolCalls(text) {
        const calls = this.parseToolCalls(text);
        if (calls.length > 0) return { calls, refusals: [], form: 'text', forms: {} };
        return decodeNativeToolCalls(text, this._decoderContext());
    }

    _decoderContext() {
        const canonicalTool = (name) => [...this._tools.keys()].find((n) => n.toLowerCase() === String(name || '').toLowerCase()) || null;
        const actionsOf = (name) => {
            const tool = this._tools.get(canonicalTool(name));
            if (!tool) return [];
            if (tool.actions) return Object.keys(tool.actions).filter((a) => typeof tool.actions[a] === 'function');
            return tool.actionDocs ? Object.keys(tool.actionDocs) : [];
        };
        const paramType = (toolName, action, key) => {
            const tool = this._tools.get(canonicalTool(toolName));
            return tool?.actionDocs?.[action]?.params?.[key]?.type;
        };
        const validNames = () => {
            const out = [];
            for (const tool of this._tools.values()) {
                for (const a of actionsOf(tool.name)) out.push(`${tool.name}:${a}`);
            }
            return out;
        };
        return { canonicalTool, actionsOf, paramType, validNames };
    }

    /**
     * Parse and execute a tool call from raw LLM output.
     * Expected format: TOOL:toolName:actionName:{"param":"value"}
     */
    async executeLLMToolCall(rawCall, options = {}) {
        const trimmed = rawCall.trim();
        if (!trimmed.startsWith('TOOL:')) return null;

        const parsed = this.parseToolCalls(trimmed);
        if (parsed.length === 0) {
            return { success: false, error: 'Malformed tool call. Use TOOL:tool:action:params' };
        }
        const first = parsed[0];
        if (!first.actionName) {
            return { success: false, error: 'Malformed tool call (missing action). Use TOOL:tool:action:params' };
        }
        return await this.execute(first.toolName, first.actionName, { ...first.params, ...options });
    }

    /**
     * Build a string manifest of all tools for the system prompt.
     */
    buildManifest() {
        let manifest = '\n\n## Available Tools\n';
        manifest += 'To invoke a tool action, output a single line matching the format:\n';
        manifest += 'TOOL:toolName:actionName:{"paramName": "value"}\n';
        manifest += 'The parameter block MUST be compact JSON on a single line with no literal newlines.\n\n';

        for (const tool of this._tools.values()) {
            manifest += `### ${tool.name}\n`;
            manifest += `${tool.description || ''}\n`;

            if (tool.actionDocs) {
                manifest += 'Actions:\n';
                for (const [actionName, doc] of Object.entries(tool.actionDocs)) {
                    manifest += `  - **${actionName}**: ${doc.description || ''}\n`;
                    if (doc.params && Object.keys(doc.params).length > 0) {
                        manifest += '    Parameters:\n';
                        for (const [pName, pInfo] of Object.entries(doc.params)) {
                            const req = pInfo.required ? 'required' : 'optional';
                            const def = pInfo.default !== undefined ? `, default: ${JSON.stringify(pInfo.default)}` : '';
                            manifest += `      * \`${pName}\` (${pInfo.type}, ${req}${def}): ${pInfo.description || ''}\n`;
                        }
                    }
                }
            } else {
                const actions  = tool.actions ? Object.keys(tool.actions).join(', ') : '';
                manifest += `Actions: [${actions}]\n`;
            }
            manifest += '\n';
        }
        return manifest;
    }

    /**
     * Build a compact, context-aware tool manifest (~400-600 tokens) designed
     * to fit comfortably inside a 4,096-token local GPU context window while
     * ALWAYS exposing live web search/scraping, file I/O, shell, git, and RSI tools.
     */
    buildCompactManifest(query = '') {
        const text = typeof query === 'string' ? query : String(query || '');
        const lines = [
            '\n\n## Available Tools (Live Execution Enabled)',
            'You HAVE live internet search, web scraping, file I/O, shell, and git capabilities.',
            'To invoke a tool, output a SINGLE line starting with TOOL: and compact single-line JSON:',
            'TOOL:toolName:actionName:{"param":"value"}',
            '',
            '### Core Tools (Always Available)',
            '- **web:search** — Search the live internet (Brave/DuckDuckGo): `TOOL:web:search:{"query": "search terms", "limit": 5}`',
            '- **web:fetch** — Scrape/read full text from any URL: `TOOL:web:fetch:{"url": "https://example.com"}`',
            '- **file:read** — Read a file: `TOOL:file:read:{"path": "core/MAX.js"}`',
            '- **file:write** — Write/create a file: `TOOL:file:write:{"path": "notes.md", "content": "..."}`',
            '- **file:patch** — Surgical block replace: `TOOL:file:patch:{"path": "file.js", "search": "old", "replace": "new"}`',
            '- **file:list** — List directory: `TOOL:file:list:{"dir": "."}`',
            '- **file:grep** — Search code/text: `TOOL:file:grep:{"pattern": "searchRegex", "path": "core"}`',
            '- **shell:run** — Run shell command: `TOOL:shell:run:{"command": "node --version"}`',
            '- **git** — Git ops: `TOOL:git:status:{}` | `TOOL:git:diff:{}` | `TOOL:git:log:{"count": 5}`',
            '- **sandbox** — Isolated execution (local worktree, Machine A 32-core, or Machine A Docker 29.8.1 Linux container + web preview): `TOOL:sandbox:run:{"backend":"remote_container","files":{"app.mjs":"..."},"command":"node app.mjs"}` | `TOOL:sandbox:preview_web:{"files":{"index.html":"..."}}`',
            '- **project** — Manus-style green-field app/project builder (ESLint + Linux Docker test + web preview + auto-repair): `TOOL:project:build:{"name":"my-app","spec":"...","includeWeb":true}`',
            '- **diagnostics** — Real hardware/system telemetry: `TOOL:diagnostics:system_health:{}`',
            '- **self_improve** — Verifiable RSI: `TOOL:self_improve:status:{}` | `TOOL:self_improve:propose:{"file": "core/...", "instruction": "..."}`',
            '- **soma_rsi** — Cross-machine verified SOMA RSI (audit -> Machine A staging sandbox -> SOMA Queen consent -> atomic apply): `TOOL:soma_rsi:audit:{"filePath":"arbiters/..."}` | `TOOL:soma_rsi:upgrade:{"filePath":"arbiters/...","instruction":"...","autoApply":true}`',
            '- **soma_conveyor** — 5-Station MAX Assembly Line for repairing/upgrading SOMA (`xray` -> `organ_donor` -> `14B_builder` -> `crash_tester` -> `shipper`): `TOOL:soma_conveyor:run_belt:{"maxUpgrades":1}` | `TOOL:soma_conveyor:run_item:{"filePath":"arbiters/...","instruction":"..."}`',
            '- **observation** — Record verified findings (after at least one real host tool): `TOOL:observation:record:{"summary": "...", "evidence": ["..."]}`'
        ];

        const domainMatchers = [
            {
                regex: /\b(playwright|browser|click|screenshot|navigate|headless|dom|render|scrape|scraping)\b/i,
                tools: ['mcp_playwright'],
                hint: 'Browser / Headless Scraping Tools'
            },
            {
                regex: /\b(game|unity|unreal|godot|blender|shader|sprite|audio|level|npc|playtest|decompile|decompilation|recomp|recompilation|ghidra|n64|rom|binary)\b/i,
                tools: ['game_dev', 'game_engine', 'game_design', 'shader', 'blender', 'procedural', 'level_design'],
                hint: 'Game Dev & Binary/Engine Tools'
            },
            {
                regex: /\b(security|audit|vulnerability|cve|scan|secret|exploit|review|test|jest)\b/i,
                tools: ['security', 'code_review', 'test_runner', 'TestRunnerTool'],
                hint: 'Security & Verification Tools'
            },
            {
                regex: /\b(benchmark|architect|architecture|github|arxiv|paper|frankenstein|scout|harvest|optimize|canary)\b/i,
                tools: ['arch_scout'],
                hint: '17-Stage Benchmark-Gated Architectural Scout (arch_scout)'
            },
            {
                regex: /\b(soma|cluster|bridge|quadbrain)\b/i,
                tools: ['soma_tasks', 'soma'],
                hint: 'Remote SOMA Cluster Tools (Machine A)'
            },
            {
                regex: /\b(docker|container|db|database|sqlite|sql|http|api|webhook)\b/i,
                tools: ['docker', 'db', 'http', 'api'],
                hint: 'Infra & Data Tools'
            }
        ];

        for (const matcher of domainMatchers) {
            if (matcher.regex.test(text)) {
                const matchedLines = [];
                for (const toolName of matcher.tools) {
                    const tool = this._tools.get(toolName);
                    if (!tool) continue;
                    const actions = tool.actions ? Object.keys(tool.actions).slice(0, 10).join(', ') : '';
                    matchedLines.push(`- **${tool.name}**: ${tool.description || ''} — Actions: [${actions}]`);
                }
                if (matchedLines.length > 0) {
                    lines.push('', `### ${matcher.hint}`, ...matchedLines);
                }
            }
        }

        return lines.join('\n') + '\n';
    }
}

export const ObservationTool = {
    name: 'observation',
    description: 'Record verified inspection findings, search results, and evidence receipts without modifying files.',
    actions: {
        record: async ({ summary, evidence = [], findings = [] }) => {
            const finalEvidence = Array.isArray(evidence) && evidence.length > 0
                ? evidence
                : (Array.isArray(findings) && findings.length > 0 ? findings : [summary].filter(Boolean));
            return {
                success: true,
                type: 'inspection',
                summary: summary || 'Observation recorded',
                evidence: finalEvidence
            };
        }
    }
};
