import { SelfImprovementEngine } from '../../../core/SelfImprovementEngine.js';
import { parseReviewVerdict } from '../../../core/ReviewVerdict.js';

const proposal = { file: 'scratch/example.js', diff: '+ export const value = 2;', newCode: 'export const value = 2;' };
test.each(['{}', '{"approved":"true"}', '{"approved":true}', '{"approved":true,"rationale":"fine","riskSeverity":"0.1"}'])('incomplete reviewer verdict is rejected: %s', input => {
    expect(() => parseReviewVerdict(input, true)).toThrow();
});
test('explicit low-risk verdict is parsed', () => {
    expect(parseReviewVerdict('{"approved":true,"riskSeverity":0.1,"rationale":"No crash risks found"}', true).approved).toBe(true);
});
test('offline reviewers fail closed and request human review', async () => {
    const result = await new SelfImprovementEngine({}).evaluateProposalAutonomously(proposal);
    expect(result.approved).toBe(false);
    expect(result.unavailable).toBe(true);
});
test('empty SOMA verdict and failed swarm are not interpreted as consensus', async () => {
    const engine = new SelfImprovementEngine({
        soma: { _available: true, think: async () => ({ text: '{}' }) },
        swarm: { run: async () => ({ results: [{ id: 'Architect', error: 'offline' }] }) }
    });
    const result = await engine.evaluateProposalAutonomously(proposal);
    expect(result.approved).toBe(false);
    expect(result.unavailable).toBe(true);
});
test('single-model review is accurately labeled and can explicitly approve', async () => {
    const engine = new SelfImprovementEngine({ brain: { _ready: true, think: async () => ({ text: '{"approved":true,"riskSeverity":0.1,"rationale":"Small validated change"}' }) } });
    const result = await engine.evaluateProposalAutonomously(proposal);
    expect(result.approved).toBe(true);
    expect(result.approver).toBe('Single-model multi-perspective review');
});
test('an explicit SOMA rejection cannot be overridden by fallback reviewers', async () => {
    const engine = new SelfImprovementEngine({ soma: { _available: true, think: async () => ({ text: '{"approved":false,"reason":"Deletes dispatcher"}' }) } });
    expect((await engine.evaluateProposalAutonomously(proposal)).approved).toBe(false);
});
