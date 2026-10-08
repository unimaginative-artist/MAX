// ═══════════════════════════════════════════════════════════════════════════
// OdysseyDAG.js — Long-Horizon Directed Acyclic Graph (DAG) Planning Engine
//
// The Devin Pillar: Non-linear task planning and parallel branch execution
// with dependency state piping, verification gates, and atomic rollbacks.
// ═══════════════════════════════════════════════════════════════════════════

export class OdysseyDAG {
    constructor(title = 'Untitled DAG Plan', options = {}) {
        this.title = title;
        this.options = options;
        this.nodes = new Map(); // id -> node definition
        this.status = 'idle';   // idle | running | completed | failed
    }

    /**
     * Add a node to the DAG.
     * @param {Object} node
     * @param {string} node.id - Unique node identifier
     * @param {string} node.name - Human-readable label
     * @param {string} node.tool - Target tool (e.g. 'file', 'shell', 'git')
     * @param {string} node.action - Target action (e.g. 'read', 'run', 'replace')
     * @param {Object} node.params - Action parameters (supports {{nodeId.output}} interpolation)
     * @param {string[]} [node.dependsOn=[]] - Array of predecessor node IDs
     * @param {Function} [node.validate=null] - Validation predicate (output) => boolean
     * @param {Object} [node.rollback=null] - Compensating rollback action { tool, action, params }
     */
    addNode({
        id,
        name = '',
        tool,
        action,
        params = {},
        dependsOn = [],
        validate = null,
        rollback = null
    }) {
        if (!id || typeof id !== 'string') {
            throw new Error('DAG node requires a valid unique string id');
        }
        if (this.nodes.has(id)) {
            throw new Error(`Duplicate DAG node id: "${id}"`);
        }
        if (!tool || !action) {
            throw new Error(`DAG node "${id}" must specify tool and action`);
        }

        this.nodes.set(id, {
            id,
            name: name || id,
            tool,
            action,
            params: params || {},
            dependsOn: Array.isArray(dependsOn) ? [...dependsOn] : [],
            validate,
            rollback,
            status: 'pending',
            output: null,
            error: null,
            startedAt: null,
            completedAt: null
        });

        return this;
    }

    /**
     * Compute topological sort of the graph using Kahn's algorithm.
     * Detects cycles and missing dependencies.
     */
    getTopologicalOrder() {
        const inDegree = new Map();
        const adj = new Map();

        for (const [id, node] of this.nodes) {
            inDegree.set(id, 0);
            adj.set(id, []);
        }

        for (const [id, node] of this.nodes) {
            for (const depId of node.dependsOn) {
                if (!this.nodes.has(depId)) {
                    throw new Error(`DAG node "${id}" depends on non-existent node "${depId}"`);
                }
                adj.get(depId).push(id);
                inDegree.set(id, (inDegree.get(id) || 0) + 1);
            }
        }

        const queue = [];
        for (const [id, deg] of inDegree) {
            if (deg === 0) queue.push(id);
        }

        const sorted = [];
        while (queue.length > 0) {
            const curr = queue.shift();
            sorted.push(curr);

            for (const neighbor of adj.get(curr)) {
                inDegree.set(neighbor, inDegree.get(neighbor) - 1);
                if (inDegree.get(neighbor) === 0) {
                    queue.push(neighbor);
                }
            }
        }

        if (sorted.length !== this.nodes.size) {
            throw new Error(`Cycle detected in DAG: Graph contains circular dependencies`);
        }

        return sorted;
    }

    /**
     * Partitions nodes into parallel execution levels.
     * Nodes in the same level have all dependencies satisfied by earlier levels.
     */
    getExecutionLevels() {
        const sorted = this.getTopologicalOrder();
        const nodeLevels = new Map();

        for (const id of sorted) {
            const node = this.nodes.get(id);
            if (node.dependsOn.length === 0) {
                nodeLevels.set(id, 0);
            } else {
                let maxDepLevel = 0;
                for (const depId of node.dependsOn) {
                    const depLevel = nodeLevels.get(depId) ?? 0;
                    if (depLevel > maxDepLevel) maxDepLevel = depLevel;
                }
                nodeLevels.set(id, maxDepLevel + 1);
            }
        }

        const levels = [];
        for (const [id, level] of nodeLevels) {
            if (!levels[level]) levels[level] = [];
            levels[level].push(id);
        }

        return levels;
    }

    /**
     * Resolves parameter templates with outputs from predecessor nodes.
     * Supports: {{nodeId.output.property}} or {{nodeId.output}}
     */
    resolveParams(params, context) {
        if (!params || typeof params !== 'object') return params;

        const stringifyOrExtract = (val) => {
            if (typeof val === 'string') return val;
            try { return JSON.stringify(val); } catch { return String(val); }
        };

        const interpolateString = (str) => {
            return str.replace(/\{\{([a-zA-Z0-9_-]+)(?:\.([^}]+))?\}\}/g, (match, nodeId, propPath) => {
                const nodeData = context[nodeId];
                if (!nodeData) return match;

                if (!propPath) {
                    return stringifyOrExtract(nodeData.output);
                }

                const parts = propPath.split('.');
                let curr = nodeData;
                for (const part of parts) {
                    if (curr == null) break;
                    curr = curr[part];
                }

                return curr !== undefined ? stringifyOrExtract(curr) : match;
            });
        };

        const walk = (item) => {
            if (typeof item === 'string') {
                const interpolated = interpolateString(item);
                // If the entire string was a template for an object/array, parse it back
                if (item.startsWith('{{') && item.endsWith('}}') && !item.slice(2, -2).includes('{{')) {
                    try {
                        const parsed = JSON.parse(interpolated);
                        return parsed;
                    } catch {}
                }
                return interpolated;
            }
            if (Array.isArray(item)) return item.map(walk);
            if (item !== null && typeof item === 'object') {
                const res = {};
                for (const [k, v] of Object.entries(item)) {
                    res[k] = walk(v);
                }
                return res;
            }
            return item;
        };

        return walk(params);
    }

    /**
     * Executes the DAG graph using an executor callback.
     * @param {Object} options
     * @param {Function} options.executor - async (tool, action, params) => result
     * @param {AbortSignal} [options.signal=null] - Abort controller signal
     * @param {Function} [options.onProgress=null] - (nodeId, status, details) => void
     */
    async execute({ executor, signal = null, onProgress = null }) {
        if (typeof executor !== 'function') {
            throw new Error('OdysseyDAG.execute requires an async executor function (tool, action, params)');
        }

        this.status = 'running';
        const levels = this.getExecutionLevels();
        const context = {};
        const executedNodes = [];
        let failedNode = null;

        try {
            for (let levelIndex = 0; levelIndex < levels.length; levelIndex++) {
                if (signal?.aborted) throw new Error('DAG execution aborted by caller');

                const levelNodeIds = levels[levelIndex];

                // Run nodes in the same level in parallel
                const levelPromises = levelNodeIds.map(async (nodeId) => {
                    const node = this.nodes.get(nodeId);
                    node.status = 'running';
                    node.startedAt = Date.now();
                    onProgress?.(nodeId, 'running', { level: levelIndex });

                    try {
                        const resolvedParams = this.resolveParams(node.params, context);
                        const result = await executor(node.tool, node.action, resolvedParams);

                        // Verification Gate
                        if (node.validate && typeof node.validate === 'function') {
                            const valid = node.validate(result);
                            if (!valid) {
                                throw new Error(`Node "${nodeId}" failed verification gate criteria.`);
                            }
                        }

                        node.output = result;
                        node.status = 'completed';
                        node.completedAt = Date.now();
                        context[nodeId] = {
                            id: nodeId,
                            output: result,
                            status: 'completed'
                        };
                        executedNodes.push(node);
                        onProgress?.(nodeId, 'completed', { output: result });
                        return { success: true, nodeId };
                    } catch (err) {
                        node.status = 'failed';
                        node.error = err.message;
                        node.completedAt = Date.now();
                        onProgress?.(nodeId, 'failed', { error: err.message });
                        return { success: false, nodeId, error: err.message };
                    }
                });

                const results = await Promise.all(levelPromises);
                const failure = results.find(r => !r.success);

                if (failure) {
                    failedNode = this.nodes.get(failure.nodeId);
                    this.status = 'failed';
                    break;
                }
            }

            // If a failure occurred, execute rollbacks in reverse topological order
            if (failedNode) {
                console.warn(`[OdysseyDAG] 🛑 Node "${failedNode.id}" failed: ${failedNode.error}. Triggering atomic rollback...`);
                await this._executeRollback(executedNodes, executor);
                return {
                    success: false,
                    status: 'failed',
                    failedNode: {
                        id: failedNode.id,
                        error: failedNode.error
                    },
                    executedCount: executedNodes.length,
                    context
                };
            }

            this.status = 'completed';
            return {
                success: true,
                status: 'completed',
                failedNode: null,
                executedCount: executedNodes.length,
                context
            };
        } catch (fatalErr) {
            this.status = 'failed';
            await this._executeRollback(executedNodes, executor);
            throw fatalErr;
        }
    }

    async _executeRollback(executedNodes, executor) {
        const reverseOrder = [...executedNodes].reverse();
        for (const node of reverseOrder) {
            if (node.rollback) {
                try {
                    console.log(`[OdysseyDAG] ⏪ Rolling back node "${node.id}" via ${node.rollback.tool}.${node.rollback.action}`);
                    await executor(node.rollback.tool, node.rollback.action, node.rollback.params || {});
                } catch (rbErr) {
                    console.warn(`[OdysseyDAG] Rollback failed for node "${node.id}":`, rbErr.message);
                }
            }
        }
    }

    toJSON() {
        return {
            title: this.title,
            status: this.status,
            nodesCount: this.nodes.size,
            nodes: [...this.nodes.values()]
        };
    }
}
