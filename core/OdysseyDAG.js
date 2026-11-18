// ═══════════════════════════════════════════════════════════════════════════
// OdysseyDAG.js — Long-Horizon Directed Acyclic Graph (DAG) Planning Engine
//
// The Devin Pillar: Non-linear task planning and parallel branch execution
// with dependency state piping, verification gates, and atomic rollbacks.
// ═══════════════════════════════════════════════════════════════════════════

import path from 'path';
import { CandidateSandbox } from './CandidateSandbox.js';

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
     * @param {number} [node.retries=0] - Maximum retries before triggering rollback
     */
    addNode({
        id,
        name = '',
        tool,
        action,
        params = {},
        dependsOn = [],
        validate = null,
        rollback = null,
        retries = 0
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
            retries: typeof retries === 'number' ? retries : 0,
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
     * Executes the DAG graph using an executor callback or toolRegistry.
     * @param {Object} options
     * @param {Function} [options.executor] - async (tool, action, params) => result
     * @param {Object} [options.toolRegistry] - Tool registry with execute or tool[action] methods
     * @param {AbortSignal} [options.signal=null] - Abort controller signal
     * @param {Function} [options.onProgress=null] - (nodeId, status, details) => void
     * @param {number} [options.maxRetries=0] - Global fallback retry limit for nodes
     */
    async execute({ executor, toolRegistry = null, signal = null, onProgress = null, maxRetries = 0 } = {}) {
        let exec = executor;
        if (!exec && toolRegistry) {
            exec = async (tool, action, params) => {
                if (typeof toolRegistry.execute === 'function') {
                    return await toolRegistry.execute(tool, action, params);
                }
                if (typeof toolRegistry[tool]?.[action] === 'function') {
                    return await toolRegistry[tool][action](params);
                }
                throw new Error(`Tool "${tool}.${action}" not found in toolRegistry`);
            };
        }

        if (typeof exec !== 'function') {
            throw new Error('OdysseyDAG.execute requires an async executor function or toolRegistry');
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

                    const nodeAttemptsLimit = (node.retries !== undefined ? node.retries : maxRetries) + 1;
                    let attempt = 0;
                    let lastError = null;

                    while (attempt < nodeAttemptsLimit) {
                        attempt++;
                        try {
                            const resolvedParams = this.resolveParams(node.params, context);
                            const result = await exec(node.tool, node.action, resolvedParams);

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
                            lastError = err;
                            if (attempt < nodeAttemptsLimit) {
                                onProgress?.(nodeId, 'retrying', { attempt, error: err.message });
                            }
                        }
                    }

                    node.status = 'failed';
                    node.error = lastError?.message || 'Unknown failure';
                    node.completedAt = Date.now();
                    onProgress?.(nodeId, 'failed', { error: node.error });
                    return { success: false, nodeId, error: node.error };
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
                await this._executeRollback(executedNodes, exec);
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
            await this._executeRollback(executedNodes, exec);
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

    /**
     * Executes the DAG inside an isolated CandidateSandbox worktree.
     * All mutating actions and verification gates run safely in the sandbox.
     * On failure, atomic reverse rollbacks are executed and the sandbox is destroyed.
     * @param {Object} options
     * @param {CandidateSandbox} [options.sandboxManager] - CandidateSandbox instance
     * @param {Function} [options.executor] - Base executor callback
     * @param {Object} [options.toolRegistry] - Tool registry
     * @param {boolean} [options.keepSandboxOnSuccess=false] - Keep sandbox worktree after success
     * @param {AbortSignal} [options.signal=null] - Abort signal
     * @param {Function} [options.onProgress=null] - Progress listener
     * @param {number} [options.maxRetries=0] - Retries
     */
    async executeInSandbox({
        sandboxManager = null,
        executor = null,
        toolRegistry = null,
        keepSandboxOnSuccess = false,
        signal = null,
        onProgress = null,
        maxRetries = 0
    } = {}) {
        const mgr = sandboxManager || new CandidateSandbox();
        let sandbox = null;

        try {
            onProgress?.('sandbox', 'creating', {});
            sandbox = await mgr.create('odyssey_run');
            const sandboxDir = sandbox.dir;

            // Sandboxed executor that redirects file and shell operations into sandbox.dir
            const sandboxedExecutor = async (tool, action, params = {}) => {
                const sandboxedParams = { ...params };

                if (tool === 'file') {
                    if (sandboxedParams.filePath) {
                        sandboxedParams.filePath = path.isAbsolute(sandboxedParams.filePath)
                            ? sandboxedParams.filePath
                            : path.join(sandboxDir, sandboxedParams.filePath);
                    }
                    if (sandboxedParams.targetFile) {
                        sandboxedParams.targetFile = path.isAbsolute(sandboxedParams.targetFile)
                            ? sandboxedParams.targetFile
                            : path.join(sandboxDir, sandboxedParams.targetFile);
                    }
                } else if (tool === 'shell') {
                    sandboxedParams.cwd = sandboxDir;
                }

                if (executor) {
                    return await executor(tool, action, sandboxedParams);
                }

                if (toolRegistry) {
                    if (typeof toolRegistry.execute === 'function') {
                        return await toolRegistry.execute(tool, action, sandboxedParams);
                    }
                    if (typeof toolRegistry[tool]?.[action] === 'function') {
                        return await toolRegistry[tool][action](sandboxedParams);
                    }
                }

                throw new Error(`No executor or toolRegistry available for sandboxed tool "${tool}.${action}"`);
            };

            const result = await this.execute({
                executor: sandboxedExecutor,
                signal,
                onProgress,
                maxRetries
            });

            if (result.success) {
                if (!keepSandboxOnSuccess) {
                    await mgr.destroy(sandbox.id).catch(() => {});
                }
                return {
                    ...result,
                    sandboxed: true,
                    sandboxDir: sandbox.dir,
                    sandboxId: sandbox.id
                };
            } else {
                await mgr.destroy(sandbox.id).catch(() => {});
                return {
                    ...result,
                    sandboxed: true,
                    sandboxDestroyed: true
                };
            }
        } catch (err) {
            if (sandbox) {
                await mgr.destroy(sandbox.id).catch(() => {});
            }
            throw err;
        }
    }

    /**
     * Autonomous Prompt Decomposition: Deconstructs a high-level user request
     * into a multi-stage dependency graph with verification gates.
     * @param {Object|Function|string} brainOrOptions - LLM brain, query function, or options object
     * @param {string} [promptText] - User prompt string
     * @param {Object} [toolRegistry] - Available tool registry
     * @returns {Promise<OdysseyDAG>}
     */
    static async fromPrompt(brainOrOptions, promptText = '', toolRegistry = null) {
        let prompt = '';
        let brain = null;
        let registry = toolRegistry;
        let defaultFiles = [];

        if (typeof brainOrOptions === 'string') {
            prompt = brainOrOptions;
        } else if (brainOrOptions && typeof brainOrOptions === 'object') {
            if (typeof brainOrOptions.prompt === 'string') {
                prompt = brainOrOptions.prompt;
                brain = brainOrOptions.brain || null;
                registry = brainOrOptions.toolRegistry || toolRegistry;
                defaultFiles = brainOrOptions.defaultFiles || [];
            } else if (typeof brainOrOptions.chat === 'function' || typeof brainOrOptions.query === 'function' || typeof brainOrOptions._queryOllama === 'function') {
                brain = brainOrOptions;
                prompt = promptText;
            }
        } else if (typeof brainOrOptions === 'function') {
            brain = brainOrOptions;
            prompt = promptText;
        }

        if (!prompt && typeof promptText === 'string') {
            prompt = promptText;
        }

        if (brain) {
            try {
                const systemPrompt = 'You are OdysseyDAG, an autonomous software engineering planner. Deconstruct the given coding task into a multi-stage dependency graph. Return ONLY a valid JSON object with format: {"title": "Task title", "nodes": [{"id": "step_1", "name": "...", "tool": "file", "action": "read", "params": {}, "dependsOn": [], "rollback": null}]}';
                let response = '';
                if (typeof brain.chat === 'function') {
                    response = await brain.chat(`${systemPrompt}\n\nTask: ${prompt}`);
                } else if (typeof brain.query === 'function') {
                    response = await brain.query(`${systemPrompt}\n\nTask: ${prompt}`);
                } else if (typeof brain._queryOllama === 'function') {
                    response = await brain._queryOllama('max-coder', `${systemPrompt}\n\nTask: ${prompt}`);
                } else if (typeof brain === 'function') {
                    response = await brain(prompt);
                }

                if (typeof response === 'object' && response !== null && Array.isArray(response.nodes)) {
                    return OdysseyDAG._buildFromNodeDefinitions(response.title || prompt, response.nodes);
                }

                if (typeof response === 'string') {
                    const jsonMatch = response.match(/\{[\s\S]*"nodes"[\s\S]*\}/);
                    if (jsonMatch) {
                        const parsed = JSON.parse(jsonMatch[0]);
                        if (Array.isArray(parsed.nodes) && parsed.nodes.length > 0) {
                            return OdysseyDAG._buildFromNodeDefinitions(parsed.title || prompt, parsed.nodes);
                        }
                    }
                }
            } catch (err) {
                console.warn('[OdysseyDAG] Brain prompt decomposition fallback triggered:', err.message);
            }
        }

        // Deterministic heuristic decomposition
        const fileMatches = prompt.match(/\b(?:[\w./\\-]+\.(?:js|mjs|cjs|json|ts|py|jsx|tsx))\b/gi) || [];
        const targetFiles = [...new Set(fileMatches.filter(f => !f.startsWith('http')))];
        const isRefactorOrFeature = /refactor|add|implement|update|modify|patch|build|fix/i.test(prompt);
        const hasTests = /test|spec|verify|check/i.test(prompt);

        const dag = new OdysseyDAG(`Plan: ${prompt.slice(0, 60)}`);

        // Multi-file parallel DAG decomposition (up to 5 files)
        if (targetFiles.length > 1) {
            const files = targetFiles.slice(0, 5);
            const verifyNodeIds = [];

            files.forEach((file, idx) => {
                const inspectId = `stage_0_inspect_${idx}`;
                const modifyId = `stage_1_modify_${idx}`;
                const verifyId = `stage_2_verify_syntax_${idx}`;
                verifyNodeIds.push(verifyId);

                dag.addNode({
                    id: inspectId,
                    name: `Read and inspect ${file}`,
                    tool: 'file',
                    action: 'read',
                    params: { filePath: file },
                    dependsOn: []
                });

                dag.addNode({
                    id: modifyId,
                    name: `Apply modifications to ${file}`,
                    tool: 'file',
                    action: 'replace',
                    params: {
                        targetFile: file,
                        instruction: prompt,
                        context: `{{${inspectId}.output}}`
                    },
                    dependsOn: [inspectId],
                    rollback: {
                        tool: 'file',
                        action: 'restore',
                        params: { targetFile: file }
                    }
                });

                const checkCmd = file.endsWith('.py')
                    ? `python -m py_compile ${file}`
                    : `node --check ${file}`;

                dag.addNode({
                    id: verifyId,
                    name: `Verify syntax for ${file}`,
                    tool: 'shell',
                    action: 'run',
                    params: { command: checkCmd },
                    dependsOn: [modifyId],
                    validate: (output) => {
                        if (!output) return true;
                        if (typeof output === 'string') return !/syntaxerror/i.test(output);
                        if (typeof output.exitCode === 'number') return output.exitCode === 0;
                        return output.success !== false;
                    }
                });
            });

            if (hasTests || isRefactorOrFeature) {
                dag.addNode({
                    id: 'stage_3_unit_tests',
                    name: 'Run unit test suite',
                    tool: 'shell',
                    action: 'run',
                    params: { command: 'npm test' },
                    dependsOn: verifyNodeIds,
                    validate: (output) => {
                        if (!output) return true;
                        if (typeof output.exitCode === 'number') return output.exitCode === 0;
                        if (typeof output.stderr === 'string' && /FAIL /i.test(output.stderr)) return false;
                        return output.success !== false;
                    }
                });
            }

            return dag;
        }

        const primaryFile = targetFiles[0] || defaultFiles[0] || 'index.js';

        // Level 0: Inspect & Read targets
        dag.addNode({
            id: 'stage_0_inspect',
            name: `Read and inspect ${primaryFile}`,
            tool: 'file',
            action: 'read',
            params: { filePath: primaryFile },
            dependsOn: []
        });

        // Level 1: Generate & Apply code modification
        dag.addNode({
            id: 'stage_1_modify',
            name: `Apply modifications to ${primaryFile}`,
            tool: 'file',
            action: 'replace',
            params: {
                targetFile: primaryFile,
                instruction: prompt,
                context: '{{stage_0_inspect.output}}'
            },
            dependsOn: ['stage_0_inspect'],
            rollback: {
                tool: 'file',
                action: 'restore',
                params: { targetFile: primaryFile }
            }
        });

        // Level 2: Verification Gate (Syntax / AST check)
        dag.addNode({
            id: 'stage_2_verify_syntax',
            name: `Verify syntax for ${primaryFile}`,
            tool: 'shell',
            action: 'run',
            params: { command: `node --check ${primaryFile}` },
            dependsOn: ['stage_1_modify'],
            validate: (output) => {
                if (!output) return true;
                if (typeof output === 'string') return !/syntaxerror/i.test(output);
                if (typeof output.exitCode === 'number') return output.exitCode === 0;
                return output.success !== false;
            }
        });

        // Level 3: Unit Test Suite Verification
        if (hasTests || isRefactorOrFeature) {
            dag.addNode({
                id: 'stage_3_unit_tests',
                name: 'Run unit test suite',
                tool: 'shell',
                action: 'run',
                params: { command: 'npm test' },
                dependsOn: ['stage_2_verify_syntax'],
                validate: (output) => {
                    if (!output) return true;
                    if (typeof output.exitCode === 'number') return output.exitCode === 0;
                    if (typeof output.stderr === 'string' && /FAIL /i.test(output.stderr)) return false;
                    return output.success !== false;
                }
            });
        }

        return dag;
    }

    static _buildFromNodeDefinitions(title, nodes) {
        const dag = new OdysseyDAG(title);
        for (const node of nodes) {
            dag.addNode({
                id: node.id,
                name: node.name || node.id,
                tool: node.tool,
                action: node.action,
                params: node.params || {},
                dependsOn: node.dependsOn || [],
                validate: typeof node.validate === 'function' ? node.validate : null,
                rollback: node.rollback || null
            });
        }
        return dag;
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
