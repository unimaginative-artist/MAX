import fs from 'fs';
import path from 'path';
import { FileTools, pickDirParam } from '../../../tools/FileTools.js';

// FileTools confines paths to process.cwd(), so the fixture lives in a temp
// folder inside the working directory and is removed afterwards.
describe('FileTools list/search/grep directory handling', () => {
    let root;
    let rel;

    beforeAll(() => {
        root = fs.mkdtempSync(path.join(process.cwd(), '.tmp-filetools-list-'));
        rel = path.relative(process.cwd(), root);
        fs.mkdirSync(path.join(root, 'logs'));
        fs.mkdirSync(path.join(root, 'src'));
        fs.writeFileSync(path.join(root, 'src', 'a.js'), 'const needle = 1;\n');
        fs.writeFileSync(path.join(root, 'logs', 'app.log'), 'ok\n');
    });

    afterAll(() => {
        fs.rmSync(root, { recursive: true, force: true });
    });

    it('lists subdirectories, not only files (a folder of folders is not empty)', async () => {
        const res = await FileTools.actions.list({ dir: rel });
        expect(res.success).toBe(true);
        expect(res.files).toEqual(expect.arrayContaining([
            path.join(root, 'logs') + path.sep,
            path.join(root, 'src') + path.sep
        ]));
    });

    it('accepts the directory as "directory" or "path" instead of silently listing the root', async () => {
        for (const params of [{ directory: path.join(rel, 'src') }, { path: path.join(rel, 'src') }]) {
            const res = await FileTools.actions.list(params);
            expect(res.success).toBe(true);
            expect(res.files).toEqual([path.join(root, 'src', 'a.js')]);
        }
    });

    it('refuses two different directory values', async () => {
        const res = await FileTools.actions.list({ dir: path.join(rel, 'src'), path: path.join(rel, 'logs') });
        expect(res.success).toBe(false);
        expect(res.error).toMatch(/Conflicting directory parameters/);
    });

    it('grep honours "directory" too', async () => {
        const res = await FileTools.actions.grep({ directory: rel, pattern: 'needle' });
        expect(res.success).toBe(true);
        expect(JSON.stringify(res)).toMatch(/a\.js/);
    });

    it('pickDirParam defaults to "." and treats equal values as one', () => {
        expect(pickDirParam({})).toEqual({ dir: '.' });
        expect(pickDirParam({ dir: 'x', path: 'x' })).toEqual({ dir: 'x' });
    });
});
