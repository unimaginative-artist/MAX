import { jest } from '@jest/globals';
import os   from 'os';
import path from 'path';
import fs   from 'fs';
import { Notifier }  from '../../../core/Notifier.js';
import { Scheduler } from '../../../core/Scheduler.js';

describe('Proactive Morning Briefing & After-the-Fact Receipts (Phase 3)', () => {
    const tmpDirs = [];

    function makeTempSchedConfig() {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-briefing-test-'));
        tmpDirs.push(dir);
        return {
            statePath:     path.join(dir, 'schedules.json'),
            userJobsPath:  path.join(dir, 'user_schedules.json'),
            snapshotsPath: path.join(dir, 'watch_snapshots.json')
        };
    }

    afterEach(() => {
        for (const dir of tmpDirs) {
            try { fs.rmSync(dir, { recursive: true, force: true }); } catch {}
        }
        tmpDirs.length = 0;
    });

    function makeNotifier({ cooldownMs = 0, dedupWindowMs = 5000 } = {}) {
        const notifier = new Notifier({ cooldownMs, dedupWindowMs });
        notifier._channelId = '279381115805106176';
        notifier._discord = {
            actions: {
                send: jest.fn(async () => ({ success: true })),
                sendDM: jest.fn(async () => ({ success: true }))
            }
        };
        return notifier;
    }

    test('buildBriefing renders governance, schedules/watchers, goals, and cluster state cleanly under 2000 chars', () => {
        const notifier = makeNotifier();
        const now = new Date(2026, 10, 24, 8, 0, 0, 0);
        const recentIso = new Date(now.getTime() - 3600_000).toISOString();
        const staleIso = new Date(now.getTime() - 48 * 3600_000).toISOString();

        const maxMock = {
            agentLoop: {
                judge: {
                    getRecentDecisions: () => [
                        { ts: recentIso, approved: true, judge: 'SOMA Queen (Machine A)', tool: 'git', action: 'commit' },
                        { ts: recentIso, approved: true, judge: 'MAX Adversarial Self-Judge', tool: 'shell', action: 'run' },
                        { ts: recentIso, approved: false, judge: 'Hard Safety Rail', tool: 'file', action: 'delete', reason: 'Deleting protected core file forbidden' },
                        { ts: staleIso, approved: true, judge: 'SOMA Queen (Machine A)', tool: 'git', action: 'push' }
                    ]
                }
            },
            scheduler: {
                stats: { watchChanges: 2 },
                listJobs: () => [
                    { id: 'watch_hn_a1b2', type: 'watch', label: 'Watch news.ycombinator.com', persistent: true, paused: false, completed: false, nextRunIn: '42m' },
                    { id: 'sched_audit_c3d4', type: 'execute', label: 'Daily test sweep', persistent: true, paused: true, completed: false, nextRunIn: 'paused' },
                    { id: 'curiosity-explore', type: 'curiosity', label: 'System built-in', persistent: false, paused: false, completed: false, nextRunIn: '12m' }
                ]
            },
            goals: {
                listActive: () => [{ title: 'Monitor repo health', status: 'pending' }]
            },
            outcomes: {
                getStats: () => ({ total: 20, success: 18 })
            },
            soma: { available: true },
            quantSentinel: { totalPolls: 120, signalsDetected: 3 },
            autonomy: { getWebTaint: () => null }
        };

        const report = notifier.buildBriefing(maxMock, now);
        expect(report).toContain('## MAX — Morning Briefing ·');
        expect(report).toContain('3 judged (2 approved · 1 denied | SOMA: 1, MAX: 1, Rails: 1)');
        expect(report).toContain('Veto: `file.delete` (Hard Safety Rail)');
        expect(report).toContain('1 active · 1 paused · 2 watch diff(s)');
        expect(report).toContain('watch_hn_a1b2');
        expect(report).toContain('Monitor repo health');
        expect(report).toContain('20 (90% success)');
        expect(report).toContain('SOMA Queen: online · Quant: 120 polls/3 sig · Web Security: clean');
        expect(report.length).toBeLessThanOrEqual(1900);

        // Minimal / empty max object should not throw
        const emptyReport = notifier.buildBriefing({}, now);
        expect(emptyReport).toContain('0 judged');
        expect(emptyReport).toContain('SOMA Queen: offline');

        // Huge inputs must stay capped below Discord's 2000-char limit
        const huge = notifier.buildBriefing({
            goals: { listActive: () => Array.from({ length: 10 }, (_, i) => ({ title: `G${i}_` + 'X'.repeat(300), status: 'pending' })) },
            scheduler: {
                listJobs: () => Array.from({ length: 10 }, (_, i) => ({
                    id: `sched_${i}_` + 'y'.repeat(120),
                    type: 'execute',
                    label: 'L'.repeat(200),
                    persistent: true,
                    paused: false,
                    nextRunIn: '10m'
                }))
            },
            agentLoop: {
                judge: {
                    getRecentDecisions: () => Array.from({ length: 5 }, (_, i) => ({
                        ts: recentIso,
                        approved: false,
                        judge: 'Hard Safety Rail',
                        tool: 'shell',
                        action: `act_${i}`,
                        reason: 'R'.repeat(300)
                    }))
                }
            }
        }, now);
        expect(huge.length).toBeLessThanOrEqual(1900);
    });

    test('briefing() respects enabled state and dispatches with DM option', async () => {
        const disabled = new Notifier({ cooldownMs: 0 });
        expect(await disabled.briefing({})).toBe(false);

        const notifier = makeNotifier();
        const sent = await notifier.briefing({ soma: { available: true } }, { dm: true, userId: '274247282096865282' });
        expect(sent).toBe(true);
        expect(notifier._discord.actions.sendDM).toHaveBeenCalledTimes(1);
        expect(notifier._discord.actions.sendDM.mock.calls[0][0].userId).toBe('274247282096865282');
        expect(notifier._discord.actions.sendDM.mock.calls[0][0].message).toContain('Morning Briefing');
    });

    test('sendReceipt formats outcomes concisely, deduplicates identical alerts, and never prompts /approve', async () => {
        const notifier = makeNotifier({ cooldownMs: 0, dedupWindowMs: 5000 });

        const ok = await notifier.sendReceipt({
            title: 'Scheduled Test Sweep',
            status: 'done',
            judge: 'SOMA Queen (Machine A)',
            toolsUsed: ['shell.run', 'git.commit'],
            summary: 'All 7 suites green.'
        });
        expect(ok).toBe(true);
        const msg = notifier._discord.actions.send.mock.calls[0][0].message;
        expect(msg).toContain('✅ **Scheduled Test Sweep**');
        expect(msg).toContain('Judge: SOMA Queen (Machine A)');
        expect(msg).toContain('Tools: shell.run, git.commit');
        expect(msg).not.toContain('/approve');

        // Identical duplicate within dedupWindow is dropped
        const dup = await notifier.sendReceipt({
            title: 'Scheduled Test Sweep',
            status: 'done',
            judge: 'SOMA Queen (Machine A)',
            toolsUsed: ['shell.run', 'git.commit'],
            summary: 'All 7 suites green.'
        });
        expect(dup).toBe(false);
        expect(notifier.stats.deduplicated).toBe(1);

        // Veto receipt
        const vetoed = await notifier.sendReceipt({
            title: 'Blocked Tainted Action',
            status: 'vetoed',
            judge: 'Hard Safety Rail',
            summary: 'Web taint lockout active'
        });
        expect(vetoed).toBe(true);
        expect(notifier._discord.actions.send.mock.calls[1][0].message).toContain('🛡️ **Blocked Tainted Action**');
    });

    test('onInsight skips direct-receipt sources to avoid double-spam while keeping proactive alerts', async () => {
        const notifier = makeNotifier({ cooldownMs: 0 });

        await notifier.onInsight({ source: 'scheduled_execute', label: 'Daily job', result: 'Completed cleanly' });
        await notifier.onInsight({ source: 'watcher', label: 'Watch diff', result: 'Completed diff' });
        await notifier.onInsight({ source: 'reminder', label: 'Rem', result: 'Completed reminder' });
        expect(notifier._discord.actions.send).not.toHaveBeenCalled();

        await notifier.onInsight({ source: 'proactive', label: 'Goal needs attention', result: '2 stale goals queued >7 days' });
        expect(notifier._discord.actions.send).toHaveBeenCalledTimes(1);
    });

    test('morning_briefing daily at 08:00 runs once per day via Scheduler', async () => {
        const cfg = makeTempSchedConfig();
        const notifier = makeNotifier();
        const max = { notifier, soma: { available: true } };
        const scheduler = new Scheduler(max, cfg);

        scheduler.addJob({
            id: 'morning_briefing',
            label: 'Morning Briefing (08:00)',
            at: '08:00',
            type: 'custom',
            handler: () => notifier.briefing(max)
        });

        const before = new Date(2026, 10, 24, 7, 50, 0, 0).getTime();
        const at8    = new Date(2026, 10, 24, 8, 2, 0, 0).getTime();
        const later  = new Date(2026, 10, 24, 14, 0, 0, 0).getTime();

        await scheduler._tick(before);
        await new Promise(r => setTimeout(r, 15));
        expect(notifier._discord.actions.send).toHaveBeenCalledTimes(0);

        await scheduler._tick(at8);
        await new Promise(r => setTimeout(r, 15));
        expect(notifier._discord.actions.send).toHaveBeenCalledTimes(1);

        await scheduler._tick(later);
        await new Promise(r => setTimeout(r, 15));
        expect(notifier._discord.actions.send).toHaveBeenCalledTimes(1);
    });
});
