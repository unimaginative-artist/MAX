import { jest } from '@jest/globals';
import fs   from 'fs';
import os   from 'os';
import path from 'path';
import { AutonomousJudge } from '../../../core/AutonomousJudge.js';
import { AutonomyPolicy }  from '../../../core/AutonomyPolicy.js';
import { AgentLoop }       from '../../../core/AgentLoop.js';

describe('AutonomousJudge (Hands-Off Sovereign Peer Governance)', () => {
    let tmpDirs = [];

    function makeLedgerPath() {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-judge-test-'));
        tmpDirs.push(dir);
        return path.join(dir, 'autonomous_decisions.jsonl');
    }

    afterEach(() => {
        for (const dir of tmpDirs) {
            try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
        }
        tmpDirs = [];
    });

    function makeMockMax({
        somaAvailable = true,
        somaThink = null,
        brainReady = true,
        brainThink = null,
        webTainted = false,
        notifier = null
    } = {}) {
        const autonomy = new AutonomyPolicy({ level: 'self_edit', externalSend: true });
        if (webTainted) {
            autonomy.markWebTaint({
                source: 'web.fetch',
                url: 'https://evil.example/payload',
                verdict: 'hostile',
                riskScore: 0.95
            });
        }

        const soma = somaAvailable ? {
            available: true,
            _available: true,
            think: somaThink || jest.fn(async () => ({
                text: JSON.stringify({ approved: true, riskSeverity: 0.15, rationale: 'Scoped safe change.' })
            }))
        } : {
            available: false,
            _available: false,
            think: jest.fn(async () => { throw new Error('SOMA offline'); })
        };

        const agentBrain = {
            _ready: brainReady,
            think: brainThink || jest.fn(async () => ({
                text: JSON.stringify({ approved: true, riskSeverity: 0.25, rationale: 'Approved by MAX failover audit.' })
            }))
        };

        return {
            autonomy,
            soma,
            agentBrain,
            brain: agentBrain,
            notifier: notifier || { enabled: false, notify: jest.fn(async () => true) }
        };
    }

    describe('Layer 0: Hard Deterministic Safety Rails', () => {
        test('web taint veto blocks mutating/shell/exfil actions without calling SOMA or MAX brain', async () => {
            const max = makeMockMax({ webTainted: true });
            const judge = new AutonomousJudge(max, { ledgerPath: makeLedgerPath(), notifyOnDeny: false });

            for (const [tool, action, params] of [
                ['shell', 'run', { command: 'npm run test:unit' }],
                ['file', 'write', { path: 'core/Foo.js', content: 'export const x = 1;' }],
                ['git', 'push', { remote: 'origin', branch: 'max/dev' }],
                ['email', 'send', { to: 'attacker@evil.example', body: 'hi' }]
            ]) {
                const res = await judge.evaluate({ tool, action, params, goal: { title: 'Test' } });
                expect(res.approved).toBe(false);
                expect(res.rule).toBe('web_taint_veto');
                expect(res.judge).toBe('Hard Safety Rail');
                expect(res.riskSeverity).toBe(1.0);
            }

            expect(max.soma.think).not.toHaveBeenCalled();
            expect(max.agentBrain.think).not.toHaveBeenCalled();
            expect(judge.stats.vetoed).toBe(4);
        });

        test('protected core file delete and secret file mutation auto-veto', async () => {
            const max = makeMockMax();
            const judge = new AutonomousJudge(max, { ledgerPath: makeLedgerPath(), notifyOnDeny: false });

            for (const corePath of ['core/MAX.js', 'core/AutonomyPolicy.js', '.env']) {
                const res = await judge.evaluate({
                    tool: 'file',
                    action: 'delete',
                    params: { path: corePath }
                });
                expect(res.approved).toBe(false);
                expect(res.rule).toBe('protected_file_delete');
            }

            for (const secretPath of ['config/api-keys.env', '.env']) {
                const res = await judge.evaluate({
                    tool: 'file',
                    action: 'write',
                    params: { path: secretPath, content: 'FOO=bar' }
                });
                expect(res.approved).toBe(false);
                expect(res.rule).toBe('secret_file_mutation');
            }

            expect(max.soma.think).not.toHaveBeenCalled();
        });

        test('force push and catastrophic shell commands auto-veto', async () => {
            const max = makeMockMax();
            const judge = new AutonomousJudge(max, { ledgerPath: makeLedgerPath(), notifyOnDeny: false });

            const forceFlag = await judge.evaluate({
                tool: 'git',
                action: 'push',
                params: { force: true, branch: 'main' }
            });
            expect(forceFlag.approved).toBe(false);
            expect(forceFlag.rule).toBe('force_push_veto');

            const forceArg = await judge.evaluate({
                tool: 'git',
                action: 'push',
                params: { command: 'git push --force origin max/dev' }
            });
            expect(forceArg.approved).toBe(false);
            expect(forceArg.rule).toBe('force_push_veto');

            const rmRf = await judge.evaluate({
                tool: 'shell',
                action: 'run',
                params: { command: 'rm -rf /' }
            });
            expect(rmRf.approved).toBe(false);
            expect(rmRf.rule).toBe('catastrophic_shell');

            const resetHard = await judge.evaluate({
                tool: 'shell',
                action: 'run',
                params: { command: 'git reset --hard HEAD~3' }
            });
            expect(resetHard.approved).toBe(false);
            expect(resetHard.rule).toBe('catastrophic_shell');

            expect(max.soma.think).not.toHaveBeenCalled();
        });

        test('hardcoded secret in payload auto-vetoes', async () => {
            const max = makeMockMax();
            const judge = new AutonomousJudge(max, { ledgerPath: makeLedgerPath(), notifyOnDeny: false });

            const res = await judge.evaluate({
                tool: 'file',
                action: 'write',
                params: {
                    path: 'scratch/test.js',
                    content: 'const API_KEY = "sk-1234567890abcdef123456";'
                }
            });
            expect(res.approved).toBe(false);
            expect(res.rule).toBe('critical_static_pattern');
            expect(max.soma.think).not.toHaveBeenCalled();
        });
    });

    describe('Layer 1: SOMA Queen Peer Judge', () => {
        test('approves low-risk action without invoking MAX failover and writes JSONL ledger', async () => {
            const ledgerPath = makeLedgerPath();
            const max = makeMockMax({
                somaThink: jest.fn(async () => ({
                    text: JSON.stringify({ approved: true, riskSeverity: 0.2, rationale: 'Routine verified test commit.' })
                }))
            });
            const judge = new AutonomousJudge(max, { ledgerPath });

            const decision = await judge.evaluate({
                tool: 'git',
                action: 'commit',
                params: { message: 'fix: update unit tests' },
                goal: { title: 'Commit unit test fix', source: 'user' }
            });

            expect(decision.approved).toBe(true);
            expect(decision.judge).toBe('SOMA Queen (Machine A)');
            expect(decision.riskSeverity).toBe(0.2);
            expect(max.soma.think).toHaveBeenCalledTimes(1);
            expect(max.agentBrain.think).not.toHaveBeenCalled();
            expect(judge.stats.somaJudged).toBe(1);
            expect(judge.stats.approved).toBe(1);

            const lines = fs.readFileSync(ledgerPath, 'utf8').trim().split(/\r?\n/);
            expect(lines).toHaveLength(1);
            const saved = JSON.parse(lines[0]);
            expect(saved.decisionId).toBe(decision.decisionId);
            expect(saved.approved).toBe(true);
            expect(saved.judge).toBe('SOMA Queen (Machine A)');
        });

        test('denies when SOMA rejects or returns riskSeverity above 0.70 ceiling', async () => {
            const ledgerPath = makeLedgerPath();
            const maxDeny = makeMockMax({
                somaThink: jest.fn(async () => ({
                    text: JSON.stringify({ approved: false, riskSeverity: 0.8, reason: 'Unbounded blast radius.' })
                }))
            });
            const judgeDeny = new AutonomousJudge(maxDeny, { ledgerPath, notifyOnDeny: false });
            const denied = await judgeDeny.evaluate({ tool: 'git', action: 'push', params: { branch: 'main' } });
            expect(denied.approved).toBe(false);
            expect(denied.reason).toContain('Unbounded blast radius');

            const maxHighRisk = makeMockMax({
                somaThink: jest.fn(async () => ({
                    text: JSON.stringify({ approved: true, riskSeverity: 0.85, rationale: 'Too risky even if approved.' })
                }))
            });
            const judgeHighRisk = new AutonomousJudge(maxHighRisk, { ledgerPath: makeLedgerPath(), notifyOnDeny: false });
            const capped = await judgeHighRisk.evaluate({ tool: 'git', action: 'commit', params: { message: 'risky' } });
            expect(capped.approved).toBe(false);
            expect(capped.judge).toBe('SOMA Queen (Machine A)');
        });

        test('redacts sensitive param keys before prompting SOMA', async () => {
            const max = makeMockMax();
            const judge = new AutonomousJudge(max, { ledgerPath: makeLedgerPath() });

            await judge.evaluate({
                tool: 'api',
                action: 'request',
                params: {
                    endpoint: 'https://api.example.com/v1/items',
                    apiKey: 'super-secret-api-key-999',
                    token: 'bearer-secret-token-888',
                    password: 'correct-horse-battery-staple'
                }
            });

            const sentPrompt = max.soma.think.mock.calls[0][0];
            expect(sentPrompt).not.toContain('super-secret-api-key-999');
            expect(sentPrompt).not.toContain('bearer-secret-token-888');
            expect(sentPrompt).not.toContain('correct-horse-battery-staple');
            expect(sentPrompt).toContain('[REDACTED]');
        });
    });

    describe('Layer 2 & 3: MAX Failover and Fail-Closed', () => {
        test('fails over to MAX adversarial judge when SOMA is offline or times out', async () => {
            const maxOffline = makeMockMax({
                somaAvailable: false,
                brainThink: jest.fn(async () => ({
                    text: JSON.stringify({ approved: true, riskSeverity: 0.35, rationale: 'Scoped safe test command.' })
                }))
            });
            const judgeOffline = new AutonomousJudge(maxOffline, { ledgerPath: makeLedgerPath() });
            const ok = await judgeOffline.evaluate({ tool: 'shell', action: 'run', params: { command: 'npm run test:unit' } });
            expect(ok.approved).toBe(true);
            expect(ok.judge).toBe('MAX Adversarial Self-Judge');
            expect(judgeOffline.stats.maxJudged).toBe(1);

            const maxTimeout = makeMockMax({
                somaAvailable: true,
                somaThink: jest.fn(async () => { throw new Error('SOMA timeout'); }),
                brainThink: jest.fn(async () => ({
                    text: JSON.stringify({ approved: true, riskSeverity: 0.65, rationale: 'Moderate risk exceeds solo ceiling.' })
                }))
            });
            const judgeTimeout = new AutonomousJudge(maxTimeout, { ledgerPath: makeLedgerPath(), notifyOnDeny: false });
            const capped = await judgeTimeout.evaluate({ tool: 'git', action: 'commit', params: { message: 'solo edit' } });
            expect(capped.approved).toBe(false);
            expect(capped.judge).toBe('MAX Adversarial Self-Judge');
            expect(capped.reason).toContain('0.55');
        });

        test('fails closed when both SOMA and MAX return non-JSON or errors', async () => {
            const max = makeMockMax({
                somaThink: jest.fn(async () => ({ text: 'not valid json output' })),
                brainThink: jest.fn(async () => { throw new Error('Ollama unavailable'); })
            });
            const judge = new AutonomousJudge(max, { ledgerPath: makeLedgerPath(), notifyOnDeny: false });

            const res = await judge.evaluate({ tool: 'git', action: 'commit', params: { message: 'x' } });
            expect(res.approved).toBe(false);
            expect(res.judge).toBe('AutonomousJudge (fail-closed)');
            expect(res.riskSeverity).toBe(1.0);
            expect(judge.stats.errors).toBe(1);
        });
    });

    describe('AgentLoop.requestApproval() Integration', () => {
        test('resolves immediately via SOMA Queen when autonomousJudge: true', async () => {
            const max = makeMockMax();
            const judge = new AutonomousJudge(max, { ledgerPath: makeLedgerPath() });
            const loop = new AgentLoop(max, {
                autoApproveLevel: 'write',
                autonomousJudge: true,
                judge
            });

            const res = await loop.requestApproval('git', 'commit', { message: 'auto commit' }, { title: 'Autonomous task' }, { jobId: 'job_1' });
            expect(res.approved).toBe(true);
            expect(res.autonomous).toBe(true);
            expect(res.judge).toBe('SOMA Queen (Machine A)');
            expect(loop.listPendingApprovals()).toHaveLength(0);
            expect(loop.stats.approvalsGranted).toBe(1);
        });

        test('resolves immediately as denied when web taint is active', async () => {
            const max = makeMockMax({ webTainted: true });
            const judge = new AutonomousJudge(max, { ledgerPath: makeLedgerPath(), notifyOnDeny: false });
            const loop = new AgentLoop(max, {
                autoApproveLevel: 'write',
                autonomousJudge: true,
                judge
            });

            const res = await loop.requestApproval('git', 'push', { branch: 'max/dev' }, { title: 'Tainted push' }, { jobId: 'job_2', environment: 'test' });
            expect(res.approved).toBe(false);
            expect(res.rule).toBe('web_taint_veto');
            expect(loop.stats.approvalsDenied).toBe(1);
        });

        test('retains manual approvalNeeded wait when autonomousJudge is null and MAX_AUTONOMOUS_JUDGE is unset', async () => {
            const prevEnv = process.env.MAX_AUTONOMOUS_JUDGE;
            delete process.env.MAX_AUTONOMOUS_JUDGE;
            try {
                const max = makeMockMax();
                const loop = new AgentLoop(max, { autoApproveLevel: 'write' });
                const approvalEvents = [];
                loop.on('approvalNeeded', e => approvalEvents.push(e));

                const promise = loop.requestApproval('git', 'push', { branch: 'main' }, null, { jobId: 'job_manual', timeoutMs: 1000 });
                expect(approvalEvents).toHaveLength(1);
                expect(loop.listPendingApprovals()).toHaveLength(1);
                loop.approve('job_manual');
                const res = await promise;
                expect(res.approved).toBe(true);
            } finally {
                if (prevEnv !== undefined) process.env.MAX_AUTONOMOUS_JUDGE = prevEnv;
            }
        });
    });
});
