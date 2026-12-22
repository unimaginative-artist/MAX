import { SkillLibrary } from '../../../core/SkillLibrary.js';

describe('SkillLibrary — Promoted tool quality gate', () => {
    test('rejects CJS stubs, hallucinated ToolRegistry.fetchData, passive reading skills, and bad filenames', () => {
        expect(SkillLibrary.validatePromotedToolCode('ExploreLoopArchitecture', 'export const x = { actions: {} };'.repeat(10)).valid).toBe(false);
        expect(SkillLibrary.validatePromotedToolCode('Bad Name With Spaces', 'export const x = { actions: {} };'.repeat(10)).valid).toBe(false);

        const cjsStub = `const ToolRegistry = require('./ToolRegistry');\nmodule.exports = { run: async () => ToolRegistry.fetchData('x.json') };\n`.repeat(3);
        const res = SkillLibrary.validatePromotedToolCode('LogCleaner', cjsStub);
        expect(res.valid).toBe(false);
        expect(res.reason).toBe('commonjs_not_allowed_in_esm');
    });

    test('accepts clean ESM tool definitions with actions', () => {
        const goodEsm = [
            'export const LogCleaner = {',
            "    name: 'LogCleaner',",
            "    description: 'Prunes stale temporary log files safely.',",
            '    actions: {',
            '        async run({ maxAgeDays = 7 } = {}) {',
            '            return { success: true, pruned: 0, maxAgeDays };',
            '        }',
            '    }',
            '};'
        ].join('\n');
        expect(SkillLibrary.validatePromotedToolCode('LogCleaner', goodEsm)).toEqual({ valid: true, reason: 'ok' });
    });
});
