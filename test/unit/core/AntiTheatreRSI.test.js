import { jest } from '@jest/globals';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { execFileSync } from 'child_process';
import { lintSourceCode, SelfCodeInspector } from '../../../core/SelfCodeInspector.js';
import { SelfImprovementEngine, isTrivialDiff } from '../../../core/SelfImprovementEngine.js';
import { AgentLoop } from '../../../core/AgentLoop.js';

describe('Drop 1: Anti-Theatre RSI Core, Delta>0 Proof & Scoped Auto-Commit', () => {
    let tmpDir;

    beforeEach(() => {
        tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-antitheatre-'));
    });

    afterEach(() => {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    });

    describe('SelfCodeInspector & lintSourceCode (Anti-Noise Defect Feeds)', () => {
        test('does not emit MISSING_BREAK false positives on healthy switch statements or prose comments', () => {
            const sample = [
                'export function handle(cmd) {',
                '    // Re-check channel from creds in case setup happened after construction',
                '    switch (cmd) {',
                "        case 'python':",
                "            return 'py';",
                "        case 'js': {",
                "            const out = 'node';",
                '            return out;',
                '        }',
                '        default:',
                '            return null;',
                '    }',
                '}'
            ].join('\n');

            const sampleFile = path.join(tmpDir, 'Healthy.js');
            fs.writeFileSync(sampleFile, sample, 'utf8');

            const inspector = new SelfCodeInspector(null, null, { includeBaselines: false });
            inspector._scanFile(sampleFile);

            expect(inspector._findings).toEqual([]);
            expect(lintSourceCode('core/Healthy.js', sample).count).toBe(0);
        });

        test('catches real no-undef, no-dupe-keys, and no-fallthrough defects while permitting Playwright page.evaluate DOM globals', () => {
            const buggy = [
                'export const obj = { patch: 1, patch: 2 };',
                'export function badRef() {',
                '    return undeclaredThing;',
                '}',
                'export function badSwitch(x) {',
                '    let out = 0;',
                '    switch (x) {',
                '        case 1:',
                '            out = 1;',
                '        case 2:',
                '            out = 2;',
                '            break;',
                '    }',
                '    return out;',
                '}'
            ].join('\n');

            const res = lintSourceCode('core/Buggy.js', buggy);
            const rules = res.errors.map(e => e.ruleId);
            expect(rules).toContain('no-dupe-keys');
            expect(rules).toContain('no-undef');
            expect(rules).toContain('no-fallthrough');

            const browserSrc = [
                'export async function readTitle(page) {',
                '    return await page.evaluate(() => document.title || window.location.href);',
                '}'
            ].join('\n');
            expect(lintSourceCode('tools/BrowserTool.js', browserSrc).count).toBe(0);
        });

        test('_scanEvalBaselines ingests failing tests at priority 0.95 and skips immutable files', () => {
            const evalDir = path.join(tmpDir, 'eval');
            fs.mkdirSync(evalDir, { recursive: true });
            const baselinePath = path.join(evalDir, 'baseline-abc-def.json');
            fs.writeFileSync(baselinePath, JSON.stringify({
                score: 0.9,
                tests: {
                    'unit/test/unit/core/SelfEditor.test.js::must skip immutable': 'failed',
                    'unit/test/unit/core/BrainFallback.test.js::falls back cleanly': 'failed',
                    'unit/test/unit/core/BrainFallback.test.js::second fail same file': 'failed',
                    'unit/test/unit/core/CuriosityEngine.test.js::already passing': 'passed'
                }
            }), 'utf8');

            const inspector = new SelfCodeInspector(null, null, { includeBaselines: false });
            const ingested = inspector._scanEvalBaselines(evalDir);

            expect(ingested.some(f => f.file.includes('SelfEditor.js'))).toBe(false);
            expect(ingested).toHaveLength(1);
            expect(ingested[0]).toEqual(expect.objectContaining({
                file: 'core/Brain.js',
                label: 'FAILING_TEST',
                priority: 0.95,
                kind: 'failing_test',
                failingTest: 'test/unit/core/BrainFallback.test.js'
            }));
        });

        test('inspectAndPropose skips low-priority TODO markers and immutable files while forwarding defect metadata', async () => {
            const onCuriosityInsight = jest.fn(async () => ({ id: 'prop_lint', status: 'pending' }));
            const inspector = new SelfCodeInspector(
                {},
                { _fileCooldowns: new Map(), onCuriosityInsight },
                { includeBaselines: false }
            );
            inspector._findings = [
                { file: 'core/SelfEditor.js', line: 5, label: 'ESLINT_no-undef', text: 'immutable', priority: 0.92, kind: 'eslint', baselineErrors: 1 },
                { file: 'core/Low.js', line: 10, label: 'TODO', text: '// TODO: later', priority: 0.65 },
                { file: 'core/VonStrata.js', line: 46, label: 'ESLINT_no-undef', text: "'ValueError' is not defined", priority: 0.92, kind: 'eslint', baselineErrors: 1 }
            ];
            inspector.inspect = jest.fn(async () => inspector._findings);

            const proposed = await inspector.inspectAndPropose({ maxProposals: 3 });
            expect(proposed).toHaveLength(1);
            expect(onCuriosityInsight).toHaveBeenCalledTimes(1);
            expect(onCuriosityInsight).toHaveBeenCalledWith(
                'core/VonStrata.js',
                expect.stringContaining('Resolve ESLINT_no-undef'),
                expect.objectContaining({
                    startLine: 31,
                    endLine: 71,
                    defectType: 'eslint',
                    baselineErrors: 1
                })
            );
        });
    });

    describe('isTrivialDiff Filter', () => {
        test('rejects identical, CRLF-only, blank-line-only, and comment-only diffs while accepting logic and string-URL edits', () => {
            const base = 'export function fn() {\n    // comment 1\n    return 1;\n}\n';
            expect(isTrivialDiff(base, base)).toEqual({ trivial: true, reason: 'identical' });
            expect(isTrivialDiff(base.replace(/\n/g, '\r\n'), base)).toEqual({ trivial: true, reason: 'crlf_only' });
            expect(isTrivialDiff(base, 'export function fn() {\n\n    // different comment /* block */\n    return   1;\n}\n')).toEqual({
                trivial: true,
                reason: 'whitespace_or_comment_only'
            });

            expect(isTrivialDiff(base, 'export function fn() {\n    return 2;\n}\n').trivial).toBe(false);

            const urlA = 'export const URL_A = "https://example.com/a";\n';
            const urlB = 'export const URL_A = "https://example.com/b";\n';
            expect(isTrivialDiff(urlA, urlB).trivial).toBe(false);

            const spaceStrA = 'export const S = "a b";\n';
            const spaceStrB = 'export const S = "a   b";\n';
            expect(isTrivialDiff(spaceStrA, spaceStrB).trivial).toBe(false);
        });
    });

    describe('Strict delta > 0 Proof Gate & Unlimited Local Cap', () => {
        test('rejects zero-delta autonomous proposals and accepts verified ESLint defect elimination', async () => {
            const prevReq = process.env.MAX_RSI_REQUIRE_PROOF;
            process.env.MAX_RSI_REQUIRE_PROOF = 'true';

            try {
                const rollback = jest.fn(async () => {});
                const proposalsFile = path.join(tmpDir, 'pending.json');

                // Case 1: Clean file (0 ESLint errors, no failing baseline test) -> zero-delta autonomous edit rejected
                const cleanOrig = 'export function add(a, b) {\n    return a + b;\n}\n';
                const cleanChanged = 'export function add(a, b) {\n    return Number(a) + Number(b);\n}\n';
                const engineZero = new SelfImprovementEngine({
                    config: { proposalsFile },
                    selfEditor: {
                        findUnitTest: () => 'test/unit/core/Clean.test.js',
                        readSource: async () => ({ code: cleanOrig }),
                        proposeEdit: async () => cleanChanged,
                        stage: async () => {},
                        validate: async () => ({ ok: true, testFile: 'test/unit/core/Clean.test.js', testPassed: true, durationMs: 10 }),
                        diff: async () => ({ diff: '-return a + b;\n+return Number(a) + Number(b);', changes: 1, addedLines: 1 }),
                        extractTargetWindow: () => ({ startLine: 1, endLine: 3 }),
                        rollback
                    },
                    heartbeat: { emit: () => {} }
                });

                const resZero = await engineZero._generateProposal(
                    'core/Clean.js',
                    'Cast args to Number',
                    'speculative edit',
                    'no error existed',
                    'curiosity_auto',
                    0.75,
                    {}
                );
                expect(resZero).toBeNull();
                expect(rollback).toHaveBeenCalledWith('core/Clean.js');

                // Case 2: Buggy file (1 ESLint no-undef error -> 0 errors) -> verified proof attached
                const buggyOrig = 'export function failFn() {\n    throw new ValueError("bad");\n}\n';
                const fixedCode = 'export function failFn() {\n    throw new TypeError("bad");\n}\n';
                const engineProof = new SelfImprovementEngine({
                    config: { proposalsFile },
                    selfEditor: {
                        findUnitTest: () => 'test/unit/core/VonStrata.test.js',
                        readSource: async () => ({ code: buggyOrig }),
                        proposeEdit: async () => fixedCode,
                        stage: async () => {},
                        validate: async () => ({ ok: true, testFile: 'test/unit/core/VonStrata.test.js', testPassed: true, durationMs: 12 }),
                        diff: async () => ({ diff: '-ValueError\n+TypeError', changes: 1, addedLines: 1 }),
                        extractTargetWindow: () => ({ startLine: 1, endLine: 3 }),
                        rollback: async () => {}
                    },
                    heartbeat: { emit: () => {} }
                });

                const resProof = await engineProof._generateProposal(
                    'core/VonStrata.js',
                    'Replace undefined ValueError with TypeError',
                    'ESLINT_no-undef',
                    'Fix ReferenceError',
                    'curiosity_auto',
                    0.92,
                    {}
                );
                expect(resProof).not.toBeNull();
                expect(resProof.proof).toEqual(expect.objectContaining({
                    verified: true,
                    type: 'eslint_defect_removed',
                    delta: 1,
                    errorsBefore: 1,
                    errorsAfter: 0
                }));
            } finally {
                if (prevReq === undefined) delete process.env.MAX_RSI_REQUIRE_PROOF;
                else process.env.MAX_RSI_REQUIRE_PROOF = prevReq;
            }
        });

        test('evaluateProposalAutonomously enforces Anti-Theatre Gate on delta=0 proposals and supports unlimited daily cap', async () => {
            const proposalsFile = path.join(tmpDir, 'pending_cap.json');
            const engine = new SelfImprovementEngine({
                config: { proposalsFile },
                brain: { _ready: true, think: async () => ({ text: '{"approved":true,"riskSeverity":0.1,"rationale":"ok"}' }) }
            });

            const rejectedTheatre = await engine.evaluateProposalAutonomously({
                file: 'core/Demo.js',
                testPassed: true,
                proof: { verified: false, type: 'none', delta: 0 }
            });
            expect(rejectedTheatre.approved).toBe(false);
            expect(rejectedTheatre.unavailable).toBe(false);
            expect(rejectedTheatre.approver).toBe('Anti-Theatre Gate');

            const prevCap = process.env.MAX_DAILY_AUTO_RSI_CAP;
            try {
                for (let i = 0; i < 5; i++) engine._recordAutoApplyTimestamp();

                process.env.MAX_DAILY_AUTO_RSI_CAP = 'unlimited';
                const unlimRes = await engine.evaluateProposalAutonomously({
                    file: 'core/Demo.js',
                    testPassed: true,
                    proof: { verified: true, type: 'eslint_defect_removed', delta: 1 }
                });
                expect(unlimRes.approved).toBe(true);

                process.env.MAX_DAILY_AUTO_RSI_CAP = '0';
                const zeroRes = await engine.evaluateProposalAutonomously({
                    file: 'core/Demo.js',
                    testPassed: true,
                    proof: { verified: true, type: 'test_red_to_green', delta: 1 }
                });
                expect(zeroRes.approved).toBe(true);

                // Revert breaker remains strictly active even with unlimited daily cap
                engine.stats.reverted = 2;
                const revertBlocked = await engine.evaluateProposalAutonomously({
                    file: 'core/Demo.js',
                    testPassed: true,
                    proof: { verified: true, type: 'eslint_defect_removed', delta: 1 }
                });
                expect(revertBlocked.approved).toBe(false);
                expect(revertBlocked.unavailable).toBe(true);
                expect(revertBlocked.approver).toBe('RSI Circuit Breaker');
            } finally {
                if (prevCap === undefined) delete process.env.MAX_DAILY_AUTO_RSI_CAP;
                else process.env.MAX_DAILY_AUTO_RSI_CAP = prevCap;
            }
        });
    });

    describe('Scoped _autoGitCommit & AgentLoop Runtime Failure Sensor', () => {
        test('_autoGitCommit commits only scoped proposal files on feature branch and refuses main', async () => {
            const repo = path.join(tmpDir, 'repo');
            fs.mkdirSync(path.join(repo, 'core'), { recursive: true });
            fs.mkdirSync(path.join(repo, 'test', 'unit', 'core'), { recursive: true });

            const git = (...args) => execFileSync('git', args, { cwd: repo, encoding: 'utf8' });
            git('init');
            git('checkout', '-b', 'max/dev');
            git('config', 'user.name', 'MAX');
            git('config', 'user.email', 'max@local');

            fs.writeFileSync(path.join(repo, 'core', 'Demo.js'), 'export const x = 1;\n', 'utf8');
            fs.writeFileSync(path.join(repo, 'core', 'Unrelated.js'), 'export const keep = 1;\n', 'utf8');
            git('add', '--all');
            git('commit', '-m', 'chore: init');

            // Edit Demo.js + create new synthesized test + dirty Unrelated.js
            fs.writeFileSync(path.join(repo, 'core', 'Demo.js'), 'export const x = 2;\n', 'utf8');
            fs.writeFileSync(path.join(repo, 'test', 'unit', 'core', 'Demo.test.js'), 'test("ok", () => expect(2).toBe(2));\n', 'utf8');
            fs.writeFileSync(path.join(repo, 'core', 'Unrelated.js'), 'export const keep = 999;\n', 'utf8');

            const engine = new SelfImprovementEngine({
                config: { proposalsFile: path.join(tmpDir, 'pending_git.json') }
            });

            const prevCommitEnv = process.env.MAX_RSI_AUTO_GIT_COMMIT;
            process.env.MAX_RSI_AUTO_GIT_COMMIT = 'true';
            try {
                const res = await engine._autoGitCommit({
                    id: 'abc12345',
                    file: 'core/Demo.js',
                    synthesizedTestFile: 'test/unit/core/Demo.test.js',
                    instruction: 'Fix Demo export value',
                    testPassed: true,
                    testReceipt: 'PASS',
                    proof: { verified: true, summary: 'RED -> GREEN' }
                }, { repoRoot: repo, allowInTest: true });

                expect(res.committed).toBe(true);
                expect(res.branch).toBe('max/dev');
                expect(res.sha).toMatch(/^[0-9a-f]{4,}$/i);
                expect(res.files).toEqual(['core/Demo.js', 'test/unit/core/Demo.test.js']);

                const committedFiles = git('show', '--name-only', '--pretty=format:', 'HEAD').trim().split(/\r?\n/);
                expect(committedFiles).toContain('core/Demo.js');
                expect(committedFiles).toContain('test/unit/core/Demo.test.js');
                expect(committedFiles).not.toContain('core/Unrelated.js');

                // Unrelated file stays dirty outside the commit
                const dirty = git('status', '--short');
                expect(dirty).toContain('core/Unrelated.js');

                // Must refuse on main branch
                git('checkout', '-B', 'main');
                fs.writeFileSync(path.join(repo, 'core', 'Demo.js'), 'export const x = 3;\n', 'utf8');
                const mainRes = await engine._autoGitCommit({
                    id: 'def67890',
                    file: 'core/Demo.js',
                    instruction: 'Should refuse main',
                    testPassed: true,
                    proof: { verified: true, summary: 'ESLint errors 1 -> 0' }
                }, { repoRoot: repo, allowInTest: true });

                expect(mainRes.committed).toBe(false);
                expect(mainRes.reason).toBe('refused_branch:main');
            } finally {
                if (prevCommitEnv === undefined) delete process.env.MAX_RSI_AUTO_GIT_COMMIT;
                else process.env.MAX_RSI_AUTO_GIT_COMMIT = prevCommitEnv;
            }
        });

        test('AgentLoop._metaCorrect forwards recurring tool failures into selfImprovement.onRecurringFailure', async () => {
            const addGoal = jest.fn();
            const recordEarning = jest.fn();
            const onRecurringFailure = jest.fn(async () => null);
            const loop = new AgentLoop({
                goals: { addGoal },
                economics: { recordEarning },
                selfImprovement: { onRecurringFailure }
            });

            await loop._metaCorrect('shell', new Error('spawn ENOENT'), 'Tool failed 3 times');

            expect(addGoal).toHaveBeenCalledTimes(1);
            expect(onRecurringFailure).toHaveBeenCalledWith(
                expect.stringContaining('tools/ShellTool.js'),
                4,
                { file: 'tools/ShellTool.js' }
            );
        });
    });
});
