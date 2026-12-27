import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ProjectLedger } from '../../core/ProjectLedger.js';
import { LongHorizonDirector } from '../../core/LongHorizonDirector.js';

describe('LongHorizonDirector & ProjectLedger — Month-long autonomous build & Step-Back Critic', () => {
    let tmpBase;
    let tmpRepo;

    beforeEach(() => {
        tmpBase = fs.mkdtempSync(path.join(os.tmpdir(), 'max-proj-ledger-'));
        tmpRepo = fs.mkdtempSync(path.join(os.tmpdir(), 'max-proj-repo-'));
        fs.mkdirSync(path.join(tmpRepo, 'core'), { recursive: true });
        fs.writeFileSync(path.join(tmpRepo, 'core', 'game.js'), 'export function tick() { return 1; }\n');
    });

    afterEach(() => {
        fs.rmSync(tmpBase, { recursive: true, force: true });
        fs.rmSync(tmpRepo, { recursive: true, force: true });
    });

    test('ProjectLedger persists roadmap atomically across restarts and formats compact brief', () => {
        const ledger = new ProjectLedger({ baseDir: tmpBase });
        ledger.create({
            projectId: 'neon-racer',
            name: 'Neon Racer',
            repoRoot: tmpRepo,
            vision: '2D HTML5 arcade racer with deterministic physics',
            invariants: ['60fps fixed timestep', 'zero external engine deps'],
            milestones: [
                {
                    id: 'M1',
                    title: 'Core Loop',
                    phases: [{ title: 'Implement tick()', targetFile: 'core/game.js' }]
                }
            ]
        });

        const reloaded = new ProjectLedger({ baseDir: tmpBase });
        const p = reloaded.get('neon-racer');
        expect(p).not.toBeNull();
        expect(p.name).toBe('Neon Racer');
        expect(p.invariants).toContain('60fps fixed timestep');

        const brief = reloaded.formatCompactBrief(p);
        expect(brief).toContain('PROJECT LEDGER: Neon Racer');
        expect(brief).toContain('M1');
        expect(brief.length).toBeLessThan(800);
    });

    test('triggers Step-Back Reality Audit after 2 consecutive failures and injects repair phase', async () => {
        const ledger = new ProjectLedger({ baseDir: tmpBase });
        ledger.create({
            projectId: 'drift-game',
            name: 'Drift Game',
            repoRoot: tmpRepo,
            vision: 'Physics platformer',
            testCommand: 'node --test',
            visualUrl: 'http://127.0.0.1:4000',
            milestones: [
                {
                    id: 'M1',
                    title: 'Physics',
                    phases: [
                        { title: 'Add gravity', prompt: 'Add gravity to core/game.js' },
                        { title: 'Add collision', prompt: 'Add collision to core/game.js' }
                    ]
                }
            ]
        });

        const mockCodingLoop = {
            run: async () => ({ success: false, reason: 'test_failed', error: 'Gravity assertion failed', modifiedFiles: [] })
        };
        const mockTools = {
            execute: async () => ({
                success: false,
                exitCode: 1,
                stderr: 'AssertionError: gravity expected 9.8 received 0\n    at core/game.js:4:3'
            })
        };

        const director = new LongHorizonDirector({
            ledger,
            codingLoop: mockCodingLoop,
            tools: mockTools,
            auditIntervalPhases: 3
        });

        const res = await director.runSession('drift-game', {
            maxPhasesPerSession: 2,
            verifyRuntime: async () => ({ ok: false, consoleErrors: 2, error: 'Canvas context null' })
        });

        expect(res.auditsRun.length).toBeGreaterThanOrEqual(1);
        expect(res.auditsRun[0].reason).toBe('consecutive_failures_drift_guard');
        expect(res.auditsRun[0].status).toBe('drifting');

        const updated = ledger.get('drift-game');
        expect(updated.knownBugs.some(b => b.includes('AssertionError'))).toBe(true);
        expect(updated.knownBugs.some(b => b.includes('Canvas context null'))).toBe(true);
        // Critic injected a repair phase at the front of M1!
        expect(updated.milestones[0].phases[0].id).toMatch(/^M1_FIX_/);
    });

    test('completes M1, runs milestone closeout audit, and automatically advances to M2', async () => {
        const ledger = new ProjectLedger({ baseDir: tmpBase });
        ledger.create({
            projectId: 'rpg-quest',
            name: 'RPG Quest',
            repoRoot: tmpRepo,
            vision: 'Turn-based RPG',
            testCommand: 'node --test',
            milestones: [
                {
                    id: 'M1',
                    title: 'Combat Core',
                    phases: [{ title: 'Implement turn loop', prompt: 'Build turn loop' }]
                },
                {
                    id: 'M2',
                    title: 'Inventory',
                    phases: [{ title: 'Implement inventory', prompt: 'Build inventory' }]
                }
            ]
        });

        const prompts = [];
        const mockCodingLoop = {
            run: async (prompt) => {
                prompts.push(prompt);
                return { success: true, reason: 'verified_complete', modifiedFiles: ['core/game.js'] };
            }
        };
        const mockTools = {
            execute: async () => ({ success: true, exitCode: 0, stdout: 'pass 1' })
        };

        const director = new LongHorizonDirector({
            ledger,
            codingLoop: mockCodingLoop,
            tools: mockTools,
            auditIntervalPhases: 5
        });

        const res = await director.runSession('rpg-quest', { maxPhasesPerSession: 2 });
        expect(res.executedPhases).toHaveLength(2);
        expect(res.executedPhases[0].milestoneId).toBe('M1');
        expect(res.executedPhases[1].milestoneId).toBe('M2');
        expect(res.auditsRun.some(a => a.reason === 'milestone_closeout_audit' && a.status === 'milestone_complete')).toBe(true);

        const finalProj = ledger.get('rpg-quest');
        expect(finalProj.milestones[0].status).toBe('completed');
        expect(finalProj.milestones[1].status).toBe('completed');
        expect(finalProj.completedPhasesTotal).toBe(2);
    });
});
