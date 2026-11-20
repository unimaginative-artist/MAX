import fs from 'fs';
import os from 'os';
import path from 'path';
import { SelfEditor } from '../../../core/SelfEditor.js';
import { SelfImprovementEngine, IMMUTABLE_FILES } from '../../../core/SelfImprovementEngine.js';
import { Brain } from '../../../core/Brain.js';

describe('Level 89.0 Anti-Neutering Shield & Brain Auto-Heal', () => {
    describe('SelfEditor.validateStaticAnalysis (ESLint no-undef gate)', () => {
        test('rejects out-of-scope variable references (HeavyWorker failure pattern) and passes valid ESM', async () => {
            const editor = new SelfEditor();
            const brokenCode = [
                "import path from 'path';",
                'export function scan(entries, dir) {',
                '    for (const entry of entries) {',
                '        if (entry.isFile) {',
                '            const fullPath = path.resolve(dir, entry.name);',
                '            return fullPath;',
                '        } else if (entry.isDir) {',
                '            return fullPath;',
                '        }',
                '    }',
                '}'
            ].join('\n');

            const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-sa-'));
            try {
                const tmpFile = path.join(tmpDir, 'HeavyWorker.js');
                fs.writeFileSync(tmpFile, brokenCode, 'utf8');
                editor._staged.set('core/HeavyWorker.js', { stagePath: tmpFile, newCode: brokenCode });
                const badRes = await editor.validate('core/HeavyWorker.js', { runUnitTests: false });
                expect(badRes.ok).toBe(false);
                expect(badRes.stage).toBe('static_analysis');
                expect(badRes.error).toContain('fullPath');
                expect(badRes.error).toContain('no-undef');
            } finally {
                fs.rmSync(tmpDir, { recursive: true, force: true });
            }

            const cleanCode = [
                "import path from 'path';",
                'export function scan(entries, dir) {',
                '    for (const entry of entries) {',
                '        const fullPath = path.resolve(dir, entry.name);',
                '        if (entry.isFile || entry.isDir) return fullPath;',
                '    }',
                '    return null;',
                '}'
            ].join('\n');

            editor._staged.set('core/HeavyWorker.js', { newCode: cleanCode });
            const okRes = await editor.validateStaticAnalysis('core/HeavyWorker.js');
            expect(okRes.ok).toBe(true);
            expect(okRes.errors).toEqual([]);
        });

        test('supports CommonJS globals for .cjs files', async () => {
            const editor = new SelfEditor();
            editor._staged.set('scripts/helper.cjs', {
                newCode: "const path = require('path');\nmodule.exports = path.join(__dirname, 'x');\n"
            });
            const res = await editor.validateStaticAnalysis('scripts/helper.cjs');
            expect(res.ok).toBe(true);
        });
    });

    describe('SelfImprovementEngine Anti-Neutering Layers', () => {
        let tmpDir;
        let engine;

        beforeEach(() => {
            tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-shield-'));
            engine = new SelfImprovementEngine({
                config: { proposalsFile: path.join(tmpDir, 'pending.json') }
            });
        });

        afterEach(() => {
            fs.rmSync(tmpDir, { recursive: true, force: true });
        });

        test('blocks modification of IMMUTABLE_FILES', () => {
            expect(IMMUTABLE_FILES.has('core/SelfImprovementEngine.js')).toBe(true);
            const res = engine.checkLobotomy('core/SelfImprovementEngine.js', 'export class SelfImprovementEngine {}');
            expect(res.safe).toBe(false);
            expect(res.error).toMatch(/immutable/i);

            const res2 = engine.checkLobotomy('core/SecurityCouncil.js', 'export const ok = true;');
            expect(res2.safe).toBe(false);
            expect(res2.error).toMatch(/immutable/i);
        });

        test('blocks >15% truncation, dropped exports, and placeholder stub injection', () => {
            const origLines = [
                'export class SampleService {',
                '    run() { return 1; }',
                '}',
                'export function helperFn() { return 2; }',
                ...Array.from({ length: 24 }, (_, i) => `const k${i} = ${i};`)
            ].join('\n');

            // 1. >15% truncation
            const truncated = [
                'export class SampleService { run() { return 1; } }',
                'export function helperFn() { return 2; }',
                ...Array.from({ length: 8 }, (_, i) => `const k${i} = ${i};`)
            ].join('\n');
            const truncRes = engine.checkLobotomy('core/SampleService.js', truncated, origLines);
            expect(truncRes.safe).toBe(false);
            expect(truncRes.error).toMatch(/truncation/i);

            // 2. Dropped export
            const missingExport = origLines.replace('export function helperFn()', 'function helperFn()');
            const expRes = engine.checkLobotomy('core/SampleService.js', missingExport, origLines);
            expect(expRes.safe).toBe(false);
            expect(expRes.error).toMatch(/export drop/i);

            // 3. Placeholder stub injection
            const stubbed = origLines + '\n// ... existing implementation ...\n';
            const stubRes = engine.checkLobotomy('core/SampleService.js', stubbed, origLines);
            expect(stubRes.safe).toBe(false);
            expect(stubRes.error).toMatch(/stub\/placeholder/i);

            // 4. Clean small improvement passes
            const safeEdit = origLines + '\nconst extra = true;\n';
            expect(engine.checkLobotomy('core/SampleService.js', safeEdit, origLines).safe).toBe(true);
        });

        test('refuses autonomous auto-apply without unit test proof and enforces circuit breakers', async () => {
            const untested = await engine.evaluateProposalAutonomously({
                file: 'core/SampleService.js',
                testPassed: false
            });
            expect(untested.approved).toBe(false);
            expect(untested.unavailable).toBe(true);
            expect(untested.reason).toMatch(/unit test proof required/i);

            // Consecutive revert breaker (>= 2)
            engine.stats.reverted = 2;
            const trippedRevert = await engine.evaluateProposalAutonomously({
                file: 'core/SampleService.js',
                testPassed: true
            });
            expect(trippedRevert.approved).toBe(false);
            expect(trippedRevert.unavailable).toBe(true);
            expect(trippedRevert.approver).toBe('RSI Circuit Breaker');

            // Daily auto-apply cap breaker
            engine.stats.reverted = 0;
            const prevCap = process.env.MAX_DAILY_AUTO_RSI_CAP;
            process.env.MAX_DAILY_AUTO_RSI_CAP = '2';
            try {
                engine._recordAutoApplyTimestamp();
                engine._recordAutoApplyTimestamp();
                const trippedCap = await engine.evaluateProposalAutonomously({
                    file: 'core/SampleService.js',
                    testPassed: true
                });
                expect(trippedCap.approved).toBe(false);
                expect(trippedCap.unavailable).toBe(true);
                expect(trippedCap.reason).toMatch(/daily autonomous self-apply cap/i);
            } finally {
                if (prevCap === undefined) delete process.env.MAX_DAILY_AUTO_RSI_CAP;
                else process.env.MAX_DAILY_AUTO_RSI_CAP = prevCap;
            }
        });
    });

    describe('Brain._tryPromoteLocalOllama', () => {
        test('promotes localFirst smart & code backends back from deepseek to ollama when Ollama comes online', async () => {
            const brain = new Brain({}, {
                localFirst: true,
                ollamaModelFast: 'qwen2.5-coder:1.5b',
                ollamaModelSmart: 'gemma3:4b',
                ollamaModelCode: 'gemma3:4b'
            });
            brain._smart.backend = 'deepseek';
            brain._smart.ready = true;
            brain._fast.ready = false;
            brain._lastSmartOllamaProbeAt = 0;

            brain._checkOllama = async () => ['qwen2.5-coder:1.5b', 'gemma3:4b', 'max-coder:v3'];

            const promoted = await brain._tryPromoteLocalOllama();
            expect(promoted).toBe(true);
            expect(brain._fast.ready).toBe(true);
            expect(brain._fast.backend).toBe('ollama');
            expect(brain._smart.backend).toBe('ollama');
            expect(brain._smart.ollamaModel).toBe('gemma3:4b');

            const status = brain.getStatus();
            expect(status.smart.backend).toBe('ollama');
            expect(status.code.backend).toBe('ollama');
        });
    });
});
