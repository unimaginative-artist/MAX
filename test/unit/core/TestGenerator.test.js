import fs from 'fs';
import os from 'os';
import path from 'path';
import { TestGenerator } from '../../../core/TestGenerator.js';
import { SelfImprovementEngine } from '../../../core/SelfImprovementEngine.js';

describe('Phase 2: TestGenerator & Autonomous Test-Synthesis RSI', () => {
    let tmpDir;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-testgen-'));
    });

    afterEach(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('resolveTestPath mirrors target files into test/unit/ and rejects path traversal', () => {
        const lab = new TestGenerator({}, { rootDir: tmpDir });
        const resolved = lab.resolveTestPath('core/utils/MathHelper.js');

        expect(resolved.relTarget).toBe('core/utils/MathHelper.js');
        expect(resolved.relTestPath).toBe('test/unit/core/utils/MathHelper.test.js');
        expect(resolved.importPath).toBe('../../../../core/utils/MathHelper.js');

        expect(() => lab.resolveTestPath('../outside.js')).toThrow(/traversal/i);
    });

    test('synthesizeAndVerifyTest skips overwriting existing tests unless overwrite=true', async () => {
        const srcFile = path.join(tmpDir, 'core', 'Alpha.js');
        const existingTest = path.join(tmpDir, 'test', 'unit', 'core', 'Alpha.test.js');
        fs.mkdirSync(path.dirname(srcFile), { recursive: true });
        fs.mkdirSync(path.dirname(existingTest), { recursive: true });
        fs.writeFileSync(srcFile, 'export const a = 1;\n', 'utf8');
        fs.writeFileSync(existingTest, '// keep me\n', 'utf8');

        let brainCalled = false;
        const lab = new TestGenerator(
            { brain: { _ready: true, think: async () => { brainCalled = true; return { text: '' }; } } },
            { rootDir: tmpDir }
        );

        const res = await lab.synthesizeAndVerifyTest('core/Alpha.js');
        expect(res.success).toBe(true);
        expect(res.existing).toBe(true);
        expect(brainCalled).toBe(false);
        expect(fs.readFileSync(existingTest, 'utf8')).toBe('// keep me\n');
    });

    test('synthesizeAndVerifyTest recovers on retry from static analysis error and runs real Jest verification', async () => {
        const srcDir = path.join(process.cwd(), 'scratch', `tg_${Date.now()}`);
        fs.mkdirSync(srcDir, { recursive: true });
        const targetRel = path.relative(process.cwd(), path.join(srcDir, 'Adder.js')).replace(/\\/g, '/');
        fs.writeFileSync(path.join(srcDir, 'Adder.js'), 'export function add(a, b) { return a + b; }\n', 'utf8');

        let calls = 0;
        let seenFeedback = '';
        const lab = new TestGenerator({
            brain: {
                _ready: true,
                think: async (prompt) => {
                    calls++;
                    const importMatch = prompt.match(/EXACT IMPORT PATH TO USE:\s*(\S+)/);
                    const imp = importMatch ? importMatch[1] : '';
                    if (calls === 1) {
                        return {
                            text: `import { add } from '${imp}';\ntest('bad', () => { expect(undeclaredSym).toBe(3); });\n`
                        };
                    }
                    seenFeedback = prompt;
                    return {
                        text: [
                            '```javascript',
                            `import { add } from '${imp}';`,
                            "describe('Adder', () => {",
                            "    test('adds numbers cleanly', () => {",
                            '        expect(add(2, 3)).toBe(5);',
                            '    });',
                            '});',
                            '```'
                        ].join('\n')
                    };
                }
            }
        });

        try {
            const res = await lab.synthesizeAndVerifyTest(targetRel, { maxRetries: 2 });
            expect(calls).toBe(2);
            expect(seenFeedback).toContain('no-undef');
            expect(res.success).toBe(true);
            expect(res.created).toBe(true);
            expect(res.attempts).toBe(2);
            expect(fs.existsSync(res.testPath)).toBe(true);
        } finally {
            fs.rmSync(path.join(process.cwd(), 'test', 'unit', 'scratch'), { recursive: true, force: true });
            fs.rmSync(srcDir, { recursive: true, force: true });
        }
    }, 30000);

    test('synthesizeAndVerifyTest removes broken generated test file when all retries fail', async () => {
        const srcFile = path.join(tmpDir, 'core', 'BrokenTarget.js');
        fs.mkdirSync(path.dirname(srcFile), { recursive: true });
        fs.writeFileSync(srcFile, 'export const ok = true;\n', 'utf8');

        const lab = new TestGenerator(
            {
                brain: {
                    _ready: true,
                    think: async () => ({ text: 'export const x = ; // syntax error' })
                }
            },
            { rootDir: tmpDir }
        );

        const res = await lab.synthesizeAndVerifyTest('core/BrokenTarget.js', { maxRetries: 2 });
        expect(res.success).toBe(false);
        expect(res.stage).toBe('syntax');
        expect(fs.existsSync(path.join(tmpDir, res.testFile))).toBe(false);
    });

    test('SelfImprovementEngine._generateProposal invokes max.lab.synthesizeAndVerifyTest when synthesizeTest=true on untested file', async () => {
        let synthCalledWith = null;
        let emittedEvent = null;
        const proposalsFile = path.join(tmpDir, 'pending.json');

        const fakeMax = {
            config: { proposalsFile },
            brain: { _ready: true },
            lab: {
                synthesizeAndVerifyTest: async (file, opts) => {
                    synthCalledWith = { file, opts };
                    return { success: true, created: true, existing: false, attempts: 1, testFile: 'test/unit/core/Unlisted.test.js' };
                }
            },
            selfEditor: {
                findUnitTest: () => null,
                readSource: async () => ({ code: 'export function ping() { return 1; }\n' }),
                proposeEdit: async () => 'export function ping() { return 2; }\n',
                stage: async () => {},
                validate: async () => ({ ok: true, testFile: 'test/unit/core/Unlisted.test.js', testPassed: true, durationMs: 25 }),
                diff: async () => ({ diff: '-return 1;\n+return 2;', changes: 1, addedLines: 1 }),
                extractTargetWindow: () => ({ startLine: 1, endLine: 1 })
            },
            heartbeat: { emit: () => {} }
        };

        const engine = new SelfImprovementEngine(fakeMax);
        engine.on('test_synthesized', (ev) => { emittedEvent = ev; });

        const prop = await engine._generateProposal(
            'core/Unlisted.js',
            'Return 2 from ping()',
            'test weakness',
            'test rationale',
            'api',
            0.8,
            { synthesizeTest: true }
        );

        expect(synthCalledWith?.file).toBe('core/Unlisted.js');
        expect(emittedEvent).toEqual({ file: 'core/Unlisted.js', testFile: 'test/unit/core/Unlisted.test.js', attempts: 1 });
        expect(prop?.testPassed).toBe(true);
    });

    test('_normalizeJest30Matchers upgrades removed Jest 29 aliases to Jest 30 equivalents', () => {
        const lab = new TestGenerator({});
        const legacy = [
            "expect(() => fail()).toThrowError('boom');",
            'expect(fn).toBeCalled();',
            'expect(fn).toBeCalledTimes(2);',
            'expect(fn).toBeCalledWith(1, 2);',
            'expect(fn).lastCalledWith(3);',
            'expect(fn).toReturn();',
            'expect(fn).toReturnWith(42);'
        ].join('\n');

        const normalized = lab._normalizeJest30Matchers(legacy);
        expect(normalized).toContain(".toThrow('boom')");
        expect(normalized).toContain('.toHaveBeenCalled()');
        expect(normalized).toContain('.toHaveBeenCalledTimes(2)');
        expect(normalized).toContain('.toHaveBeenCalledWith(1, 2)');
        expect(normalized).toContain('.toHaveBeenLastCalledWith(3)');
        expect(normalized).toContain('.toHaveReturned()');
        expect(normalized).toContain('.toHaveReturnedWith(42)');
    });
});
