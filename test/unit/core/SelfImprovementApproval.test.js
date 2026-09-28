import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { SelfEditor } from '../../../core/SelfEditor.js';
import { SelfImprovementEngine } from '../../../core/SelfImprovementEngine.js';

describe('self-improvement approval', () => {
    let fixtureDir;
    let backup;

    afterEach(async () => {
        if (backup) await fs.rm(backup, { force: true });
        if (fixtureDir) await fs.rm(fixtureDir, { recursive: true, force: true });
    });

    test('applies a reviewed file and returns its backup', async () => {
        fixtureDir = await fs.mkdtemp(path.join(process.cwd(), 'scratch', 'approval-test-'));
        const file = path.join(fixtureDir, 'fixture.js');
        const relative = path.relative(process.cwd(), file);
        const original = 'export const value = 1;\n';
        const changed = 'export const value = 2;\n';
        await fs.writeFile(file, original);

        const editor = new SelfEditor();
        await editor.initialize();
        const max = { selfEditor: editor, kb: { remember: async () => {} } };
        const engine = new SelfImprovementEngine(max);
        const proposal = {
            id: 'fixture', file: relative, newCode: changed,
            instruction: 'Update the value', rationale: 'fixture',
            originalHash: crypto.createHash('sha256').update(original).digest('hex')
        };
        engine._findProposal = () => proposal;
        engine._savePersistedProposals = () => {};

        const result = await engine.approve(proposal.id);
        backup = result.backup;

        expect(result.success).toBe(true);
        expect(await fs.readFile(file, 'utf8')).toBe(changed);
        expect(await fs.readFile(result.backup, 'utf8')).toBe(original);
    });

    test('refuses to overwrite a file changed after proposal review', async () => {
        fixtureDir = await fs.mkdtemp(path.join(process.cwd(), 'scratch', 'approval-test-'));
        const file = path.join(fixtureDir, 'fixture.js');
        await fs.writeFile(file, 'export const value = 3;\n');
        const editor = new SelfEditor();
        await editor.initialize();
        const engine = new SelfImprovementEngine({ selfEditor: editor });
        const proposal = {
            id: 'stale', file: path.relative(process.cwd(), file),
            newCode: 'export const value = 2;\n',
            originalHash: crypto.createHash('sha256').update('export const value = 1;\n').digest('hex')
        };
        engine._findProposal = () => proposal;

        const result = await engine.approve(proposal.id);

        expect(result.success).toBe(false);
        expect(result.error).toMatch(/changed after this proposal/i);
        expect(await fs.readFile(file, 'utf8')).toBe('export const value = 3;\n');
    });
});
