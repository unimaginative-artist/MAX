import { RemoteSwarmWorker } from '../../../swarm/RemoteSwarmWorker.js';
import { ContinuousAuditor } from '../../../security/ContinuousAuditor.js';
import { TriBrainConsensus } from '../../../debate/TriBrainConsensus.js';

describe('MAX Cluster Upgrades', () => {
    describe('RemoteSwarmWorker', () => {
        test('initializes with default options and endpoint target', () => {
            const worker = new RemoteSwarmWorker('http://192.168.1.254:3100', 'test_key');
            expect(worker.nodeUrl).toBe('http://192.168.1.254:3100');
            expect(worker.apiKey).toBe('test_key');
            expect(worker.id).toMatch(/^remote_/);
        });
    });

    describe('ContinuousAuditor', () => {
        test('initializes auditor daemon and finds zero vulns on clean scan', async () => {
            const mockMax = { goals: { addGoal: () => {} } };
            const auditor = new ContinuousAuditor(mockMax);
            expect(auditor.running).toBe(false);
            await auditor.runAuditCycle();
            expect(auditor.auditLog.length).toBe(1);
        });
    });

    describe('TriBrainConsensus', () => {
        const action = { type: 'code_edit', target: 'core/MAX.js', proposal: 'Add performance logging' };
        const brainReplying = (...texts) => {
            let i = 0;
            return { think: async () => { const t = texts[i++]; if (t instanceof Error) throw t; return { text: t }; } };
        };

        test('rejects when no brain is attached (nothing was reviewed)', async () => {
            const consensus = new TriBrainConsensus(null);
            const res = await consensus.evaluate(action);
            expect(res.approved).toBe(false);
            expect(res.score).toBeNull();
        });

        test('approves when all three reviewers give valid scores above the threshold', async () => {
            const consensus = new TriBrainConsensus(brainReplying('SCORE: 0.9 | REASON: ok', 'SCORE: 0.8 | REASON: ok', 'SCORE: 0.9 | REASON: ok'));
            const res = await consensus.evaluate(action);
            expect(res.approved).toBe(true);
            expect(res.score).toBeCloseTo(0.8 * 0.40 + 0.9 * 0.35 + 0.9 * 0.25);
        });

        test('rejects when a reviewer reply has no SCORE (no default 0.8)', async () => {
            const consensus = new TriBrainConsensus(brainReplying('SCORE: 0.9', 'I think it is fine', 'SCORE: 0.9'));
            const res = await consensus.evaluate(action);
            expect(res.approved).toBe(false);
            expect(res.consensus).toMatch(/security/);
        });

        test('rejects when a reviewer call fails', async () => {
            const consensus = new TriBrainConsensus(brainReplying('SCORE: 0.9', 'SCORE: 0.9', new Error('model offline')));
            const res = await consensus.evaluate(action);
            expect(res.approved).toBe(false);
        });

        test('extracts scores correctly from model output text', () => {
            const consensus = new TriBrainConsensus(null);
            const score = consensus._extractScore('SCORE: 0.92 | REASON: Safe clean code');
            expect(score).toBe(0.92);
        });

        test('treats a missing or out-of-range score as no score', () => {
            const consensus = new TriBrainConsensus(null);
            expect(consensus._extractScore('')).toBeNull();
            expect(consensus._extractScore('REASON: looks good')).toBeNull();
            expect(consensus._extractScore('SCORE: 1.5 | REASON: very good')).toBeNull();
        });
    });
});
