import fs from 'fs';
import os from 'os';
import path from 'path';
import { crawlWorkspace } from '../../../core/HeavyWorker.js';

describe('HeavyWorker', () => {
    let tmpDir;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-heavyworker-'));
    });

    afterEach(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('crawlWorkspace returns absolute paths recursively, filters extensions, and excludes ignored/hidden dirs', async () => {
        fs.mkdirSync(path.join(tmpDir, 'src', 'nested'), { recursive: true });
        fs.mkdirSync(path.join(tmpDir, 'node_modules', 'pkg'), { recursive: true });
        fs.mkdirSync(path.join(tmpDir, '.hidden'), { recursive: true });

        fs.writeFileSync(path.join(tmpDir, 'root.js'), 'export const a = 1;\n', 'utf8');
        fs.writeFileSync(path.join(tmpDir, 'src', 'nested', 'deep.mjs'), 'export const b = 2;\n', 'utf8');
        fs.writeFileSync(path.join(tmpDir, 'src', 'notes.txt'), 'skip\n', 'utf8');
        fs.writeFileSync(path.join(tmpDir, 'node_modules', 'pkg', 'dep.js'), 'skip\n', 'utf8');
        fs.writeFileSync(path.join(tmpDir, '.hidden', 'secret.js'), 'skip\n', 'utf8');

        const files = await crawlWorkspace(tmpDir, ['.js', '.mjs'], ['node_modules']);

        expect(files.length).toBe(2);
        for (const f of files) {
            expect(path.isAbsolute(f)).toBe(true);
        }
        const basenames = files.map(f => path.basename(f)).sort();
        expect(basenames).toEqual(['deep.mjs', 'root.js']);
    });
});
