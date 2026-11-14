import { OdysseyDAG } from '../../../core/OdysseyDAG.js';

describe('OdysseyDAG Execution & Planning Engine', () => {
    test('constructs DAG nodes and resolves topological sorting order', () => {
        const dag = new OdysseyDAG('Test Plan');

        dag.addNode({ id: 'fetch_data', tool: 'web', action: 'get', params: { url: 'https://api.test' } })
           .addNode({ id: 'clean_data', tool: 'file', action: 'clean', params: {}, dependsOn: ['fetch_data'] })
           .addNode({ id: 'train_model', tool: 'model', action: 'train', params: {}, dependsOn: ['clean_data'] });

        const order = dag.getTopologicalOrder();
        expect(order).toEqual(['fetch_data', 'clean_data', 'train_model']);

        const levels = dag.getExecutionLevels();
        expect(levels).toEqual([['fetch_data'], ['clean_data'], ['train_model']]);
    });

    test('detects circular dependencies and throws descriptive cycle error', () => {
        const dag = new OdysseyDAG('Cyclic Plan');

        dag.addNode({ id: 'node_a', tool: 'file', action: 'read', dependsOn: ['node_b'] })
           .addNode({ id: 'node_b', tool: 'file', action: 'write', dependsOn: ['node_a'] });

        expect(() => dag.getTopologicalOrder()).toThrow(/cycle detected in dag/i);
    });

    test('partitions independent branches into parallel execution levels', () => {
        const dag = new OdysseyDAG('Parallel Branches');

        dag.addNode({ id: 'root', tool: 'system', action: 'init' })
           .addNode({ id: 'scrape_source_1', tool: 'web', action: 'scrape', dependsOn: ['root'] })
           .addNode({ id: 'scrape_source_2', tool: 'web', action: 'scrape', dependsOn: ['root'] })
           .addNode({ id: 'merge_datasets', tool: 'file', action: 'merge', dependsOn: ['scrape_source_1', 'scrape_source_2'] });

        const levels = dag.getExecutionLevels();
        expect(levels.length).toBe(3);
        expect(levels[0]).toEqual(['root']);
        expect(levels[1].sort()).toEqual(['scrape_source_1', 'scrape_source_2'].sort());
        expect(levels[2]).toEqual(['merge_datasets']);
    });

    test('interpolates state outputs into successor node parameters', async () => {
        const dag = new OdysseyDAG('State Interpolation');

        dag.addNode({
            id: 'lookup_target',
            tool: 'db',
            action: 'query',
            params: { target: 'solana' }
        }).addNode({
            id: 'analyze_token',
            tool: 'quant',
            action: 'analyze',
            params: {
                symbol: '{{lookup_target.output.symbol}}',
                price: '{{lookup_target.output.price}}'
            },
            dependsOn: ['lookup_target']
        });

        const capturedCalls = [];
        const mockExecutor = async (tool, action, params) => {
            capturedCalls.push({ tool, action, params });
            if (action === 'query') {
                return { symbol: 'SOL', price: 185.50 };
            }
            return { analyzed: true };
        };

        const result = await dag.execute({ executor: mockExecutor });
        expect(result.success).toBe(true);
        expect(capturedCalls.length).toBe(2);
        expect(capturedCalls[1].params).toEqual({ symbol: 'SOL', price: 185.5 });
    });

    test('enforces verification gates and triggers reverse rollbacks on failure', async () => {
        const dag = new OdysseyDAG('Gated Rollback Plan');

        dag.addNode({
            id: 'stage_1',
            tool: 'db',
            action: 'create_entry',
            params: { id: 101 },
            rollback: { tool: 'db', action: 'delete_entry', params: { id: 101 } }
        }).addNode({
            id: 'stage_2',
            tool: 'eval',
            action: 'verify_entry',
            dependsOn: ['stage_1'],
            validate: (output) => output.status === 'VALID' // Expected to fail
        });

        const executedRollbacks = [];
        const mockExecutor = async (tool, action, params) => {
            if (action === 'delete_entry') {
                executedRollbacks.push({ tool, action, params });
                return { deleted: true };
            }
            if (action === 'verify_entry') {
                return { status: 'INVALID_CHECKSUM' };
            }
            return { success: true };
        };

        const result = await dag.execute({ executor: mockExecutor });
        expect(result.success).toBe(false);
        expect(result.failedNode.id).toBe('stage_2');
        expect(executedRollbacks.length).toBe(1);
        expect(executedRollbacks[0]).toEqual({
            tool: 'db',
            action: 'delete_entry',
            params: { id: 101 }
        });
    });

    test('fromPrompt decomposes high-level request into a multi-stage dependency DAG', async () => {
        const prompt = 'Refactor core/quant/ClusterTradingSentinel.js to support volume exhaustion and verify syntax with unit tests';
        const dag = await OdysseyDAG.fromPrompt(prompt);

        expect(dag).toBeInstanceOf(OdysseyDAG);
        expect(dag.nodes.size).toBe(4);

        const order = dag.getTopologicalOrder();
        expect(order).toEqual([
            'stage_0_inspect',
            'stage_1_modify',
            'stage_2_verify_syntax',
            'stage_3_unit_tests'
        ]);

        const inspectNode = dag.nodes.get('stage_0_inspect');
        expect(inspectNode.tool).toBe('file');
        expect(inspectNode.action).toBe('read');
        expect(inspectNode.params.filePath).toBe('core/quant/ClusterTradingSentinel.js');

        const modifyNode = dag.nodes.get('stage_1_modify');
        expect(modifyNode.tool).toBe('file');
        expect(modifyNode.action).toBe('replace');
        expect(modifyNode.rollback).toEqual({
            tool: 'file',
            action: 'restore',
            params: { targetFile: 'core/quant/ClusterTradingSentinel.js' }
        });

        const syntaxNode = dag.nodes.get('stage_2_verify_syntax');
        expect(syntaxNode.tool).toBe('shell');
        expect(syntaxNode.params.command).toContain('ClusterTradingSentinel.js');
    });

    test('fromPrompt parses structured JSON DAG returned by LLM brain', async () => {
        const mockBrain = {
            chat: async () => JSON.stringify({
                title: 'Custom Refactor Plan',
                nodes: [
                    { id: 'prep', name: 'Prep env', tool: 'shell', action: 'run', params: { command: 'echo init' }, dependsOn: [] },
                    { id: 'patch', name: 'Apply patch', tool: 'file', action: 'replace', params: { file: 'lib.js' }, dependsOn: ['prep'] }
                ]
            })
        };

        const dag = await OdysseyDAG.fromPrompt(mockBrain, 'Build custom plan');
        expect(dag.title).toBe('Custom Refactor Plan');
        expect(dag.nodes.size).toBe(2);
        expect(dag.getTopologicalOrder()).toEqual(['prep', 'patch']);
    });

    test('executes using toolRegistry and retries failed nodes up to retry limit', async () => {
        const dag = new OdysseyDAG('Retry Test');
        let attempts = 0;

        dag.addNode({
            id: 'unstable_step',
            tool: 'network',
            action: 'fetch',
            retries: 2
        });

        const mockRegistry = {
            network: {
                fetch: async () => {
                    attempts++;
                    if (attempts < 3) throw new Error('Network timeout');
                    return { status: 200, data: 'OK' };
                }
            }
        };

        const result = await dag.execute({ toolRegistry: mockRegistry });
        expect(result.success).toBe(true);
        expect(attempts).toBe(3);
        expect(dag.nodes.get('unstable_step').output).toEqual({ status: 200, data: 'OK' });
    });

    test('executeInSandbox executes in isolated candidate worktree and destroys sandbox on failure', async () => {
        const dag = new OdysseyDAG('Sandboxed Test');
        dag.addNode({
            id: 'write_code',
            tool: 'file',
            action: 'write',
            params: { filePath: 'test.js' }
        }).addNode({
            id: 'verify_gate',
            tool: 'eval',
            action: 'check',
            dependsOn: ['write_code'],
            validate: () => false // Trigger gate failure
        });

        let createdLabel = null;
        let destroyedId = null;
        let executedPaths = [];

        const mockSandboxManager = {
            create: async (label) => {
                createdLabel = label;
                return { id: 'sb-123', dir: 'C:\\tmp\\sandbox-dir' };
            },
            destroy: async (id) => {
                destroyedId = id;
                return true;
            }
        };

        const mockExecutor = async (tool, action, params) => {
            if (params.filePath) executedPaths.push(params.filePath);
            return { status: 'mock_result' };
        };

        const result = await dag.executeInSandbox({
            sandboxManager: mockSandboxManager,
            executor: mockExecutor
        });

        expect(result.success).toBe(false);
        expect(result.sandboxed).toBe(true);
        expect(result.sandboxDestroyed).toBe(true);
        expect(createdLabel).toBe('odyssey_run');
        expect(destroyedId).toBe('sb-123');
        expect(executedPaths[0]).toContain('sandbox-dir');
    });
});
