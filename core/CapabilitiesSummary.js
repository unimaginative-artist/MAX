const safely = fn => { try { return fn() || {}; } catch { return {}; } };
const count = value => Number.isFinite(value) ? value.toLocaleString() : 'unknown';

export function capabilitiesSummary(max) {
    const tools = safely(() => max.tools.list());
    const registered = Array.isArray(tools) ? tools : [];
    const brain = safely(() => max.brain.getStatus());
    const memory = safely(() => max.memory.getStats());
    const kb = safely(() => max.kb.getStatus());
    const mcp = safely(() => max.mcp.getStatus());
    const soma = safely(() => max.soma.getStatus());
    const budget = safely(() => max.economics.getBudgetStatus());
    const tiers = ['fast', 'smart', 'code'].map(tier => {
        const info = brain[tier];
        return `${tier}: ${info ? `${info.backend || 'unknown'}/${info.model || 'unknown'} (${info.ready ? 'ready' : 'unavailable'})` : 'unknown'}`;
    }).join('; ');
    const servers = Array.isArray(mcp.servers) ? mcp.servers.map(s => `${s.name}: ${s.ready ? 'connected' : 'disconnected'} (${count(s.toolCount)} tools)`).join(', ') : 'unknown';
    const approval = max.agentLoop?.config?.autoApproveLevel || 'unknown';
    return [
        'Here are MAX’s currently registered capabilities (registration is not proof an action succeeded):',
        `Workspace: ${process.cwd()}`,
        `Tools (${registered.length}): ${registered.map(t => t.name).join(', ') || 'none registered'}`,
        `Model tiers: ${tiers}`,
        `Memory: ${count(memory.totalMemories)} memories, ${count(memory.vectorCount)} vectors. Knowledge base: ${count(kb.sources)} sources, ${count(kb.chunks)} chunks.`,
        `MCP: ${servers || 'none connected'}`,
        `SOMA: ${typeof soma.available === 'boolean' ? (soma.available ? 'last health check online' : 'last health check offline') : 'unknown'}. This does not confirm task execution.`,
        `Approval mode: ${approval}. Additional command and autonomy policies still apply.`,
        Number.isFinite(budget.cap) ? `Daily model budget: ${Number.isFinite(budget.used) ? '$' + budget.used.toFixed(4) : 'unknown'} used / $${budget.cap.toFixed(2)} cap${budget.overBudget ? ' — cloud budget exhausted' : ''}.` : 'Daily model budget: unknown.'
    ].join('\n');
}
