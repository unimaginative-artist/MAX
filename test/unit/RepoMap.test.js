import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { RepoMap, extractFileSymbols } from '../../core/RepoMap.js';

describe('RepoMap — Phase 1 Devin-style compact symbol index', () => {
    let tmpDir;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-repomap-'));
        fs.mkdirSync(path.join(tmpDir, 'core'), { recursive: true });
        fs.mkdirSync(path.join(tmpDir, 'test', 'unit'), { recursive: true });
        fs.writeFileSync(
            path.join(tmpDir, 'core', 'AlphaEngine.js'),
            '// header\nexport class AlphaEngine {\n  run() {}\n}\nexport function computeDelta(a, b) {\n  return a - b;\n}\n'
        );
        fs.writeFileSync(
            path.join(tmpDir, 'core', 'BetaHelper.js'),
            'export const BETA_LIMIT = 42;\nexport async function syncBeta() {}\n'
        );
        fs.writeFileSync(
            path.join(tmpDir, 'test', 'unit', 'AlphaEngine.test.js'),
            'import { computeDelta } from "../../core/AlphaEngine.js";\n'
        );
    });

    afterEach(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('extractFileSymbols finds exported classes, functions, and consts with exact line numbers', () => {
        const res = extractFileSymbols('line1\nexport class Foo {}\nexport async function bar() {}\nexport const BAZ = 1;\n');
        expect(res.lineCount).toBe(5);
        expect(res.symbols).toEqual([
            { name: 'Foo', line: 2, exported: true },
            { name: 'bar', line: 3, exported: true },
            { name: 'BAZ', line: 4, exported: true }
        ]);
    });

    test('buildForTask ranks matching files & symbols first and stays within maxChars budget', () => {
        const map = new RepoMap({ rootDir: tmpDir });
        const out = map.buildForTask('Fix computeDelta bug in core/AlphaEngine.js', { maxFiles: 5, maxChars: 900 });
        expect(out).toContain('[REPO MAP');
        expect(out).toContain('core/AlphaEngine.js');
        expect(out).toContain('AlphaEngine:L2');
        expect(out).toContain('computeDelta:L5');
        expect(out.length).toBeLessThanOrEqual(900);
        // AlphaEngine should rank above BetaHelper
        const alphaIdx = out.indexOf('AlphaEngine.js');
        const betaIdx = out.indexOf('BetaHelper.js');
        expect(alphaIdx).toBeGreaterThan(-1);
        if (betaIdx !== -1) expect(alphaIdx).toBeLessThan(betaIdx);
    });

    test('refresh updates cached symbols when a file changes on disk', () => {
        const map = new RepoMap({ rootDir: tmpDir });
        map.refresh();
        const fp = path.join(tmpDir, 'core', 'BetaHelper.js');
        fs.writeFileSync(fp, 'export function brandNewExport() {}\n');
        // Bump mtime explicitly so fast filesystem ticks still register change
        const future = new Date(Date.now() + 5000);
        fs.utimesSync(fp, future, future);

        const out = map.buildForTask('Inspect brandNewExport');
        expect(out).toContain('brandNewExport:L1');
    });
});
