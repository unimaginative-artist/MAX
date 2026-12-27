// ═══════════════════════════════════════════════════════════════════════════
// ReactiveCodingLoop.js — Antigravity-style 4-tool reactive coding loop for MAX
//
// Replaces brittle upfront JSON planning on coding tasks with a tight reactive loop:
//   1. Scoped strictly to 4 coding tools: file, context, shell, git
//   2. Anti-Fake-Fix Gate: rejects prose claims ("I have fixed...") when 0 files
//      were actually modified on disk and forces TOOL:file:patch / TOOL:file:write.
//   3. Automatic Post-Edit Verification: runs `node --check` on every modified JS
//      file + optional verification/test command; on failure, feeds exact error tail
//      back to the model to repair until green.
//   4. Receipt-Backed Completion: never reports success without real file edit
//      receipts + passing post-edit verification.
// ═══════════════════════════════════════════════════════════════════════════

import path from 'node:path';
import { decodeToolTurnCalls, formatToolTurnFeedback } from './ToolTurnFormatter.js';
import { parseFailureDiagnostic } from './WarpExecutionBlock.js';
import { RepoMap } from './RepoMap.js';

export const CODING_TOOLS = Object.freeze(['file', 'context', 'shell', 'git']);

const PROSE_FIX_CLAIM_RE = /\b(?:i(?:'ve| have)?\s+(?:fixed|updated|patched|edited|modified|changed|created|written|resolved|corrected|implemented)|has been\s+(?:fixed|updated|patched|modified|created)|fixed it to|changed it to)\b/i;
const CODING_MUTATION_TASK_RE = /\b(?:fix|patch|edit|update|modify|change|refactor|implement|create|write|export|add\s+(?:a\s+|an\s+)?(?:helper|test|unit\s+test|jest\s+test|function|method|option|endpoint|feature|fix)|bug)\b/i;
const JS_FILE_RE = /\.(?:[cm]?js)$/i;

/**
 * Detect when a model claims in prose to have edited/fixed code without
 * actually executing any file mutation tool.
 */
export function detectUnbackedFixClaim(response, { modifiedFilesCount = 0, requiresEdit = false } = {}) {
    if (modifiedFilesCount > 0) return { unbacked: false, reason: null };
    const text = String(response || '');
    if (PROSE_FIX_CLAIM_RE.test(text)) {
        return { unbacked: true, reason: 'prose_claims_edit_without_tool_receipt' };
    }
    if (requiresEdit) {
        return { unbacked: true, reason: 'coding_task_finished_without_any_file_edit' };
    }
    return { unbacked: false, reason: null };
}

export function buildReactiveCodingSystemPrompt({ cwd = process.cwd(), verifyCommand = null } = {}) {
    const verifyLine = verifyCommand
        ? `\nAfter editing, verify with: TOOL:shell:run:{"command":"${verifyCommand}"}`
        : '\nAfter editing a JS file, verify syntax with `node --check <file>` and run relevant tests.';

    return `You are MAX, an autonomous senior software engineer working in: ${cwd}
Available tools (ONLY these 4 tools — emit exact TOOL: lines with REAL file paths, NEVER placeholder dots):
- TOOL:file:read:{"filePath":"core/example.js","startLine":1,"endLine":120}
- TOOL:file:grep:{"pattern":"functionName"}
- TOOL:file:list:{"directory":"."}
- TOOL:file:patch:{"filePath":"core/example.js","search":"exact old lines","replace":"exact new lines"}
- TOOL:file:write:{"filePath":"core/newFile.js","content":"full file text"}
- TOOL:context:page_lines:{"filePath":"core/example.js","startLine":1,"endLine":80}
- TOOL:shell:run:{"command":"node --check core/example.js"}
- TOOL:git:diff:{}

STRICT ENGINEERING LOOP:
1. Read the target file first before editing.
2. Make surgical edits using TOOL:file:patch (or TOOL:file:write for new files) with the REAL file path from the user request. NEVER claim you fixed a file in prose without emitting TOOL:file:patch or TOOL:file:write first.${verifyLine}
3. If syntax check or tests fail, read the exact error, patch the code, and re-run until green.
4. Only give your final summary AFTER the edit succeeded and verification passed.`;
}

export class ReactiveCodingLoop {
    constructor({
        tools = null,
        think = null,
        cwd = process.cwd(),
        maxIterations = 10,
        maxProtocolNudges = 3
    } = {}) {
        this.tools = tools;
        this.think = think;
        this.cwd = cwd;
        this.maxIterations = maxIterations;
        this.maxProtocolNudges = maxProtocolNudges;
    }

    async _runAutoCheck(filePath, cwd = this.cwd) {
        if (!JS_FILE_RE.test(String(filePath || ''))) return null;
        if (!this.tools) return null;
        const resolved = this.tools.resolveCall('shell', 'run');
        if (!resolved.success) return null;
        const safeFile = String(filePath).replace(/"/g, '');
        const cmd = `node --check "${safeFile}"`;
        const tr = await this.tools.execute('shell', 'run', { command: cmd, cwd });
        const ok = tr?.success === true && (tr.exitCode === 0 || tr.exitCode === undefined);
        return {
            tool: 'shell',
            action: 'run',
            autoCheck: true,
            command: cmd,
            params: { command: cmd },
            success: ok,
            result: tr,
            ...(ok ? {} : { error: tr?.stderr || tr?.error || 'Syntax check failed' })
        };
    }

    async _runVerifyCommand(verifyCommand, cwd = this.cwd) {
        if (!verifyCommand || !this.tools) return null;
        const resolved = this.tools.resolveCall('shell', 'run');
        if (!resolved.success) return null;
        const tr = await this.tools.execute('shell', 'run', { command: verifyCommand, cwd });
        const ok = tr?.success === true && (tr.exitCode === 0 || tr.exitCode === undefined);
        return {
            tool: 'shell',
            action: 'run',
            autoVerify: true,
            command: verifyCommand,
            params: { command: verifyCommand },
            success: ok,
            result: tr,
            ...(ok ? {} : { error: tr?.stderr || tr?.stdout || tr?.error || 'Verification command failed' })
        };
    }

    /**
     * Execute a coding task through the reactive Read -> Patch -> Verify -> Repair loop.
     */
    async run(taskPrompt, {
        cwd = this.cwd,
        verifyCommand = null,
        requiresEdit = CODING_MUTATION_TASK_RE.test(String(taskPrompt || '')),
        maxIterations = this.maxIterations,
        turnTimeoutMs = 180_000,
        totalTimeoutMs = 480_000,
        onProgress = null,
        signal = null
    } = {}) {
        if (!this.tools || typeof this.think !== 'function') {
            throw new Error('ReactiveCodingLoop requires both tools and think function');
        }

        const activeCwd = cwd || this.cwd;
        const mentionedFiles = [...new Set(String(taskPrompt || '').match(/\b(?:core|tools|server|memory|scripts|test)\/[a-zA-Z0-9_./-]+\.[a-z]{1,5}\b/g) || [])];
        const primaryTarget = mentionedFiles[0] || 'the target file';
        const systemPrompt = buildReactiveCodingSystemPrompt({ cwd: activeCwd, verifyCommand });
        let repoMapBlock = '';
        try {
            const mapper = new RepoMap({ rootDir: activeCwd });
            repoMapBlock = mapper.buildForTask(taskPrompt, { maxFiles: 6, maxChars: 1100 });
        } catch {}
        const startHint = mentionedFiles.length > 0
            ? `\n\nBegin immediately by reading ${primaryTarget} using:\nTOOL:file:read:{"filePath":"${primaryTarget}","startLine":1,"endLine":120}`
            : '';
        const messages = [
            { role: 'system', content: systemPrompt },
            { role: 'user', content: `${String(taskPrompt || '')}${repoMapBlock ? `\n\n${repoMapBlock}` : ''}${startHint}` }
        ];

        const receipts = [];
        const modifiedFiles = new Set();
        const readCounts = new Map();
        const failedCommandCounts = new Map();
        let lastEditIdx = -1;
        let lastVerifyPassed = false;
        let protocolNudges = 0;
        let finalResponse = '';
        let iterations = 0;
        const loopStart = Date.now();

        for (let iter = 1; iter <= maxIterations; iter++) {
            if (signal?.aborted || (totalTimeoutMs > 0 && Date.now() - loopStart > totalTimeoutMs)) {
                return {
                    success: false,
                    reason: signal?.aborted ? 'aborted' : 'timeout',
                    iterations,
                    modifiedFiles: [...modifiedFiles],
                    receipts,
                    finalResponse
                };
            }
            iterations = iter;
            if (typeof onProgress === 'function') {
                try {
                    onProgress({
                        iteration: iter,
                        maxIterations,
                        tool: 'model',
                        action: 'think',
                        modifiedFiles: [...modifiedFiles],
                        summary: `Step ${iter}/${maxIterations}: analyzing code & planning next tool call`
                    });
                } catch {}
            }

            let reply;
            try {
                const turnAbort = new AbortController();
                const turnTimer = setTimeout(() => turnAbort.abort(new Error(`Model turn timed out after ${Math.round(turnTimeoutMs / 1000)}s`)), turnTimeoutMs);
                const turnSignal = signal && typeof AbortSignal.any === 'function'
                    ? AbortSignal.any([signal, turnAbort.signal])
                    : turnAbort.signal;
                try {
                    reply = await this.think(messages, { systemPrompt, signal: turnSignal, iteration: iter });
                } finally {
                    clearTimeout(turnTimer);
                }
            } catch (thinkErr) {
                return {
                    success: false,
                    reason: /timed out|abort/i.test(thinkErr.message) ? 'timeout' : 'model_error',
                    error: thinkErr.message,
                    iterations,
                    modifiedFiles: [...modifiedFiles],
                    receipts,
                    finalResponse: thinkErr.message
                };
            }
            finalResponse = String(reply || '').trim();
            messages.push({ role: 'assistant', content: finalResponse });

            const { calls } = decodeToolTurnCalls(this.tools, finalResponse);

            // ── No tool calls emitted: run completion & anti-fake-fix gates ──
            if (calls.length === 0) {
                const fakeCheck = detectUnbackedFixClaim(finalResponse, {
                    modifiedFilesCount: modifiedFiles.size,
                    requiresEdit
                });
                if (fakeCheck.unbacked && protocolNudges < this.maxProtocolNudges) {
                    protocolNudges++;
                    const targetHint = mentionedFiles.length > 0
                        ? `Target file(s) from the request: ${mentionedFiles.join(', ')}. First read ${primaryTarget} if you have not read it yet, then patch ${primaryTarget} using real code.`
                        : 'Use the exact real file path from the user request.';
                    messages.push({
                        role: 'user',
                        content: `PROTOCOL GATE (${fakeCheck.reason}): You have NOT modified any file on disk yet. Do NOT describe the fix in prose and NEVER use placeholder strings like "..." or "<path>". ${targetHint} Emit a real TOOL:file:read or TOOL:file:patch call right now.`
                    });
                    continue;
                }

                // If files were edited and verifyCommand is required but hasn't passed since last edit, run it now!
                if (modifiedFiles.size > 0 && verifyCommand && !lastVerifyPassed) {
                    const vReceipt = await this._runVerifyCommand(verifyCommand, activeCwd);
                    if (vReceipt) {
                        receipts.push(vReceipt);
                        if (vReceipt.success) {
                            lastVerifyPassed = true;
                        } else if (iter < maxIterations) {
                            const formatted = formatToolTurnFeedback(vReceipt, { mode: 'agent' });
                            messages.push({
                                role: 'user',
                                content: `VERIFICATION FAILED (\`${verifyCommand}\`):\n${formatted}\n\nFix the failure using TOOL:file:patch right now, then we will re-verify.`
                            });
                            continue;
                        }
                    }
                }

                const hasUnresolvedEditCheck = modifiedFiles.size > 0 && verifyCommand && !lastVerifyPassed;
                const passed = (!requiresEdit || modifiedFiles.size > 0) && !hasUnresolvedEditCheck;
                return {
                    success: passed,
                    reason: passed ? 'verified_complete' : (modifiedFiles.size === 0 ? 'no_file_modified' : 'verification_failed'),
                    iterations,
                    modifiedFiles: [...modifiedFiles],
                    verifyPassed: verifyCommand ? lastVerifyPassed : true,
                    receipts,
                    finalResponse
                };
            }

            // ── Execute decoded tool calls (strictly scoped to CODING_TOOLS) ──
            const roundLines = [];
            let anyFailed = false;
            const newlyEditedJs = [];

            for (const call of calls) {
                const resolved = this.tools.resolveCall(call.toolName, call.actionName);
                const toolName = resolved.success ? resolved.toolName : call.toolName;
                const actionName = resolved.success ? resolved.action : call.actionName;
                const targetHint = call.params?.filePath || call.params?.path || call.params?.command || '';
                if (typeof onProgress === 'function') {
                    try {
                        onProgress({
                            iteration: iter,
                            maxIterations,
                            tool: toolName,
                            action: actionName,
                            target: String(targetHint).slice(0, 80),
                            modifiedFiles: [...modifiedFiles],
                            summary: `Step ${iter}/${maxIterations}: ${toolName}.${actionName}${targetHint ? ` (${String(targetHint).slice(0, 60)})` : ''}`
                        });
                    } catch {}
                }

                let tr;
                const rawPath = String(call.params?.filePath || call.params?.path || '').trim();
                const isPlaceholderPath = toolName === 'file'
                    && ['read', 'patch', 'write', 'replace'].includes(actionName)
                    && (!rawPath || /^\.{2,}$/.test(rawPath) || /^<.*>$/.test(rawPath));
                if (!resolved.success) {
                    tr = { success: false, error: resolved.error };
                } else if (isPlaceholderPath) {
                    tr = {
                        success: false,
                        error: `Invalid placeholder filePath "${rawPath}". Use the real relative path from the task (e.g. "${primaryTarget}").`
                    };
                } else if (!CODING_TOOLS.includes(toolName)) {
                    tr = { success: false, error: `Tool "${toolName}" is outside the 4-tool coding scope (${CODING_TOOLS.join(', ')}).` };
                } else {
                    tr = await this.tools.execute(toolName, actionName, {
                        ...call.params,
                        ...(toolName === 'shell' ? { cwd: activeCwd } : {})
                    });
                }

                const ok = tr?.success === true && (toolName !== 'shell' || actionName !== 'run' || tr.exitCode === 0 || tr.exitCode === undefined);
                if (!ok) anyFailed = true;

                const diagnostic = (!ok && toolName === 'shell' && actionName === 'run')
                    ? (tr?.diagnostic || parseFailureDiagnostic({
                        command: call.params?.command || '',
                        exitCode: tr?.exitCode ?? tr?.code ?? 1,
                        stdout: tr?.stdout || '',
                        stderr: tr?.stderr || tr?.error || ''
                    }))
                    : null;

                if (!ok && toolName === 'shell' && actionName === 'run' && call.params?.command) {
                    const sig = String(call.params.command).trim();
                    failedCommandCounts.set(sig, (failedCommandCounts.get(sig) || 0) + 1);
                }

                const filePath = call.params?.filePath || call.params?.path || tr?.path || null;
                const receipt = {
                    tool: toolName,
                    action: actionName,
                    filePath,
                    params: call.params,
                    success: ok,
                    result: tr,
                    ...(diagnostic ? { diagnostic } : {}),
                    ...(ok ? {} : { error: tr?.error || tr?.stderr || 'Tool failed' })
                };
                receipts.push(receipt);

                if (ok && toolName === 'file' && actionName === 'read' && filePath) {
                    readCounts.set(filePath, (readCounts.get(filePath) || 0) + 1);
                }

                if (ok && toolName === 'file' && ['patch', 'write', 'replace'].includes(actionName) && filePath) {
                    modifiedFiles.add(filePath);
                    lastEditIdx = receipts.length - 1;
                    lastVerifyPassed = false;
                    if (JS_FILE_RE.test(filePath)) newlyEditedJs.push(filePath);
                }

                if (ok && toolName === 'shell' && actionName === 'run' && verifyCommand && lastEditIdx >= 0) {
                    const ranCmd = String(call.params?.command || '').trim();
                    if (ranCmd === verifyCommand.trim() || ranCmd.includes(verifyCommand.trim())) {
                        lastVerifyPassed = true;
                    }
                }

                const formatted = formatToolTurnFeedback(receipt, { mode: 'agent' });
                roundLines.push(`${call.raw.slice(0, 120)}\n→ ${formatted}`);
            }

            // ── Automatic readback + syntax check on every newly modified JS file ──
            for (const jsFile of newlyEditedJs) {
                try {
                    const rb = await this.tools.execute('file', 'read', { filePath: jsFile });
                    if (rb?.success) {
                        receipts.push({
                            tool: 'file',
                            action: 'read',
                            autoReadback: true,
                            filePath: jsFile,
                            params: { filePath: jsFile },
                            success: true,
                            result: rb
                        });
                    }
                } catch {}
                const checkReceipt = await this._runAutoCheck(jsFile, activeCwd);
                if (checkReceipt) {
                    receipts.push(checkReceipt);
                    if (!checkReceipt.success) {
                        anyFailed = true;
                        roundLines.push(`AUTO_CHECK (${checkReceipt.command})\n→ ${formatToolTurnFeedback(checkReceipt, { mode: 'agent' })}`);
                    } else {
                        roundLines.push(`AUTO_CHECK (${checkReceipt.command})\n→ {"success":true,"syntax":"valid"}`);
                    }
                }
            }

            // ── Automatic verification command after clean edit if syntax passed ──
            if (newlyEditedJs.length > 0 && !anyFailed && verifyCommand && !lastVerifyPassed) {
                const vReceipt = await this._runVerifyCommand(verifyCommand, activeCwd);
                if (vReceipt) {
                    receipts.push(vReceipt);
                    if (vReceipt.success) {
                        lastVerifyPassed = true;
                        roundLines.push(`AUTO_VERIFY (${vReceipt.command})\n→ {"success":true,"exitCode":0,"stdout":${JSON.stringify(String(vReceipt.result?.stdout || '').slice(0, 800))}}`);
                    } else {
                        anyFailed = true;
                        roundLines.push(`AUTO_VERIFY (${vReceipt.command}) FAILED\n→ ${formatToolTurnFeedback(vReceipt, { mode: 'agent' })}`);
                    }
                }
            }

            const totalReads = [...readCounts.values()].reduce((a, b) => a + b, 0);
            const repeatedReadFile = [...readCounts.entries()].find(([, c]) => c >= 3)?.[0] || null;
            const forceEditNow = requiresEdit && modifiedFiles.size === 0 && (Boolean(repeatedReadFile) || totalReads >= 4);

            // Compact older TOOL RESULTS messages so 4096-ctx local GPU keeps the system prompt + latest reads intact
            if (messages.length > 6) {
                for (let m = 2; m < messages.length - 3; m++) {
                    if (messages[m]?.role === 'user' && String(messages[m].content || '').startsWith('TOOL RESULTS:') && messages[m].content.length > 600) {
                        const firstLine = messages[m].content.split('\n').slice(0, 2).join(' ').slice(0, 160);
                        messages[m] = { role: 'user', content: `[Compacted earlier tool output: ${firstLine} ...]` };
                    }
                }
            }

            const latestDiagnostic = [...receipts].reverse().find(r => !r.success && r.diagnostic)?.diagnostic || null;
            const repeatedFailedCmd = [...failedCommandCounts.entries()].find(([, c]) => c >= 2)?.[0] || null;
            const diagnosticNote = latestDiagnostic
                ? `\nDIAGNOSTIC: [${latestDiagnostic.errorType}] ${latestDiagnostic.message}` +
                  (latestDiagnostic.locations?.length ? ` @ ${latestDiagnostic.locations.join(', ')}` : '') +
                  `\nNEXT ACTION: ${latestDiagnostic.suggestedAction}` +
                  (repeatedFailedCmd ? `\nDO NOT repeat "${repeatedFailedCmd}" unchanged — modify code or change approach first.` : '')
                : '';

            const nextGuidance = anyFailed
                ? `At least one step or verification failed.${diagnosticNote}\nFix the root cause with TOOL:file:patch, then re-verify.`
                : forceEditNow
                    ? `STOP READING — you have already read ${[...readCounts.keys()].join(', ')} (${totalReads} reads, 0 edits). Do NOT call file:read again. Emit TOOL:file:patch on ${primaryTarget} RIGHT NOW to apply the requested change.`
                    : (modifiedFiles.size > 0 && (!verifyCommand || lastVerifyPassed))
                        ? 'Edit applied and verification passed. If no further changes are needed, give your concise final summary.'
                        : 'Continue with the next TOOL: call to complete the task.';

            messages.push({
                role: 'user',
                content: `TOOL RESULTS:\n${roundLines.join('\n\n')}\n\n${nextGuidance}`
            });
        }

        return {
            success: false,
            reason: 'max_iterations_exceeded',
            iterations,
            modifiedFiles: [...modifiedFiles],
            verifyPassed: lastVerifyPassed,
            receipts,
            finalResponse
        };
    }
}
