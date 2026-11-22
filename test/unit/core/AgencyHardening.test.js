import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ToolCreator } from '../../../core/ToolCreator.js';
import { ToolRegistry } from '../../../tools/ToolRegistry.js';
import { OdysseyPlanner } from '../../../core/OdysseyPlanner.js';
import { CognitiveKernel } from '../../../core/CognitiveKernel.js';

function makeTempDir(prefix) {
    return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

describe('Phase 4 Agency Hardening — ToolCreator Sandbox & OdysseyPlanner/OdysseyDAG', () => {
    const tempDirs = [];

    afterEach(() => {
        while (tempDirs.length > 0) {
            const dir = tempDirs.pop();
            try {
                fs.rmSync(dir, { recursive: true, force: true });
            } catch { /* best-effort cleanup */ }
        }
    });

    describe('ToolCreator isolated verification & reloadSaved', () => {
        test('1. accepts valid ESM tool via create() + verifyToolFile() and reloads cleanly into fresh registry', async () => {
            const toolsDir = makeTempDir('max-tool-valid-');
            tempDirs.push(toolsDir);

            const validSource = [
                'export const StringEchoTool = {',
                "    name: 'string_echo',",
                "    description: 'Echoes and uppercases text safely.',",
                '    actions: {',
                '        async upper({ text = "" }) {',
                '            return { success: true, result: String(text).toUpperCase() };',
                '        }',
                '    }',
                '};'
            ].join('\n');

            const mockBrain = {
                _ready: true,
                think: async () => ({ text: '```js\n' + validSource + '\n```' })
            };
            const registry = new ToolRegistry();
            const creator = new ToolCreator(mockBrain, registry, toolsDir);

            const created = await creator.create('Create a safe text uppercaser tool');
            expect(created.name).toBe('string_echo');
            expect(created.verification.ok).toBe(true);
            expect(created.verification.stages).toEqual({
                safety: 'pass',
                syntax: 'pass',
                staticAnalysis: 'pass',
                sandboxWorker: 'pass'
            });
            expect(registry.has('string_echo')).toBe(true);

            const execOut = await registry.execute('string_echo', 'upper', { text: 'sovereign' });
            expect(execOut).toEqual({ success: true, result: 'SOVEREIGN' });

            // Fresh registry should reload verified tool from disk cleanly
            const freshRegistry = new ToolRegistry();
            const freshCreator = new ToolCreator(mockBrain, freshRegistry, toolsDir);
            const reloaded = await freshCreator.reloadSaved();
            expect(reloaded.loaded).toBe(1);
            expect(reloaded.skipped).toEqual([]);
            expect(reloaded.tools).toEqual(['string_echo']);
            expect(freshRegistry.has('string_echo')).toBe(true);
        }, 15000);

        test('2. rejects syntax errors via verifyToolFile() and create() removes rejected file from disk', async () => {
            const toolsDir = makeTempDir('max-tool-syntax-');
            tempDirs.push(toolsDir);

            const brokenSyntax = [
                'export const BrokenSyntaxTool = {',
                "    name: 'broken_syntax',",
                "    description: 'Has syntax error',",
                '    actions: {',
                '        async run() { const x = ; return { success: true, result: x }; }',
                '    }',
                '};'
            ].join('\n');

            const rawFile = path.join(toolsDir, 'direct_syntax.js');
            fs.writeFileSync(rawFile, brokenSyntax, 'utf8');

            const registry = new ToolRegistry();
            const creator = new ToolCreator(
                { _ready: true, think: async () => ({ text: '```js\n' + brokenSyntax + '\n```' }) },
                registry,
                toolsDir
            );

            const directCheck = await creator.verifyToolFile(rawFile);
            expect(directCheck.ok).toBe(false);
            expect(directCheck.stage).toBe('syntax');

            fs.unlinkSync(rawFile);

            await expect(creator.create('Broken syntax tool')).rejects.toThrow(/verification failed \(syntax\)/i);
            expect(fs.readdirSync(toolsDir)).toEqual([]);
            expect(registry.has('broken_syntax')).toBe(false);
        }, 15000);

        test('3. rejects ESLint no-undef defect via verifyToolFile() / create() and deletes file from disk', async () => {
            const toolsDir = makeTempDir('max-tool-undef-');
            tempDirs.push(toolsDir);

            const undefCode = [
                'export const UndefDefectTool = {',
                "    name: 'undef_defect',",
                "    description: 'Uses undeclared identifier',",
                '    actions: {',
                '        async run() {',
                '            return { success: true, result: undeclaredVar };',
                '        }',
                '    }',
                '};'
            ].join('\n');

            const mockBrain = {
                _ready: true,
                think: async () => ({ text: '```js\n' + undefCode + '\n```' })
            };
            const registry = new ToolRegistry();
            const creator = new ToolCreator(mockBrain, registry, toolsDir);

            await expect(creator.create('Tool with undeclared var')).rejects.toThrow(/verification failed \(static_analysis\)/i);
            expect(fs.readdirSync(toolsDir)).toEqual([]);
            expect(registry.has('undef_defect')).toBe(false);
        }, 15000);

        test('4. rejects invalid export contract in isolated worker (missing/non-function actions)', async () => {
            const toolsDir = makeTempDir('max-tool-contract-');
            tempDirs.push(toolsDir);

            const creator = new ToolCreator({ _ready: true }, new ToolRegistry(), toolsDir);

            const nonFnFile = path.join(toolsDir, 'BadActionsTool.js');
            fs.writeFileSync(nonFnFile, [
                'export const BadActionsTool = {',
                "    name: 'bad_actions',",
                "    description: 'Action is not a function',",
                '    actions: { broken: 123 }',
                '};'
            ].join('\n'), 'utf8');

            const resNonFn = await creator.verifyToolFile(nonFnFile, 'BadActionsTool');
            expect(resNonFn.ok).toBe(false);
            expect(resNonFn.stage).toBe('sandbox_worker');
            expect(resNonFn.error).toMatch(/non-function action/i);

            const missingExportFile = path.join(toolsDir, 'EmptyActionsTool.js');
            fs.writeFileSync(missingExportFile, [
                'export const EmptyActionsTool = {',
                "    name: 'empty_actions',",
                "    description: 'Has zero actions',",
                '    actions: {}',
                '};'
            ].join('\n'), 'utf8');

            const resEmpty = await creator.verifyToolFile(missingExportFile, 'EmptyActionsTool');
            expect(resEmpty.ok).toBe(false);
            expect(resEmpty.stage).toBe('sandbox_worker');
            expect(resEmpty.error).toMatch(/at least one action/i);
        }, 15000);

        test('5. rejects import-time infinite loop via child-process timeout without hanging Jest and cleans up file', async () => {
            const toolsDir = makeTempDir('max-tool-hang-');
            tempDirs.push(toolsDir);

            const hangCode = [
                'const _hang = (() => { while (true) {} })();',
                'export const HangImportTool = {',
                "    name: 'hang_import',",
                "    description: 'Hangs at module import time',",
                '    actions: {',
                '        async run() { return { success: true, result: _hang }; }',
                '    }',
                '};'
            ].join('\n');

            const mockBrain = {
                _ready: true,
                think: async () => ({ text: '```js\n' + hangCode + '\n```' })
            };
            const registry = new ToolRegistry();
            const creator = new ToolCreator(mockBrain, registry, toolsDir);

            await expect(
                creator.create('Tool that hangs on import', '', { verifyTimeoutMs: 1200 })
            ).rejects.toThrow(/verification failed \(sandbox_timeout\)/i);

            expect(fs.readdirSync(toolsDir)).toEqual([]);
            expect(registry.has('hang_import')).toBe(false);
        }, 15000);

        test('6. reloadSaved() skips corrupted/empty/commented-out tools while still loading valid tools', async () => {
            const toolsDir = makeTempDir('max-tool-reload-');
            tempDirs.push(toolsDir);

            fs.writeFileSync(path.join(toolsDir, '01_commented.js'), '// export const FakeTool = {};\n', 'utf8');
            fs.writeFileSync(path.join(toolsDir, '02_broken_syntax.js'), 'export const Broken = { name: ; };\n', 'utf8');
            fs.writeFileSync(path.join(toolsDir, '03_undef.js'), [
                'export const UndefTool = {',
                "    name: 'undef_tool',",
                "    description: 'Bad reference',",
                '    actions: { async run() { return missingGlobalRef; } }',
                '};'
            ].join('\n'), 'utf8');
            fs.writeFileSync(path.join(toolsDir, '04_valid_ping.js'), [
                'export const PingCheckTool = {',
                "    name: 'ping_check',",
                "    description: 'Returns pong cleanly',",
                '    actions: { async pong() { return { success: true, result: "pong" }; } }',
                '};'
            ].join('\n'), 'utf8');

            const registry = new ToolRegistry();
            const creator = new ToolCreator({ _ready: true }, registry, toolsDir);

            const summary = await creator.reloadSaved({ timeoutMs: 4000 });
            expect(summary.loaded).toBe(1);
            expect(summary.tools).toEqual(['ping_check']);
            expect(summary.skipped.map(s => s.file).sort()).toEqual([
                '01_commented.js',
                '02_broken_syntax.js',
                '03_undef.js'
            ]);
            expect(registry.has('ping_check')).toBe(true);
            expect(registry.has('undef_tool')).toBe(false);
        }, 15000);
    });

    describe('OdysseyPlanner & CognitiveKernel agency hardening', () => {
        test('7. getNextNodes() guards against dangling/missing e.from edge IDs without throwing TypeError', () => {
            const plannerDir = makeTempDir('max-odyssey-next-');
            tempDirs.push(plannerDir);
            const storagePath = path.join(plannerDir, 'odyssey_maps.json');

            const planner = new OdysseyPlanner({}, { storagePath });
            planner.maps.set('proj-dangling', {
                projectId: 'proj-dangling',
                title: 'Dangling Edge Resilience',
                status: 'active',
                nodes: [
                    { id: 'n_ready', label: 'Ready sibling', status: 'pending' },
                    { id: 'n_blocked', label: 'Needs deleted node', status: 'pending' }
                ],
                edges: [
                    { from: 'deleted-nonexistent-node', to: 'n_blocked' }
                ]
            });

            const next = planner.getNextNodes('proj-dangling');
            expect(next.map(n => n.id)).toEqual(['n_ready']);
        });

        test('8. planAndExecute() executes a multi-level DAG, propagates state, completes milestones & persists', async () => {
            const plannerDir = makeTempDir('max-odyssey-exec-');
            tempDirs.push(plannerDir);
            const storagePath = path.join(plannerDir, 'odyssey_maps.json');

            const maxMock = {
                tools: { execute: async () => ({ branch: 'max/dev' }) }
            };
            const planner = new OdysseyPlanner(maxMock, { storagePath });
            const executionLog = [];

            const res = await planner.planAndExecute(
                {
                    projectId: 'proj-multi',
                    title: 'Multi-Level Ship',
                    nodes: [
                        { id: 'm1', label: 'Bootstrap', tool: 'stage', action: 'run', params: { val: 'boot' } },
                        { id: 'm2a', label: 'Branch A', tool: 'stage', action: 'run', params: { dep: '{{m1.output.tag}}' } },
                        { id: 'm2b', label: 'Branch B', tool: 'stage', action: 'run', params: { dep: '{{m1.output.tag}}' } },
                        { id: 'm3', label: 'Merge', tool: 'stage', action: 'run', params: { a: '{{m2a.output.tag}}', b: '{{m2b.output.tag}}' } }
                    ],
                    edges: [
                        { from: 'm1', to: 'm2a' },
                        { from: 'm1', to: 'm2b' },
                        { from: 'm2a', to: 'm3' },
                        { from: 'm2b', to: 'm3' }
                    ]
                },
                {
                    executor: async (tool, action, params) => {
                        executionLog.push({ tool, action, params });
                        if (params.a && params.b) {
                            return { success: true, tag: `${params.a}+${params.b}` };
                        }
                        if (params.dep) {
                            return { success: true, tag: `${params.dep}:${executionLog.length}` };
                        }
                        return { success: true, tag: params.val };
                    }
                }
            );

            expect(res.ok).toBe(true);
            expect(res.status).toBe('done');
            expect(res.completedNodes).toEqual(['m1', 'm2a', 'm2b', 'm3']);
            expect(res.failedNode).toBeNull();
            expect(res.dagResult.executedCount).toBe(4);
            expect(executionLog[3].params.a).toMatch(/^boot:/);
            expect(executionLog[3].params.b).toMatch(/^boot:/);

            const savedMap = planner.maps.get('proj-multi');
            expect(savedMap.status).toBe('done');
            expect(savedMap.nodes.every(n => n.status === 'completed')).toBe(true);
            expect(fs.existsSync(storagePath)).toBe(true);

            // Checkpoints saved inside plannerDir/checkpoints, not repo .max/
            expect(fs.existsSync(path.join(plannerDir, 'checkpoints', 'proj-multi_m3.json'))).toBe(true);

            // Reload into fresh instance verifies persistence
            const reloaded = new OdysseyPlanner(maxMock, { storagePath });
            await reloaded.initialize();
            expect(reloaded.maps.get('proj-multi')?.status).toBe('done');
        });

        test('9. planAndExecute() triggers reverse atomic rollback on failure and does not mark rolled-back nodes completed', async () => {
            const plannerDir = makeTempDir('max-odyssey-rollback-');
            tempDirs.push(plannerDir);
            const storagePath = path.join(plannerDir, 'odyssey_maps.json');

            const planner = new OdysseyPlanner({}, { storagePath });
            const rollbackCalls = [];

            const res = await planner.planAndExecute(
                {
                    projectId: 'proj-rb',
                    title: 'Rollback Guard',
                    nodes: [
                        {
                            id: 'step1',
                            label: 'Write temp state',
                            tool: 'state',
                            action: 'apply',
                            rollback: { tool: 'state', action: 'undo', params: { target: 'step1' } }
                        },
                        {
                            id: 'step2',
                            label: 'Failing deploy',
                            tool: 'deploy',
                            action: 'push'
                        }
                    ],
                    edges: [{ from: 'step1', to: 'step2' }]
                },
                {
                    executor: async (tool, action, params) => {
                        if (action === 'undo') {
                            rollbackCalls.push(params.target);
                            return { success: true };
                        }
                        if (tool === 'deploy') {
                            throw new Error('Remote gate rejected artifact');
                        }
                        return { success: true, applied: true };
                    }
                }
            );

            expect(res.ok).toBe(false);
            expect(res.rolledBack).toBe(true);
            expect(res.status).toBe('failed');
            expect(res.failedNode).toEqual({
                id: 'step2',
                error: 'Remote gate rejected artifact'
            });
            expect(res.completedNodes).toEqual([]);
            expect(rollbackCalls).toEqual(['step1']);

            const map = planner.maps.get('proj-rb');
            expect(map.nodes.find(n => n.id === 'step1').status).toBe('pending');
            expect(map.nodes.find(n => n.id === 'step2').attempts).toBe(1);
        });

        test('10. planAndExecute() cleanly detects and rejects cyclic graphs', async () => {
            const plannerDir = makeTempDir('max-odyssey-cycle-');
            tempDirs.push(plannerDir);
            const storagePath = path.join(plannerDir, 'odyssey_maps.json');

            const planner = new OdysseyPlanner({}, { storagePath });
            const res = await planner.planAndExecute(
                {
                    projectId: 'proj-cycle',
                    title: 'Cyclic Plan',
                    nodes: [
                        { id: 'a', label: 'Node A', tool: 'noop', action: 'run' },
                        { id: 'b', label: 'Node B', tool: 'noop', action: 'run' }
                    ],
                    edges: [
                        { from: 'a', to: 'b' },
                        { from: 'b', to: 'a' }
                    ]
                },
                { executor: async () => ({ success: true }) }
            );

            expect(res.ok).toBe(false);
            expect(res.status).toBe('failed');
            expect(res.error).toMatch(/cycle/i);
        });

        test('11. CognitiveKernel.planWithOdyssey() delegates end-to-end to OdysseyPlanner.planAndExecute()', async () => {
            const plannerDir = makeTempDir('max-odyssey-kernel-');
            tempDirs.push(plannerDir);
            const storagePath = path.join(plannerDir, 'odyssey_maps.json');

            const maxStub = {
                brain: {
                    think: async (prompt) => ({ text: `Brain executed: ${prompt.slice(0, 40)}` })
                },
                tools: { execute: async () => ({ branch: 'max/dev' }) }
            };
            const planner = new OdysseyPlanner(maxStub, { storagePath });
            maxStub.odyssey = planner;

            const kernel = new CognitiveKernel(maxStub);
            const res = await kernel.planWithOdyssey('Verify cognitive kernel integration', {
                projectId: 'proj-kernel',
                nodes: [
                    { id: 'design', label: 'Design', task: 'Draft spec' },
                    { id: 'verify', label: 'Verify', task: 'Confirm spec', dependsOn: ['design'] }
                ]
            });

            expect(res.ok).toBe(true);
            expect(res.status).toBe('done');
            expect(res.completedNodes).toEqual(['design', 'verify']);
            expect(planner.maps.get('proj-kernel')?.status).toBe('done');
        });
    });
});
