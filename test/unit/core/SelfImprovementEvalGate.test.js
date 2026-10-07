import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { SelfEditor } from '../../../core/SelfEditor.js';
import { SelfImprovementEngine } from '../../../core/SelfImprovementEngine.js';

describe('self-improvement eval gate', () => {
    let fixtureDir; let backup;

    afterEach(async () => {
        if (backup) await fs.rm(backup, { force: true });
        backup = null;
        if (fixtureDir) await fs.rm(fixtureDir, { recursive: true, force: true });
    });

    async function setup(verdict) {
        await fs.mkdir(path.join(process.cwd(), 'scratch'), { recursive: true });
        fixtureDir = await fs.mkdtemp(path.join(process.cwd(), 'scratch', 'evalgate-test-'));
        const file = path.join(fixtureDir, 'fixture.js');
        const original = 'export const value = 1;\n';
        await fs.writeFile(file, original);
        const editor = new SelfEditor();
        await editor.initialize();
        const calls = [];
        const max = {
            selfEditor: editor,
            kb: { remember: async () => {} },
            evalGate: { enabled: true, evaluate: async (c) => { calls.push(c); return verdict; } }
        };
        const engine = new SelfImprovementEngine(max);
        const proposal = {
            id: 'gated', file: path.relative(process.cwd(), file), newCode: 'export const value = 2;\n',
            instruction: 'x', rationale: 'y', source: 'reflection',
            originalHash: crypto.createHash('sha256').update(original).digest('hex')
        };
        engine._findProposal = () => proposal;
        engine._savePersistedProposals = () => {};
        return { engine, file, calls, proposal };
    }

    test('rejected candidates never touch the live file', async () => {
        const { engine, file, calls, proposal } = await setup({ accept: false, reason: 'regressions:2', delta: -0.01, regressions: ['a', 'b'] });
        const result = await engine.approve('gated');
        expect(result.success).toBe(false);
        expect(result.error).toMatch(/Eval gate rejected candidate: regressions:2/);
        expect(await fs.readFile(file, 'utf8')).toBe('export const value = 1;\n');
        expect(calls[0].files[proposal.file.split(path.sep).join('/')]).toBe('export const value = 2;\n');
        expect(engine.stats.evalRejected).toBe(1);
    });

    test('accepted candidates are applied', async () => {
        const { engine, file } = await setup({ accept: true, reason: 'improved_or_equal', delta: 0, regressions: [], improvements: [] });
        const result = await engine.approve('gated');
        backup = result.backup;
        expect(result.success).toBe(true);
        expect(await fs.readFile(file, 'utf8')).toBe('export const value = 2;\n');
    });

    test('operators can explicitly bypass the gate', async () => {
        const { engine, file, calls } = await setup({ accept: false, reason: 'nope' });
        const result = await engine.approve('gated', { skipEval: true });
        backup = result.backup;
        expect(result.success).toBe(true);
        expect(calls).toHaveLength(0);
        expect(await fs.readFile(file, 'utf8')).toBe('export const value = 2;\n');
    });
});
