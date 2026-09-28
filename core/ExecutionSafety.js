const readActions = new Set(['read', 'list', 'grep', 'search', 'fetch', 'status', 'which', 'ps', 'quick', 'recall', 'query', 'get', 'history']);

export function canRunInlineTool(tool, action) {
    // Conversational questions may gather facts, but cannot mutate files,
    // queue work, execute shell code, or deploy without a scoped task job.
    return readActions.has(action) || (tool === 'diagnostics' && action === 'run')
        || (tool.startsWith('mcp_') && /^(?:read_|list_|get_|search_|browser_snapshot$|browser_tabs$)/.test(action));
}
