import { SelfEditor } from '../../../core/SelfEditor.js';
import { jest } from '@jest/globals';

describe('SelfEditor Unit Tests', () => {
    let editor;

    beforeEach(() => {
        editor = new SelfEditor();
    });

    describe('manual diff generator', () => {
        it('should generate clean unified-diff hunks with 3 context lines', async () => {
            const originalCode = [
                'line 1',
                'line 2',
                'line 3',
                'line 4',
                'line 5',
                'line 6',
                'line 7',
                'line 8',
                'line 9',
                'line 10'
            ].join('\n');

            const modifiedCode = [
                'line 1',
                'line 2',
                'line 3',
                'line 4',
                'line 5 changed',
                'line 6',
                'line 7',
                'line 8',
                'line 9',
                'line 10'
            ].join('\n');

            // Mock readSource
            jest.spyOn(editor, 'readSource').mockResolvedValue({ code: originalCode });
            editor._staged.set('test_file.js', { newCode: modifiedCode });

            try {
                const result = await editor.diff('test_file.js');
                expect(result.changes).toBe(1);
                expect(result.diff).toContain('@@ -2,7 +2,7 @@');
                expect(result.diff).toContain('- line 5');
                expect(result.diff).toContain('+ line 5 changed');

                // Check context bounds (context lines = 3, so index 4 changed, context includes lines 2, 3, 4 and 6, 7, 8. Lines 1 and 9, 10 should not be in context!)
                const diffLines = result.diff.split('\n');
                expect(diffLines).not.toContain(' line 1');
                expect(diffLines).not.toContain(' line 9');
                expect(diffLines).not.toContain(' line 10');
            } catch (error) {
                throw error;
            }
        });
    });

    describe('windowed surgical editor (4GB VRAM safety)', () => {
        it('extracts a ~110-line window around the target method in a 600-line file', () => {
            const lines = [];
            lines.push("import fs from 'fs';");
            for (let i = 2; i <= 600; i++) {
                if (i === 350) {
                    lines.push('    async computeQuantumDivergence(candles) {');
                } else if (i === 351) {
                    lines.push('        const rsi = candles.length;');
                } else if (i === 352) {
                    lines.push('        return rsi;');
                } else if (i === 353) {
                    lines.push('    }');
                } else {
                    lines.push(`    // filler line ${i}`);
                }
            }
            const bigCode = lines.join('\n');
            const win = editor.extractTargetWindow(bigCode, 'In computeQuantumDivergence, guard against empty candles array');

            expect(win.isFullFile).toBe(false);
            expect(win.totalLines).toBe(600);
            expect(win.startLine).toBeLessThanOrEqual(350);
            expect(win.endLine).toBeGreaterThanOrEqual(353);
            expect(win.windowCode).toContain('async computeQuantumDivergence(candles)');
            expect(win.windowCode.split('\n').length).toBeLessThanOrEqual(115);
            expect(win.importsContext).toContain("import fs from 'fs';");
        });

        it('applies surgical spec even with 7B indentation drift', () => {
            const source = [
                'export class Foo {',
                '    async runTask(x) {',
                '        const y = x + 1;',
                '        return y;',
                '    }',
                '}'
            ].join('\n');

            // Target has different leading indentation than source
            const spec = {
                mode: 'replace',
                target: 'async runTask(x) {\n  const y = x + 1;\n  return y;\n}',
                content: '    async runTask(x) {\n        const y = (x || 0) + 1;\n        return y;\n    }'
            };

            const patched = editor._applySurgicalSpec(source, spec);
            expect(patched).toContain('const y = (x || 0) + 1;');
            expect(patched).toContain('export class Foo {');
        });

        it('refuses full-file regeneration fallback on files > 150 lines to prevent truncation', async () => {
            const bigFile = Array.from({ length: 220 }, (_, i) => `const line_${i} = ${i};`).join('\n');
            jest.spyOn(editor, 'readSource').mockResolvedValue({ path: 'core/BigFile.js', code: bigFile, lines: 220 });

            const badBrain = {
                think: jest.fn(async () => ({ text: 'not valid json at all' }))
            };

            await expect(editor.proposeEdit('core/BigFile.js', 'Update line_100', badBrain))
                .rejects.toThrow(/full-file regeneration is disabled on files >150 lines/i);
        });
    });
});
