
import fs from 'fs/promises';
import path from 'path';
import { OdysseyDAG } from './OdysseyDAG.js';

/**
 * THE ODYSSEY PROTOCOL
 * v0.2 — Long Horizon Planning via Directed Acyclic Graphs (DAG)
 * 
 * Manages complex, multi-week engineering projects by tracking 
 * prerequisites, milestones, and system checkpoints, bridged with OdysseyDAG execution.
 */
export class OdysseyPlanner {
    constructor(max, config = {}) {
        this.max = max;
        this.storagePath = config.storagePath || path.join(process.cwd(), '.max', 'odyssey_maps.json');
        
        // Maps: Map of projectId -> { title, nodes: [], edges: [], status: 'active|done' }
        this.maps = new Map();
        this._ready = false;
    }

    async initialize() {
        await this.load();
        console.log(`[ODYSSEY] 🧭 Navigator online. ${this.maps.size} strategic maps loaded.`);
        this._ready = true;
    }

    /**
     * Start a new grand project using the Cartographer (Brain)
     */
    async mapGrandGoal(goal, description) {
        console.log(`[ODYSSEY] 🗺️  The Cartographer is mapping: "${goal}"...`);
        
        const prompt = `Perform a POSEIDON architectural breakdown for a long-horizon project.
PROJECT: ${goal}
DESCRIPTION: ${description}

Convert this project into a Directed Acyclic Graph (DAG) of technical prerequisites.
Nodes represent specific milestones (3-6 total).
Edges represent dependency flow (A must be done before B).

Return ONLY JSON:
{
  "projectId": "unique-slug",
  "title": "...",
  "nodes": [
    { "id": "node1", "label": "...", "task": "detailed instructions", "type": "research|implementation|testing" }
  ],
  "edges": [
    { "from": "node1", "to": "node2" }
  ]
}`;

        try {
            const result = await this.max.brain.think(prompt, { tier: 'smart', temperature: 0.2 });
            const map = JSON.parse(result.text.match(/\{[\s\S]*\}/)[0]);
            
            // Initialize node status
            map.nodes = map.nodes.map(n => ({ ...n, status: 'pending', attempts: 0 }));
            map.status = 'active';
            map.createdAt = Date.now();

            this.maps.set(map.projectId, map);
            await this.save();
            
            console.log(`[ODYSSEY] 📍 New map created: ${map.title} (${map.nodes.length} milestones)`);
            return map.projectId;
        } catch (err) {
            console.error('[ODYSSEY] ❌ Cartography failed:', err.message);
            return null;
        }
    }

    /**
     * Identify the next executable milestones (nodes with all prerequisites met)
     */
    getNextNodes(projectId) {
        const map = this.maps.get(projectId);
        if (!map || map.status !== 'active') return [];

        const nodes = Array.isArray(map.nodes) ? map.nodes : [];
        const edges = Array.isArray(map.edges) ? map.edges : [];

        return nodes.filter(node => {
            if (!node || node.status !== 'pending') return false;

            // Find all nodes that point TO this node
            const prerequisites = edges
                .filter(e => e && e.to === node.id)
                .map(e => nodes.find(n => n && n.id === e.from));

            // True if all prerequisites exist and are 'completed'
            return prerequisites.every(p => p && p.status === 'completed');
        });
    }

    /**
     * Bridge strategic Odyssey milestone planning with OdysseyDAG parallel
     * execution, dependency validation, and atomic rollback on failure.
     */
    async planAndExecute(goal, context = {}) {
        const goalObj = (goal && typeof goal === 'object')
            ? goal
            : { title: String(goal || '').trim() };
        const title = String(goalObj.title || goalObj.goal || context.title || 'Odyssey Goal').trim();
        const description = String(goalObj.description ?? context.description ?? title);
        const providedNodes = Array.isArray(context.nodes)
            ? context.nodes
            : (Array.isArray(goalObj.nodes) ? goalObj.nodes : null);
        const providedEdges = Array.isArray(context.edges)
            ? context.edges
            : (Array.isArray(goalObj.edges) ? goalObj.edges : []);

        let projectId = context.projectId || goalObj.projectId || null;
        let map = projectId ? this.maps.get(projectId) : null;

        if (!map && Array.isArray(providedNodes) && providedNodes.length > 0) {
            projectId = projectId || `odyssey_${Date.now()}`;
            const normNodes = providedNodes.map((n, idx) => ({
                id: String(n.id || `node_${idx + 1}`),
                label: n.label || n.name || String(n.id || `Milestone ${idx + 1}`),
                task: n.task || n.label || n.name || title,
                type: n.type || 'implementation',
                tool: n.tool || 'brain',
                action: n.action || 'execute',
                params: n.params || null,
                dependsOn: Array.isArray(n.dependsOn) ? [...n.dependsOn] : [],
                validate: typeof n.validate === 'function' ? n.validate : null,
                rollback: n.rollback || null,
                retries: n.retries,
                status: n.status || 'pending',
                attempts: n.attempts || 0
            }));
            const normEdges = Array.isArray(providedEdges)
                ? providedEdges.filter(e => e && e.from && e.to).map(e => ({ from: e.from, to: e.to }))
                : [];
            map = {
                projectId,
                title,
                description,
                nodes: normNodes,
                edges: normEdges,
                status: 'active',
                createdAt: Date.now()
            };
            this.maps.set(projectId, map);
            await this.save();
        } else if (!map) {
            projectId = await this.mapGrandGoal(title, description);
            map = projectId ? this.maps.get(projectId) : null;
        }

        if (!map || !projectId) {
            return { ok: false, projectId: null, error: 'Failed to map grand goal into milestones' };
        }

        const nodes = Array.isArray(map.nodes) ? map.nodes : [];
        const edges = Array.isArray(map.edges) ? map.edges : [];
        const pendingNodes = nodes.filter(n => n && n.status !== 'completed');

        if (pendingNodes.length === 0) {
            map.status = 'done';
            await this.save();
            return {
                ok: true,
                projectId,
                title: map.title,
                status: 'done',
                completedNodes: nodes.map(n => n.id),
                failedNode: null,
                dagResult: { success: true, status: 'completed', failedNode: null, executedCount: 0, context: {} }
            };
        }

        const pendingIds = new Set(pendingNodes.map(n => n.id));
        const allNodeIds = new Set(nodes.map(n => n.id));
        const dag = new OdysseyDAG(map.title || title);

        for (const node of pendingNodes) {
            const edgeDeps = edges.filter(e => e && e.to === node.id).map(e => e.from);
            const inlineDeps = Array.isArray(node.dependsOn) ? node.dependsOn : [];
            const rawDeps = [...new Set([...inlineDeps, ...edgeDeps])];
            const deps = rawDeps.filter(depId => {
                if (pendingIds.has(depId)) return true;
                if (!allNodeIds.has(depId) && context.strictDependencies === true) return true;
                return false;
            });

            dag.addNode({
                id: node.id,
                name: node.label || node.id,
                tool: node.tool || 'brain',
                action: node.action || 'execute',
                params: node.params || {
                    task: node.task || node.label || node.id,
                    label: node.label || node.id,
                    type: node.type || 'implementation',
                    goal: title
                },
                dependsOn: deps,
                validate: typeof node.validate === 'function' ? node.validate : null,
                rollback: node.rollback || null,
                retries: node.retries ?? context.maxRetries ?? 0
            });
        }

        let topoOrder;
        try {
            topoOrder = dag.getTopologicalOrder();
        } catch (err) {
            map.status = 'failed';
            map.lastError = err.message;
            await this.save();
            return {
                ok: false,
                projectId,
                title: map.title,
                status: 'failed',
                error: err.message,
                completedNodes: [],
                failedNode: null
            };
        }

        const toolRegistry = context.toolRegistry || this.max?.tools || null;
        const executor = typeof context.executor === 'function'
            ? context.executor
            : async (tool, action, params) => {
                if (tool === 'brain') {
                    if (!this.max?.brain?.think) {
                        throw new Error('Brain unavailable for Odyssey milestone execution');
                    }
                    const prompt = `Execute milestone [${params?.label || action}]: ${params?.task || JSON.stringify(params)}`;
                    const res = await this.max.brain.think(prompt, {
                        tier: context.tier || 'smart',
                        temperature: context.temperature ?? 0.2
                    });
                    return { success: true, result: res?.text || 'Completed' };
                }
                if (toolRegistry && typeof toolRegistry.execute === 'function') {
                    const res = await toolRegistry.execute(tool, action, params);
                    if (res && res.success === false) {
                        throw new Error(res.error || `Tool ${tool}.${action} failed`);
                    }
                    return res;
                }
                if (toolRegistry && typeof toolRegistry[tool]?.[action] === 'function') {
                    const res = await toolRegistry[tool][action](params);
                    if (res && res.success === false) {
                        throw new Error(res.error || `Tool ${tool}.${action} failed`);
                    }
                    return res;
                }
                throw new Error(`No executor or tool available for ${tool}.${action}`);
            };

        const dagResult = await dag.execute({
            executor,
            signal: context.signal || null,
            onProgress: context.onProgress || null,
            maxRetries: context.maxRetries ?? 0
        });

        if (dagResult.success) {
            for (const nodeId of topoOrder) {
                const out = dagResult.context?.[nodeId]?.output;
                const summary = typeof out === 'string'
                    ? out
                    : (out?.result !== undefined ? String(out.result) : JSON.stringify(out ?? 'Done.'));
                await this.completeNode(projectId, nodeId, summary);
            }
            return {
                ok: true,
                projectId,
                title: map.title,
                status: map.status,
                completedNodes: topoOrder,
                failedNode: null,
                dagResult
            };
        }

        const failedId = dagResult.failedNode?.id || null;
        const failedNodeObj = failedId ? nodes.find(n => n && n.id === failedId) : null;
        if (failedNodeObj) {
            failedNodeObj.attempts = (failedNodeObj.attempts || 0) + 1;
            failedNodeObj.lastError = dagResult.failedNode?.error || 'Execution failed';
        }
        map.status = 'failed';
        map.lastError = dagResult.failedNode?.error || 'DAG execution failed';
        await this.save();

        return {
            ok: false,
            projectId,
            title: map.title,
            status: 'failed',
            error: map.lastError,
            completedNodes: [],
            rolledBack: true,
            failedNode: dagResult.failedNode,
            dagResult
        };
    }

    /**
     * Mark a node as completed and trigger a system checkpoint
     */
    async completeNode(projectId, nodeId, result) {
        const map = this.maps.get(projectId);
        if (!map) return;

        const node = map.nodes.find(n => n.id === nodeId);
        if (node) {
            node.status = 'completed';
            node.completedAt = Date.now();
            node.resultSummary = typeof result === 'string' ? result.slice(0, 500) : 'Done.';
            
            console.log(`[ODYSSEY] 🚩 Milestone Reached: ${node.label}`);
            
            // Check if project is finished
            if (map.nodes.every(n => n.status === 'completed')) {
                map.status = 'done';
                console.log(`[ODYSSEY] 🏆 Project Odyssey Complete: ${map.title}`);
            }

            await this.save();
            await this._createCheckpoint(projectId, nodeId);
        }
    }

    /**
     * Create a recovery checkpoint (Git SHA + state dump)
     */
    async _createCheckpoint(projectId, nodeId) {
        try {
            const git = await this.max?.tools?.execute?.('git', 'status', {});
            const checkpoint = {
                ts: Date.now(),
                projectId,
                nodeId,
                gitStatus: git?.branch || 'unknown'
            };
            
            const checkpointPath = path.join(path.dirname(this.storagePath), 'checkpoints', `${projectId}_${nodeId}.json`);
            await fs.mkdir(path.dirname(checkpointPath), { recursive: true });
            await fs.writeFile(checkpointPath, JSON.stringify(checkpoint, null, 2));
            
            console.log(`[ODYSSEY] 💾 Checkpoint saved at node ${nodeId}`);
        } catch { /* non-fatal */ }
    }

    async save() {
        const data = Array.from(this.maps.entries());
        await fs.mkdir(path.dirname(this.storagePath), { recursive: true });
        await fs.writeFile(this.storagePath, JSON.stringify(data, null, 2));
    }

    async load() {
        try {
            const raw = await fs.readFile(this.storagePath, 'utf8');
            this.maps = new Map(JSON.parse(raw));
        } catch { /* new file */ }
    }
}
