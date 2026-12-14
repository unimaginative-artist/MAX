import { AutonomyPolicy } from '../../../core/AutonomyPolicy.js';

import fs from 'fs';
import os from 'os';
import path from 'path';
import { setShellCwd, shellCwd, resolveShellCwd } from '../../../core/ShellCwd.js';
import { ShellTool } from '../../../tools/ShellTool.js';

describe('AutonomyPolicy', () => {
    describe('shell working directory & safe shell.cd', () => {
        let dir;
        const original = shellCwd();

        beforeAll(() => {
            dir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-shellcwd-'));
            fs.writeFileSync(path.join(dir, 'only_here.js'), 'console.log(1);\n');
        });

        afterAll(() => {
            setShellCwd(original);
            fs.rmSync(dir, { recursive: true, force: true });
        });

        it('checks a script in the persistent shell directory (after shell.cd), not process.cwd()', () => {
            const p = new AutonomyPolicy({ level: 'act' });
            setShellCwd(dir);
            expect(p.can('shell', 'run', { command: 'node only_here.js' }).allowed).toBe(true);
            setShellCwd(original);
        });

        it('checks a script in an explicit cwd', () => {
            const p = new AutonomyPolicy({ level: 'act' });
            expect(p.can('shell', 'run', { command: 'node only_here.js', cwd: dir }).allowed).toBe(true);
        });

        it('words a missing script as "not found", not as a policy refusal', () => {
            const p = new AutonomyPolicy({ level: 'act' });
            const d = p.can('shell', 'run', { command: 'node no_such_script_here.js', cwd: dir });
            expect(d.allowed).toBe(false);
            expect(d.notFound).toBe(true);
            expect(d.reason).toMatch(/^Not run: Script does not exist/);
            expect(d.reason).not.toMatch(/policy/i);
        });

        it('rejects quote injection in shell.cd', async () => {
            const res = await ShellTool.actions.cd({ path: '." && echo pwned' });
            expect(res.success).toBe(false);
            expect(res.error).toMatch(/Invalid directory path/);
        });

        it('resolveShellCwd: explicit cwd wins, otherwise the shell directory', () => {
            setShellCwd(dir);
            expect(resolveShellCwd()).toBe(path.resolve(dir));
            expect(resolveShellCwd(original)).toBe(path.resolve(original));
            setShellCwd(original);
        });
    });
    test('inspection mode permits reads but cannot mutate repository files', () => {
        const policy = new AutonomyPolicy({ level: 'self_edit' });
        expect(policy.can('file', 'read', {}, { mode: 'inspect' }).allowed).toBe(true);
        expect(policy.can('file', 'write', { filePath: 'scratch/example.js' }, { mode: 'inspect' }).allowed).toBe(false);
        expect(policy.can('git', 'push', {}, { mode: 'inspect' }).allowed).toBe(false);
        expect(policy.can('self_evolution', 'commit', {}, { mode: 'inspect' }).allowed).toBe(false);
    });
    describe('read actions', () => {
        it('allows file.read at every level except off', () => {
            for (const level of ['observe', 'suggest', 'act', 'self_edit']) {
                const p = new AutonomyPolicy({ level });
                expect(p.can('file', 'read', {}).allowed).toBe(true);
            }
        });

        it('blocks all agent actions when level is off', () => {
            const p = new AutonomyPolicy({ level: 'off' });
            expect(p.can('file', 'read', {}, { source: 'agent' }).allowed).toBe(false);
        });

        it('allows ui-sourced actions even when level is off', () => {
            const p = new AutonomyPolicy({ level: 'off' });
            expect(p.can('file', 'read', { __source: 'ui' }).allowed).toBe(true);
        });
    });

    describe('write actions', () => {
        it('blocks file.write at observe level', () => {
            const p = new AutonomyPolicy({ level: 'observe' });
            expect(p.can('file', 'write', { filePath: 'src/foo.js' }).allowed).toBe(false);
        });

        it('allows file.write at act level', () => {
            const p = new AutonomyPolicy({ level: 'act' });
            expect(p.can('file', 'write', { filePath: 'src/foo.js' }).allowed).toBe(true);
        });
    });

    describe('external send', () => {
        it('blocks discord.send when externalSend is false', () => {
            const p = new AutonomyPolicy({ level: 'act', externalSend: false });
            expect(p.can('discord', 'send', {}).allowed).toBe(false);
        });

        it('allows discord.send when externalSend is true', () => {
            const p = new AutonomyPolicy({ level: 'act', externalSend: true });
            expect(p.can('discord', 'send', {}).allowed).toBe(true);
        });
    });

    describe('stats tracking', () => {
        it('increments checked, allowed, blocked counters correctly', () => {
            const p = new AutonomyPolicy({ level: 'observe' });
            p.can('file', 'read', {});
            p.can('file', 'write', { filePath: 'x.js' });
            expect(p.stats.checked).toBe(2);
            expect(p.stats.allowed).toBe(1);
            expect(p.stats.blocked).toBe(1);
        });

        it('records lastDecision with tool/action/allowed/ts', () => {
            const p = new AutonomyPolicy({ level: 'act' });
            p.can('shell', 'run', { command: 'ls' });
            expect(p.stats.lastDecision.tool).toBe('shell');
            expect(p.stats.lastDecision.action).toBe('run');
            expect(typeof p.stats.lastDecision.ts).toBe('number');
        });
    });
});
