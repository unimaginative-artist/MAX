#!/usr/bin/env node
// Real end-to-end production-path test (ZERO stubs, ZERO fakes):
//   runEngineering (EngineeringWorkspace + CandidateSandbox + CodingVerification + promote)
//     -> ReactiveCodingLoop (4-tool coding scope + anti-fake-fix + auto readback + auto node --check)
//     -> REAL FileTools + REAL ShellTool + REAL ToolRegistry
//     -> LIVE local Ollama (Qwen3.5-4B)
//
// Proves the EXACT code path MAX runs on Discord `mode: 'modify'` works end-to-end
// on a real git repo before the operator ever tests in Discord.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { ToolRegistry } from '../tools/ToolRegistry.js';
import { FileTools } from '../tools/FileTools.js';
import { ShellTool } from '../tools/ShellTool.js';
import { runEngineering, scopedCall, engineering } from '../core/EngineeringWorkspace.js';
import { ReactiveCodingLoop } from '../core/ReactiveCodingLoop.js';

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const MODEL = process.env.OLLAMA_MODEL || 'hf.co/HauhauCS/Qwen3.5-4B-Uncensored-HauhauCS-Aggressive:Q4_K_M';

function initTempGitRepo() {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-e2e-eng-'));
    fs.mkdirSync(path.join(dir, 'core'), { recursive: true });
    fs.mkdirSync(path.join(dir, 'test', 'unit'), { recursive: true });

    fs.writeFileSync(
        path.join(dir, 'package.json'),
        JSON.stringify({ name: 'e2e-sandbox', type: 'module', scripts: { test: 'node --test test/unit/sampleMath.test.js' } }, null, 2) + '\n'
    );
    fs.writeFileSync(
        path.join(dir, 'core', 'sampleMath.js'),
        'export function clamp(val, min, max) {\n    if (val < min) return max;\n    if (val > max) return max;\n    return val;\n}\n'
    );
    fs.writeFileSync(
        path.join(dir, 'test', 'unit', 'sampleMath.test.js'),
        'import test from "node:test";\nimport assert from "node:assert/strict";\nimport { clamp } from "../../core/sampleMath.js";\n\ntest("clamp respects min and max", () => {\n    assert.equal(clamp(-5, 0, 10), 0);\n    assert.equal(clamp(15, 0, 10), 10);\n    assert.equal(clamp(5, 0, 10), 5);\n});\n'
    );

    execSync('git init -q && git config user.email "max@local" && git config user.name "MAX" && git add . && git commit -q -m "init"', { cwd: dir });
    return dir;
}

async function thinkOllama(messages) {
    const res = await fetch(`${OLLAMA_URL}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            model: MODEL,
            stream: false,
            think: false,
            options: { temperature: 0.1, num_ctx: 4096, num_predict: 512 },
            messages
        })
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    const data = await res.json();
    return String(data?.message?.content || '').trim();
}

const repoDir = initTempGitRepo();
const prevCwd = process.cwd();
const t0 = Date.now();
console.log(`\n=== Live E2E Production Path Test (EngineeringWorkspace + ReactiveCodingLoop + Real FileTools/ShellTool) ===`);
console.log(`Repo: ${repoDir} | Model: ${MODEL}`);

try {
    // Build real ToolRegistry with REAL FileTools & ShellTool wrapped by EngineeringWorkspace.scopedCall
    const reg = new ToolRegistry();
    reg.register(FileTools);
    reg.register(ShellTool);
    const origExecute = reg.execute.bind(reg);
    reg.execute = async (toolName, action, params = {}) => {
        const scoped = scopedCall(toolName, action, params);
        return origExecute(toolName, action, scoped);
    };

    const codingLoop = new ReactiveCodingLoop({
        tools: reg,
        cwd: repoDir,
        think: thinkOllama,
        maxIterations: 8
    });

    const task = 'In core/sampleMath.js, fix the bug in clamp(val, min, max) so values below min return min instead of max, and run `node --test test/unit/sampleMath.test.js` to prove it passes.';
    const mockMax = { workspaceRoot: repoDir };

    const engResult = await runEngineering(mockMax, repoDir, { title: task }, async () => {
        const activeCwd = engineering.getStore()?.dir || repoDir;
        const rcl = await codingLoop.run(task, {
            cwd: activeCwd,
            requiresEdit: true,
            verifyCommand: 'node --test test/unit/sampleMath.test.js',
            onProgress: (p) => console.log(`  [Progress] ${p.summary}`)
        });
        return {
            success: rcl.success === true,
            state: rcl.success ? 'completed' : 'failed',
            reason: rcl.reason,
            summary: rcl.finalResponse || '',
            toolResults: rcl.receipts || [],
            modifiedFiles: rcl.modifiedFiles || []
        };
    });

    const promotedContent = fs.readFileSync(path.join(repoDir, 'core', 'sampleMath.js'), 'utf8');
    const testRunOut = execSync('node --test test/unit/sampleMath.test.js', { cwd: repoDir, encoding: 'utf8' });
    const passed = engResult?.promoted === true
        && engResult?.success === true
        && /if\s*\(\s*val\s*<\s*min\s*\)\s*return\s+min/.test(promotedContent)
        && /pass\s+1/i.test(testRunOut);

    console.log(`\nResult: ${passed ? 'PASS ✅' : 'FAIL ❌'} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
    console.log(`  promoted: ${engResult?.promoted} | files: ${(engResult?.verification?.promoted || []).join(', ') || 'none'}`);
    console.log(`  reason:   ${engResult?.reason || 'ok'}`);
    if (!passed) {
        console.error('  Promoted file content:\n', promotedContent);
        process.exit(1);
    }
    process.exit(0);
} catch (err) {
    console.error(`\nResult: FAIL ❌ (${((Date.now() - t0) / 1000).toFixed(1)}s) — ${err.message}`);
    process.exit(1);
} finally {
    try { process.chdir(prevCwd); } catch {}
    fs.rmSync(repoDir, { recursive: true, force: true });
}
