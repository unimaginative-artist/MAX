import { OdysseyDAG } from '../../../core/OdysseyDAG.js';

describe('OdysseyMultiFileDAG (Component 3)', () => {
    test('decomposes multi-file prompts into parallel per-file inspect/modify/verify levels capped at 5 files', async () => {
        const prompt = 'Refactor core/Alpha.js, core/Beta.js, core/Gamma.js, core/Delta.js, core/Epsilon.js, and core/Zeta.js and run tests';
        const dag = await OdysseyDAG.fromPrompt(prompt);

        const levels = dag.getExecutionLevels();
        // Level 0: 5 inspect nodes
        // Level 1: 5 modify nodes
        // Level 2: 5 verify nodes
        // Level 3: 1 unit test node
        expect(levels.length).toBe(4);
        expect(levels[0].sort()).toEqual([
            'stage_0_inspect_0',
            'stage_0_inspect_1',
            'stage_0_inspect_2',
            'stage_0_inspect_3',
            'stage_0_inspect_4'
        ]);
        expect(levels[1].sort()).toEqual([
            'stage_1_modify_0',
            'stage_1_modify_1',
            'stage_1_modify_2',
            'stage_1_modify_3',
            'stage_1_modify_4'
        ]);
        expect(levels[2].sort()).toEqual([
            'stage_2_verify_syntax_0',
            'stage_2_verify_syntax_1',
            'stage_2_verify_syntax_2',
            'stage_2_verify_syntax_3',
            'stage_2_verify_syntax_4'
        ]);
        expect(levels[3]).toEqual(['stage_3_unit_tests']);
    });

    test('triggers per-file rollback for modified files when verification fails in multi-file DAG', async () => {
        const prompt = 'Update core/One.js and core/Two.js and verify';
        const dag = await OdysseyDAG.fromPrompt(prompt);

        const rollbacks = [];
        const mockExecutor = async (tool, action, params) => {
            if (tool === 'file' && action === 'read') {
                return `contents of ${params.filePath}`;
            }
            if (tool === 'file' && action === 'replace') {
                return { modified: params.targetFile };
            }
            if (tool === 'file' && action === 'restore') {
                rollbacks.push(params.targetFile);
                return { restored: true };
            }
            if (tool === 'shell' && action === 'run') {
                if (params.command.includes('core/Two.js')) {
                    return { exitCode: 1, stderr: 'SyntaxError: Unexpected token' };
                }
                return { exitCode: 0 };
            }
            return { ok: true };
        };

        const result = await dag.execute({ executor: mockExecutor });
        expect(result.success).toBe(false);
        expect(rollbacks.sort()).toEqual(['core/One.js', 'core/Two.js']);
    });
});
