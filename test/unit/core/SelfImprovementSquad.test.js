import { jest, describe, test, expect, beforeEach } from '@jest/globals';
import { SelfImprovementEngine } from '../../../core/SelfImprovementEngine.js';
import path from 'path';
import fs from 'fs/promises';
import { existsSync } from 'fs';

describe('SelfImprovementEngine — Pillar 1: RSI Level 80+ Squad Integration', () => {
    let engine;
    let mockMax;

    beforeEach(() => {
        jest.setTimeout(45000);
        mockMax = {
            selfEditor: {
                readSource: jest.fn().mockResolvedValue({ code: 'export const hello = "world";\n' }),
                extractTargetWindow: jest.fn().mockReturnValue({ startLine: 1, endLine: 1, windowCode: 'export const hello = "world";', totalLines: 1 }),
                proposeEdit: jest.fn().mockResolvedValue('export const hello = "sovereign_world";\n')
            },
            brain: {
                _ready: true,
                think: jest.fn().mockResolvedValue({ text: '{"approved": true, "rationale": "SOMA approved"}' })
            },
            notifier: {
                enabled: false,
                notify: jest.fn().mockResolvedValue(true)
            },
            heartbeat: {
                emit: jest.fn()
            }
        };
        engine = new SelfImprovementEngine(mockMax);
    });

    test('initializes with sandboxManager null until triggered', () => {
        expect(engine.sandboxManager).toBeNull();
        expect(typeof engine.proposeSquadImprovement).toBe('function');
    });

    test('proposeSquadImprovement throws if targetFile is missing', async () => {
        await expect(engine.proposeSquadImprovement(null, 'fix something')).rejects.toThrow(/targetFile is required/);
    });

    test('enforces RSI cooldown on recently modified files', async () => {
        engine._fileCooldowns.set('core/Brain.js', Date.now());
        const result = await engine.proposeSquadImprovement('core/Brain.js', 'optimize logic', { cooldownMs: 100000 });
        expect(result).toBeNull();
    });

    test('rejects proposed code that fails lobotomy guard', async () => {
        const result = await engine.proposeSquadImprovement('core/Brain.js', 'delete everything', {
            patchedContent: '// empty file with no exports'
        });
        expect(result).toBeNull();
    }, 30000);

    test('executes squad workflow in isolated sandbox and emits verified proposal', async () => {
        const targetFile = 'core/IdentityCore.js';
        const original = await fs.readFile(path.resolve(targetFile), 'utf8');

        // Append a safe comment to produce a real git diff in sandbox
        const patchedContent = original + '\n// [RSI Squad Verified]\n';

        const proposal = await engine.proposeSquadImprovement(targetFile, 'add verification tag', {
            patchedContent,
            source: 'test_suite',
            skipInnerTest: true
        });

        expect(proposal).toBeDefined();
        expect(proposal).not.toBeNull();
        expect(proposal.file).toBe(targetFile);
        expect(proposal.squadReceipt).toBeDefined();
        expect(proposal.squadReceipt.scout).toBe('PASS');
        expect(proposal.squadReceipt.coder).toBe('PASS');
        expect(proposal.squadReceipt.auditor).toBe('PASS');
        expect(proposal.diff).toContain('+// [RSI Squad Verified]');
        expect(proposal.status).toBe('pending');

        // Verify production file was NOT modified on disk (sandbox isolation)
        const currentProd = await fs.readFile(path.resolve(targetFile), 'utf8');
        expect(currentProd).toBe(original);
    }, 30000);
});
