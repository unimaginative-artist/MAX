// ═══════════════════════════════════════════════════════════════════════════
// WarpExecutionBlock.js — Warp-style command/search execution blocks,
// read-only vs. confirmation safety classifier, and structured failure
// diagnostics for MAX.
// ═══════════════════════════════════════════════════════════════════════════

import path from 'node:path';

// eslint-disable-next-line no-control-regex
const ANSI_RE = /\x1B\[[0-9;]*[A-Za-z]/g;

const NOISE_LINE_PATTERNS = [
    /^\(node:\d+\)\s+ExperimentalWarning:\s+VM Modules/i,
    /^\(Use `node --trace-warnings/i,
    /^warning:\s+in the working copy of '.+',\s+(?:LF|CRLF) will be replaced/i,
    /^Microsoft Windows \[Version /i,
    /^\(c\) Microsoft Corporation\./i,
    /^[A-Za-z]:[\\/].*>\s*$/,
    /__EXIT_CODE_|__MAX_SHELL_DONE_/
];

const BLOCKED_COMMAND_PATTERNS = [
    /\brm\s+-[a-z]*r[a-z]*f[a-z]*\s+[\/~]/i,
    /\brm\s+-[a-z]*f[a-z]*r[a-z]*\s+[\/~]/i,
    /\bformat\s+[a-z]:(?:\s|$)/i,
    /\bdel\s+\/[fqs]\s+\/[fqs]\s+\/[fqs]\b/i,
    /\bmkfs\b/i,
    /:\(\)\s*\{.*:\|.*&.*\}/,
    /\bdd\s+if=\/dev\/zero\b/i,
    /\b(?:shutdown|halt|reboot|poweroff)\b/i,
    />\s*\/dev\/sd[a-z]/i,
    /\b(?:curl|wget)\b.*\|\s*(?:ba)?sh\b/i
];

const CONFIRMATION_REQUIRED_PATTERNS = [
    { re: /\b(?:rm|rmdir|unlink)\b/i, reason: 'destructive_file_delete' },
    { re: /\b(?:del|erase|Remove-Item)\b/i, reason: 'destructive_file_delete' },
    { re: /\bgit\s+reset\s+--hard\b/i, reason: 'destructive_git_reset' },
    { re: /\bgit\s+clean\s+-[a-z]*f/i, reason: 'destructive_git_clean' },
    { re: /\bgit\s+push\b[^\n]*(?:--force|-f\b|--force-with-lease)/i, reason: 'force_git_push' },
    { re: /\b(?:taskkill|Stop-Process|kill|pkill|killall)\b/i, reason: 'process_or_service_kill' },
    { re: /\b(?:npm|pnpm|yarn)\s+(?:install|i|add|uninstall|remove)\b/i, reason: 'package_install_or_remove' },
    { re: /\b(?:pip|pip3|winget|choco|apt|brew)\s+(?:install|uninstall|remove)\b/i, reason: 'package_install_or_remove' }
];

const READ_ONLY_COMMAND_PATTERNS = [
    /^(?:rg|ripgrep)\b/i,
    /^git\s+(?:status|diff|log|show|branch|rev-parse|ls-files|grep)\b/i,
    /^(?:ls|dir|pwd|whoami|hostname|which|where|Get-ChildItem|Select-String|Get-Location|Get-Date)\b/i,
    /^(?:cat|type|head|tail|wc|Get-Content)\b/i,
    /^node\s+(?:--check|--version|-v)\b/i,
    /^(?:npm|pnpm|yarn)\s+(?:--version|-v|ls|list)\b/i,
    /^npx\s+(?:tsc\s+--noEmit|eslint)\b/i
];

const SAFE_TEST_OR_CHECK_PATTERNS = [
    /^node\s+(?:--test|--experimental-vm-modules\s+[^\n]*jest)\b/i,
    /^(?:npm|pnpm|yarn)\s+(?:test|run\s+(?:test[\w:-]*|lint|typecheck|check|build))\b/i,
    /^(?:npx\s+jest|pytest|python\s+-m\s+(?:pytest|unittest|py_compile))\b/i
];

/**
 * Classify shell command safety into:
 *   - 'read_only'             -> auto-execute with zero friction
 *   - 'safe_verify'           -> auto-execute test/build/check commands
 *   - 'requires_confirmation' -> requires explicit operator confirmation (confirmed: true)
 *   - 'blocked'               -> always rejected
 *   - 'standard'              -> normal workspace command
 */
export function classifyCommandSafety(command, { cwd = process.cwd(), workspaceRoot = process.cwd() } = {}) {
    const cmd = String(command || '').trim();
    if (!cmd) {
        return { safetyClass: 'blocked', autoExecute: false, requiresConfirmation: false, reason: 'empty_command' };
    }

    for (const p of BLOCKED_COMMAND_PATTERNS) {
        if (p.test(cmd)) {
            return { safetyClass: 'blocked', autoExecute: false, requiresConfirmation: false, reason: `blocked_pattern:${p}` };
        }
    }

    // Check out-of-workspace shell redirections (e.g. > C:\Windows\... or > /etc/... or > ../outside)
    const redirectMatch = cmd.match(/(?:>>?|\bOut-File\b|\bSet-Content\b)\s+['"]?([^\s'"|;&]+)/i);
    if (redirectMatch) {
        const target = redirectMatch[1];
        const resolved = path.resolve(cwd || workspaceRoot, target);
        const rootResolved = path.resolve(workspaceRoot);
        if (!resolved.toLowerCase().startsWith(rootResolved.toLowerCase())) {
            return {
                safetyClass: 'requires_confirmation',
                autoExecute: false,
                requiresConfirmation: true,
                reason: `out_of_workspace_write:${target}`
            };
        }
    }

    for (const { re, reason } of CONFIRMATION_REQUIRED_PATTERNS) {
        if (re.test(cmd)) {
            return { safetyClass: 'requires_confirmation', autoExecute: false, requiresConfirmation: true, reason };
        }
    }

    // Chained commands with && / ; / | are only read_only if every segment is read_only
    const segments = cmd.split(/\s*(?:&&|\|\||;|\|)\s*/).map(s => s.trim()).filter(Boolean);
    const hasRedirection = /(?:^|[^2])>>?\s*[^\s]/.test(cmd);
    if (!hasRedirection && segments.length > 0 && segments.every(seg =>
        READ_ONLY_COMMAND_PATTERNS.some(p => p.test(seg)) ||
        /^(?:Select-Object|Where-Object|Sort-Object|Format-Table|Measure-Object|Out-String|ConvertTo-Json)\b/i.test(seg)
    )) {
        return { safetyClass: 'read_only', autoExecute: true, requiresConfirmation: false, reason: 'read_only_command' };
    }

    if (!hasRedirection && segments.length === 1 && SAFE_TEST_OR_CHECK_PATTERNS.some(p => p.test(segments[0]))) {
        return { safetyClass: 'safe_verify', autoExecute: true, requiresConfirmation: false, reason: 'verification_command' };
    }

    return { safetyClass: 'standard', autoExecute: true, requiresConfirmation: false, reason: 'workspace_command' };
}

/**
 * Strip ANSI escape codes and repetitive Node/Git/PowerShell noise lines.
 */
export function stripTerminalNoise(text) {
    const clean = String(text || '').replace(ANSI_RE, '');
    return clean
        .split(/\r?\n/)
        .filter(line => {
            const trimmed = line.trim();
            if (!trimmed) return false;
            return !NOISE_LINE_PATTERNS.some(p => p.test(trimmed));
        })
        .join('\n')
        .trim();
}

/**
 * Extract unique workspace/relative file paths and https:// URLs from command output.
 */
export function extractArtifactsFromOutput(text) {
    const raw = String(text || '').replace(ANSI_RE, '');
    const urls = [...new Set(raw.match(/https?:\/\/[^\s<>"')\]`]+/gi) || [])]
        .map(u => u.replace(/[.,;:!?]+$/, ''))
        .slice(0, 12);

    const pathMatches = raw.match(/\b(?:core|tools|server|memory|scripts|src|test|tests|docs|data)\/[a-zA-Z0-9_./-]+\.[a-zA-Z0-9]{1,8}\b/g) || [];
    const paths = [...new Set(pathMatches.map(p => p.replace(/\\/g, '/')))].slice(0, 20);

    return { extractedPaths: paths, extractedUrls: urls };
}

/**
 * Parse a failing command/test/build output into a compact structured diagnostic
 * with exact errorType, message, file:line location(s), and suggested next move.
 */
export function parseFailureDiagnostic({ command = '', exitCode = 1, stdout = '', stderr = '' } = {}) {
    if (exitCode === 0) return null;

    const cleanErr = stripTerminalNoise(stderr);
    const cleanOut = stripTerminalNoise(stdout);
    const combined = [cleanErr, cleanOut].filter(Boolean).join('\n');

    // 1. Identify primary error type & message
    let errorType = 'CommandError';
    let message = '';

    const specificErrorRe = /\b(SyntaxError|TypeError|ReferenceError|RangeError|AssertionError|SqliteError|Error)\b[:\s]+([^\n]{3,220})/;
    const errMatch = combined.match(specificErrorRe);
    if (errMatch) {
        errorType = errMatch[1];
        message = errMatch[2].trim();
    } else if (/\bFAIL\s+([^\n]{3,220})/.test(combined)) {
        errorType = 'TestFailure';
        message = combined.match(/\bFAIL\s+([^\n]{3,220})/)[1].trim();
    } else if (/ENOENT|no such file or directory|cannot find module/i.test(combined)) {
        errorType = 'MissingFileOrModule';
        message = (combined.match(/[^\n]*(?:ENOENT|no such file|cannot find module)[^\n]*/i)?.[0] || '').trim().slice(0, 220);
    } else if (/Expected:.*\n\s*Received:/i.test(combined)) {
        errorType = 'AssertionError';
        message = combined.match(/Expected:[^\n]+\n\s*Received:[^\n]+/i)?.[0].replace(/\s+/g, ' ').trim() || 'Assertion mismatch';
    } else {
        const lastLine = combined.split('\n').filter(Boolean).slice(-1)[0] || `Exited with code ${exitCode}`;
        message = lastLine.slice(0, 220);
    }

    // 2. Extract file:line[:col] locations (both POSIX and Windows paths)
    const locations = [];
    const locRe = /([a-zA-Z0-9_./\\-]+\.(?:[cm]?jsx?|tsx?|py|json|sh|ps1)):(\d+)(?::(\d+))?/g;
    let m;
    while ((m = locRe.exec(combined)) !== null && locations.length < 5) {
        const file = m[1].replace(/\\/g, '/').replace(/^.*?(?=(?:core|tools|server|memory|scripts|src|test|tests)\/)/, '');
        if (file.includes('node_modules/') || file.startsWith('node:internal')) continue;
        const loc = `${file}:${m[2]}${m[3] ? `:${m[3]}` : ''}`;
        if (!locations.includes(loc)) locations.push(loc);
    }

    // 3. Extract Expected / Received assertion details if present
    const expected = combined.match(/Expected:\s*([^\n]{1,120})/i)?.[1]?.trim() || null;
    const received = combined.match(/Received:\s*([^\n]{1,120})/i)?.[1]?.trim() || null;

    // 4. Generate concise actionable repair hint
    let suggestedAction = 'Inspect the error location, patch the root cause, and re-run with a corrected command or edit.';
    if (errorType === 'SyntaxError') {
        suggestedAction = `Open ${locations[0] || 'the modified file'}, fix the syntax error near that line, and re-run node --check.`;
    } else if (errorType === 'AssertionError' || errorType === 'TestFailure') {
        suggestedAction = `Inspect ${locations[0] || 'the failing test'} (expected ${expected || 'target'}, received ${received || 'actual'}), fix the implementation or assertion, and re-run the targeted test.`;
    } else if (errorType === 'MissingFileOrModule') {
        suggestedAction = 'Verify the exact file/import path with file:list or file:grep before retrying.';
    }

    return {
        command: String(command || '').slice(0, 160),
        exitCode,
        errorType,
        message,
        locations,
        ...(expected ? { expected } : {}),
        ...(received ? { received } : {}),
        suggestedAction
    };
}

function summarizeLines(text, maxChars = 600) {
    const clean = stripTerminalNoise(text);
    if (!clean) return '';
    if (clean.length <= maxChars) return clean;
    const head = clean.slice(0, Math.floor(maxChars * 0.55));
    const tail = clean.slice(clean.length - Math.floor(maxChars * 0.4));
    return `${head}\n[... ${clean.length - head.length - tail.length} chars omitted ...]\n${tail}`;
}

/**
 * Build a fast, inspectable Warp-style execution block for any shell command or search step.
 */
export function buildWarpExecutionBlock({
    command = '',
    query = null,
    cwd = process.cwd(),
    exitCode = 0,
    stdout = '',
    stderr = '',
    durationMs = 0,
    safetyClass = 'standard'
} = {}) {
    const ok = exitCode === 0;
    const stdoutSummary = summarizeLines(stdout, 600);
    const stderrSummary = summarizeLines(stderr, 400);
    const { extractedPaths, extractedUrls } = extractArtifactsFromOutput(`${stdout}\n${stderr}`);
    const diagnostic = ok ? null : parseFailureDiagnostic({ command: command || query, exitCode, stdout, stderr });

    return {
        id: `blk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        command: command || query || '',
        ...(query ? { query } : {}),
        cwd,
        exitCode,
        ok,
        safetyClass,
        durationMs: Math.max(0, Number(durationMs) || 0),
        stdoutSummary,
        stderrSummary,
        extractedPaths,
        extractedUrls,
        diagnostic,
        timestamp: new Date().toISOString()
    };
}
