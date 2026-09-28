import { hasStageDirectionLeak, stripLeakedPromptContext, stripStageDirections, stripInternalMonologue } from '../../../core/TextSanitizer.js';

describe('stripLeakedPromptContext', () => {
    it('returns input unchanged when no markers present', () => {
        const text = 'Here is my answer about Node.js streams.';
        expect(stripLeakedPromptContext(text)).toBe(text);
    });

    it('strips from \\n## Relevant Memories onward', () => {
        const text = 'Great question.\n## Relevant Memories\nsome memory data';
        expect(stripLeakedPromptContext(text)).toBe('Great question.');
    });

    it('strips from \\n## System State onward', () => {
        const text = 'Here is my analysis.\n## System State\nTension: 40%';
        expect(stripLeakedPromptContext(text)).toBe('Here is my analysis.');
    });

    it('strips [DRIVE: lines', () => {
        const text = 'Sure thing.\n[DRIVE: High tension — be concise]';
        expect(stripLeakedPromptContext(text)).toBe('Sure thing.');
    });

    it('strips [ACTIVE BUFFER] sections', () => {
        const text = 'Working on it.\n[ACTIVE BUFFER] Source: foo.js\ncode here';
        expect(stripLeakedPromptContext(text)).toBe('Working on it.');
    });

    it('strips ## Active Goals section', () => {
        const text = 'Done.\n## Active Goals\n- Fix the bug';
        expect(stripLeakedPromptContext(text)).toBe('Done.');
    });

    it('cuts at the earliest marker when multiple are present', () => {
        const text = 'Reply.\n## Active Goals\ngoal\n## System State\nstate';
        expect(stripLeakedPromptContext(text)).toBe('Reply.');
    });

    it('returns empty string when text starts with a marker', () => {
        expect(stripLeakedPromptContext('## Relevant Memories\ndata')).toBe('');
        expect(stripLeakedPromptContext('[DRIVE: observe]')).toBe('');
    });

    it('handles empty string without throwing', () => {
        expect(stripLeakedPromptContext('')).toBe('');
    });

    it('handles null and non-string inputs without throwing', () => {
        expect(stripLeakedPromptContext(null)).toBe(null);
        expect(stripLeakedPromptContext(undefined)).toBe(''); // default param '' kicks in
        expect(stripLeakedPromptContext(42)).toBe(42);
    });

    it('preserves legitimate content that contains partial marker words', () => {
        const text = 'The system state is healthy. Active goals are being tracked.';
        expect(stripLeakedPromptContext(text)).toBe(text);
    });
});

describe('stripStageDirections', () => {
    it('strips bare parenthetical mood/action lines', () => {
        const text = '(Processing… slight pause, a subtle shift in tone)\n\n“Cool is… a subjective assessment.';
        expect(stripStageDirections(text)).toBe('“Cool is… a subjective assessment.');
    });

    it('strips bold and italic asterisk stage directions', () => {
        const text = 'Hello **(smiles)** world *chuckles*.';
        expect(stripStageDirections(text)).toBe('Hello  world .');
    });

    it('preserves regular parentheses', () => {
        const text = 'This is normal text (with some extra details).';
        expect(stripStageDirections(text)).toBe(text);
    });

    it('detects stage direction and internal monologue leaks', () => {
        expect(hasStageDirectionLeak('(Slightly delayed response, a subtle processing pause)')).toBe(true);
        expect(hasStageDirectionLeak('Normal useful response.')).toBe(false);
    });
});

describe('stripInternalMonologue', () => {
    it('strips <thinking> blocks and tags cleanly', () => {
        const text = '<thinking>\nI am planning the answer\n</thinking>\nHere is the real answer.';
        expect(stripInternalMonologue(text)).toBe('Here is the real answer.');
    });

    it('strips unclosed <thinking> blocks at end of generation', () => {
        const text = 'Answer before thinking.<thinking>\nPlanning next steps...';
        expect(stripInternalMonologue(text)).toBe('Answer before thinking.');
    });

    it('strips <thought>, <reasoning>, <reflection>, and <ending> tags', () => {
        const text = '<reasoning>Step 1</reasoning><reflection>Check</reflection>Actual result.<ending>';
        expect(stripInternalMonologue(text)).toBe('Actual result.');
    });

    it('strips simulated user dialogue scripts where model roleplays Barry', () => {
        const script = '<thinking>Planning</thinking>\nMAX:\n"Hey Barry, how\'s it going?"\nBarry:\n"I\'m good, thanks!"\nMAX:\n"Let me know if you need help!"';
        const cleaned = stripInternalMonologue(script);
        expect(cleaned).toBe("Hey Barry, how's it going?");
        expect(cleaned).not.toContain('Barry:');
        expect(cleaned).not.toContain("I'm good, thanks!");
    });

    it('strips raw telemetry dumps', () => {
        const text = 'Target: SOMA\nJob ID: null\nStatus: online\nExecution Confirmed: true\nEvidence: http_health:200\nSOMA Queen is responsive.';
        expect(stripInternalMonologue(text)).toBe('SOMA Queen is responsive.');
    });

    it('deduplicates identical consecutive multi-sentence paragraphs', () => {
        const para = 'The background daemon is running smoothly on port 3100. Local GPU temperatures are chill.';
        const looped = `${para}\n\n${para}\n\n${para}`;
        expect(stripInternalMonologue(looped)).toBe(para);
    });

    it('strips outer quotes and MAX attribution headers', () => {
        const text = 'MAX: "Ready for the next task."';
        expect(stripInternalMonologue(text)).toBe('Ready for the next task.');
    });
});
