// ═══════════════════════════════════════════════════════════════════════════
// ToolVerifierWorker.mjs — Isolated child-process ESM tool contract verifier
//
// Invoked by ToolCreator.verifyToolFile() so untrusted/generated tool modules
// are imported and inspected in a separate process before entering the main
// MAX daemon.
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const RESULT_PREFIX = '__TOOL_VERIFY_RESULT__:';
let emitted = false;

function emit(payload, exitCode) {
    if (emitted) return;
    emitted = true;
    const line = `\n${RESULT_PREFIX}${JSON.stringify(payload)}\n`;
    process.stdout.write(line, () => {
        process.exit(exitCode);
    });
}

process.on('uncaughtException', (err) => {
    emit({ ok: false, error: `Uncaught exception: ${err?.message || String(err)}` }, 1);
});

process.on('unhandledRejection', (reason) => {
    const msg = reason instanceof Error ? reason.message : String(reason);
    emit({ ok: false, error: `Unhandled rejection: ${msg}` }, 1);
});

async function main() {
    const [, , targetPath, expectedExportName = ''] = process.argv;

    if (!targetPath) {
        emit({ ok: false, error: 'Missing target tool file path' }, 1);
        return;
    }

    const resolvedPath = path.resolve(targetPath);
    if (!fs.existsSync(resolvedPath)) {
        emit({ ok: false, error: `Tool file not found: ${resolvedPath}` }, 1);
        return;
    }

    const fileUrl = pathToFileURL(resolvedPath).href;
    const mod = await import(fileUrl);

    let exportName = expectedExportName;
    let toolDef = null;

    if (expectedExportName) {
        if (!Object.prototype.hasOwnProperty.call(mod, expectedExportName) || !mod[expectedExportName]) {
            emit({ ok: false, error: `Expected export "${expectedExportName}" not found in module` }, 1);
            return;
        }
        toolDef = mod[expectedExportName];
    } else {
        const entry = Object.entries(mod).find(([, val]) => (
            val &&
            typeof val === 'object' &&
            typeof val.name === 'string' &&
            val.actions &&
            typeof val.actions === 'object'
        ));
        if (!entry) {
            emit({ ok: false, error: 'No valid tool object export found (expected { name, description, actions })' }, 1);
            return;
        }
        [exportName, toolDef] = entry;
    }

    if (!toolDef || typeof toolDef !== 'object' || Array.isArray(toolDef)) {
        emit({ ok: false, error: `Export "${exportName}" is not a tool definition object` }, 1);
        return;
    }

    if (typeof toolDef.name !== 'string' || !/^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/.test(toolDef.name)) {
        emit({ ok: false, error: `Invalid tool name "${String(toolDef.name)}" (must match /^[a-zA-Z][a-zA-Z0-9_-]{0,63}$/)` }, 1);
        return;
    }

    if (typeof toolDef.description !== 'string' || toolDef.description.trim().length === 0) {
        emit({ ok: false, error: `Tool "${toolDef.name}" must define a non-empty string description` }, 1);
        return;
    }

    if (!toolDef.actions || typeof toolDef.actions !== 'object' || Array.isArray(toolDef.actions)) {
        emit({ ok: false, error: `Tool "${toolDef.name}" must define an actions object` }, 1);
        return;
    }

    const actionEntries = Object.entries(toolDef.actions);
    const nonFnKeys = actionEntries.filter(([, fn]) => typeof fn !== 'function').map(([k]) => k);
    if (nonFnKeys.length > 0) {
        emit({ ok: false, error: `Tool "${toolDef.name}" has non-function action(s): ${nonFnKeys.join(', ')}` }, 1);
        return;
    }

    const actionNames = actionEntries.map(([k]) => k);
    if (actionNames.length === 0) {
        emit({ ok: false, error: `Tool "${toolDef.name}" must expose at least one action function` }, 1);
        return;
    }

    emit({
        ok: true,
        exportName,
        name: toolDef.name,
        description: toolDef.description,
        actions: actionNames
    }, 0);
}

main().catch((err) => {
    emit({ ok: false, error: err?.message || String(err) }, 1);
});
