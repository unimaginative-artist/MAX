const readActions = new Set([
    'read', 'list', 'grep', 'search', 'fetch', 'status', 'which', 'ps',
    'quick', 'recall', 'query', 'get', 'history', 'system_health', 'record'
]);

// Tools whose read-flavoured actions are genuinely non-mutating. A bare action
// name ('get', 'record', 'query', 'status') is too generic to authorize anything
// by itself, so the action only counts when the tool is on this list.
const READ_ONLY_TOOLS = new Set([
    'file', 'git', 'web', 'research', 'diagnostics', 'memory'
]);

export function canRunInlineTool(tool, action) {
    // Conversational questions may gather facts, search/scrape the web, or inspect
    // system state, but cannot mutate files, execute arbitrary shell code, or deploy
    // without a scoped task job.
    return (READ_ONLY_TOOLS.has(tool) && readActions.has(action))
        || (tool === 'research' && (action === 'quick' || action === 'run'))
        || (tool === 'diagnostics' && (action === 'run' || action === 'system_health' || action === 'status'))
        || (tool.startsWith('mcp_') && /^(?:read_|list_|get_|search_|browser_snapshot$|browser_tabs$)/.test(action));
}
