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
});
