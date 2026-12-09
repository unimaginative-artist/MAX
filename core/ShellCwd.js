// ═══════════════════════════════════════════════════════════════════════════
// ShellCwd.js — the one working directory shell commands run in
//
// ShellTool keeps a persistent directory (moved by shell.cd). The policy check
// (AutonomyPolicy / CommandPolicyEngine / SwarmCoordinator) must resolve script
// paths against the SAME directory the command will run in, otherwise
// "node test.js" is checked in one folder and run in another. Both sides ask
// this module. No side effects at import (safe to import from policy code).
// ═══════════════════════════════════════════════════════════════════════════

import path from 'path';

let _shellCwd = process.cwd();

/** The persistent shell directory (starts at process.cwd()). */
export function shellCwd() {
    return _shellCwd;
}

/** Move the persistent shell directory (ShellTool.cd only). */
export function setShellCwd(dir) {
    _shellCwd = path.resolve(dir);
}

/**
 * The directory a shell command runs in: an explicit `cwd` (resolved like
 * before, against process.cwd()) or else the persistent shell directory.
 */
export function resolveShellCwd(cwd) {
    return cwd ? path.resolve(cwd) : _shellCwd;
}
