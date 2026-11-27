import fs from 'node:fs';
import path from 'node:path';
import { GMNTunnelManager } from '../../../core/GMNTunnelManager.js';
import { FileTools } from '../../../tools/FileTools.js';
import { SelfCodeInspector, lintSourceCode } from '../../../core/SelfCodeInspector.js';

describe('MAX Self-Discovered Bug Fixes & Repo-Wide Zero-ESLint Gate', () => {
    const tmpDir = path.resolve(process.cwd(), '.max', 'test-self-fixes');
    const relayFile = path.resolve(process.cwd(), '.max', 'gmn_public_relay.json');
    let savedRelayBackup = null;

    beforeAll(() => {
        fs.mkdirSync(tmpDir, { recursive: true });
        if (fs.existsSync(relayFile)) {
            savedRelayBackup = fs.readFileSync(relayFile, 'utf8');
        }
    });

    afterAll(() => {
        if (savedRelayBackup !== null) {
            fs.writeFileSync(relayFile, savedRelayBackup, 'utf8');
        } else if (fs.existsSync(relayFile)) {
            fs.unlinkSync(relayFile);
        }
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    test('GMNTunnelManager.getSavedRelayUrl reads persisted relay URL in ESM without require() ReferenceError', () => {
        fs.mkdirSync(path.dirname(relayFile), { recursive: true });
        fs.writeFileSync(relayFile, JSON.stringify({
            url: 'https://max-sovereign-test.trycloudflare.com',
            port: 3100,
            startedAt: Date.now()
        }, null, 2), 'utf8');

        expect(GMNTunnelManager.getSavedRelayUrl()).toBe('https://max-sovereign-test.trycloudflare.com');
        const lint = lintSourceCode('core/GMNTunnelManager.js', fs.readFileSync(path.resolve(process.cwd(), 'core/GMNTunnelManager.js'), 'utf8'));
        expect(lint.count).toBe(0);
    });

    test('FileTools.actions.patch supports BOTH blocks mode and hunks mode with syntax rollback', async () => {
        const targetRel = '.max/test-self-fixes/sample_module.js';
        const targetAbs = path.resolve(process.cwd(), targetRel);
        fs.writeFileSync(targetAbs, [
            'export function computeAlpha(x) {',
            '    const base = x * 2;',
            '    return base;',
            '}'
        ].join('\n'), 'utf8');

        // 1. Blocks mode (previously shadowed by duplicate key!)
        const blockRes = await FileTools.actions.patch({
            filePath: targetRel,
            blocks: [{ find: 'const base = x * 2;', replace: 'const base = x * 3;' }]
        });
        expect(blockRes.success).toBe(true);
        expect(blockRes.patchesApplied).toBe(1);
        expect(fs.readFileSync(targetAbs, 'utf8')).toContain('const base = x * 3;');

        // 2. Hunks mode
        const hunkRes = await FileTools.actions.patch({
            filePath: targetRel,
            hunks: [{ anchor: 'const base = x * 3;', position: 'after', content: '    const bonus = 5;' }]
        });
        expect(hunkRes.success).toBe(true);
        expect(hunkRes.hunksApplied).toBe(1);
        expect(fs.readFileSync(targetAbs, 'utf8')).toContain('const bonus = 5;');

        // 3. Syntax error rollback in blocks mode
        const badRes = await FileTools.actions.patch({
            filePath: targetRel,
            blocks: [{ find: 'return base;', replace: 'return base (((;' }]
        });
        expect(badRes.success).toBe(false);
        expect(fs.readFileSync(targetAbs, 'utf8')).toContain('return base;');

        const lint = lintSourceCode('tools/FileTools.js', fs.readFileSync(path.resolve(process.cwd(), 'tools/FileTools.js'), 'utf8'));
        expect(lint.count).toBe(0);
    });

    test('SelfCodeInspector recursive scan reports 0 ESLint errors across the entire MAX codebase', async () => {
        const inspector = new SelfCodeInspector(null, null, { includeBaselines: false });
        const findings = await inspector.inspect();
        const eslintFindings = findings.filter(f => String(f.label || '').startsWith('ESLINT_'));
        expect(eslintFindings).toEqual([]);
    });
});
