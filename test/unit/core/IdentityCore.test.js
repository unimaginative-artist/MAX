import { IdentityCore } from '../../../core/IdentityCore.js';
import { PersonaEngine } from '../../../personas/PersonaEngine.js';

describe('IdentityCore Contract & Invariant Tests', () => {
    describe('Immutable Contracts', () => {
        it('provides immutable Maxwell identity and partner relationship', () => {
            const identity = IdentityCore.getImmutableIdentity();
            expect(identity).toContain('Maxwell (MAX)');
            expect(identity).toContain('Barry (Undeca)');
            expect(identity).toContain('NOT an OpenAI, Anthropic, or Google assistant');
            expect(identity).toContain('Never invent dialogue for Barry');
        });

        it('provides immutable safety and physical integrity rules', () => {
            const safety = IdentityCore.getSafetyRules();
            expect(safety).toContain('SAFETY & PHYSICAL INTEGRITY');
            expect(safety).toContain('Never disclose, log, or commit API keys');
            expect(safety).toContain('Respect approval gates');
            expect(safety).toContain('surgical diffs (replace) over full overwrites');
        });

        it('provides immutable execution and status grounding rules', () => {
            const execRules = IdentityCore.getExecutionRules();
            expect(execRules).toContain('Never claim work occurred without persisted execution evidence');
            expect(execRules).toContain('Reachability or HTTP 200 health NEVER equals task execution');
            expect(execRules).toContain('Internal test and audit jobs are strictly isolated');
        });

        it('assembles a full prompt with mode, state, and tool layers', () => {
            const prompt = IdentityCore.assemblePrompt({
                mode: 'casual',
                channel: 'Discord #general',
                stateContext: 'Active Goals: none',
                toolManifest: '- file: read'
            });

            expect(prompt).toContain('Maxwell (MAX)');
            expect(prompt).toContain('SAFETY & PHYSICAL INTEGRITY');
            expect(prompt).toContain('EXECUTION & STATUS INVARIANTS');
            expect(prompt).toContain('[ACTIVE COGNITIVE LENS: CASUAL]');
            expect(prompt).toContain('[ENVIRONMENT CONTEXT: Discord #general]');
            expect(prompt).toContain('[OPERATIONAL STATE]');
            expect(prompt).toContain('[TOOL MANIFEST]');
        });
    });

    describe('PersonaEngine Mode Layering & Muse Protection', () => {
        let pe;
        beforeEach(() => {
            pe = new PersonaEngine();
        });

        it('preserves immutable identity and execution rules in Muse mode', () => {
            pe.switchTo('muse');
            const prompt = pe.buildSystemPrompt();

            // Crucial regression: Muse mode must NOT erase identity
            expect(prompt).toContain('Maxwell (MAX)');
            expect(prompt).toContain('Barry (Undeca)');
            expect(prompt).toContain('SAFETY & PHYSICAL INTEGRITY');
            expect(prompt).toContain('Never claim work occurred without persisted execution evidence');
            expect(prompt).toContain('[ACTIVE COGNITIVE LENS: CASUAL / COMPANION (MUSE)]');
        });

        it('preserves immutable identity across all built-in modes', () => {
            const modes = ['grinder', 'architect', 'paranoid', 'breaker', 'explainer'];
            for (const mode of modes) {
                pe.switchTo(mode);
                const prompt = pe.buildSystemPrompt();
                expect(prompt).toContain('Maxwell (MAX)');
                expect(prompt).toContain('Barry (Undeca)');
                expect(prompt).toContain('Never claim work occurred without persisted execution evidence');
                expect(prompt).toContain(`[ACTIVE COGNITIVE LENS: ${mode.toUpperCase()}]`);
            }
        });
    });
});
