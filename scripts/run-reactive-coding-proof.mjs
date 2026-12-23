#!/usr/bin/env node
// Live proof of ReactiveCodingLoop against local Qwen3.5-4B on Machine B:
//   Test 1: chained_edit.fix_add_bug (the EXACT test that failed earlier!)
//   Test 2: read -> patch -> auto node --check -> auto `node test.mjs` verify

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { ReactiveCodingLoop } from '../core/ReactiveCodingLoop.js';
import { ToolRegistry } from '../tools/ToolRegistry.js';

const OLLAMA_URL = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
const MODEL = process.env.OLLAMA_MODEL || 'hf.co/HauhauCS/Qwen3.5-4B-Uncensored-HauhauCS-Aggressive:Q4_K_M';

function createSandboxTools(dir) {
    const safePath = (p) => {
        const target = path.resolve(dir, String(p || ''));
        if (!target.startsWith(path.resolve(dir))) throw new Error(`Path escapes sandbox: ${p}`);
        return target;
    };
    const reg = new ToolRegistry();
    reg.register({
        name: 'file',
        actions: {
            read: async ({ filePath, path: alt }) => {
                const p = safePath(filePath || alt);
                if (!fs.existsSync(p)) return { success: false, error: `ENOENT: ${filePath || alt}` };
                return { success: true, path: filePath || alt, content: fs.readFileSync(p, 'utf8') };
            },
            list: async () => ({ success: true, files: fs.readdirSync(dir) }),
            patch: async ({ filePath, path: alt, search, replace }) => {
                const p = safePath(filePath || alt);
                const orig = fs.readFileSync(p, 'utf8');
                if (!orig.includes(search)) return { success: false, error: `Search text not found in ${filePath || alt}` };
                fs.writeFileSync(p, orig.replace(search, replace), 'utf8');
                return { success: true, path: filePath || alt, patched: true };
            },
            write: async ({ filePath, path: alt, content }) => {
                const p = safePath(filePath || alt);
                fs.writeFileSync(p, String(content ?? ''), 'utf8');
                return { success: true, path: filePath || alt };
            }
        }
    });
    reg.register({
        name: 'shell',
        actions: {
            run: async ({ command }) => {
                try {
                    const stdout = execSync(String(command || ''), { cwd: dir, encoding: 'utf8', timeout: 10_000, stdio: ['ignore', 'pipe', 'pipe'] });
                    return { success: true, exitCode: 0, stdout, stderr: '' };
                } catch (err) {
                    return {
                        success: false,
                        exitCode: err.status ?? 1,
                        stdout: String(err.stdout || ''),
                        stderr: String(err.stderr || err.message || ''),
                        error: `Exit ${err.status ?? 1}`
                    };
                }
            }
        }
    });
    return reg;
}

async function thinkOllama(messages) {
    const res = await fetch(`${OLLAMA_URL}/api/chat`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            model: MODEL,
            stream: false,
            think: false,
            options: { temperature: 0.1, num_ctx: 4096, num_predict: 384 },
            messages
        })
    });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    const data = await res.json();
    return String(data?.message?.content || '').trim();
}

async function runCase(name, setupFn, prompt, verifyCommand, diskAssert) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'max-rcl-live-'));
    const t0 = Date.now();
    try {
        setupFn(dir);
        const loop = new ReactiveCodingLoop({
            tools: createSandboxTools(dir),
            cwd: dir,
            think: thinkOllama,
            maxIterations: 8
        });
        const res = await loop.run(prompt, { verifyCommand });
        const diskOk = diskAssert(dir);
        const ok = res.success && diskOk;
        console.log(`[${ok ? 'PASS' : 'FAIL'}] ${name} (${res.iterations} iters, ${res.receipts.length} receipts, ${((Date.now() - t0) / 1000).toFixed(1)}s) | reason=${res.reason} | modified=${res.modifiedFiles.join(',')}`);
        if (!ok) console.log('  finalResponse:', res.finalResponse.slice(0, 200));
        return ok;
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
}

console.log(`=== Live ReactiveCodingLoop Proof (${MODEL}) ===`);
const p1 = await runCase(
    'chained_edit.fix_add_bug',
    (dir) => fs.writeFileSync(path.join(dir, 'calc.js'), 'export function add(a, b) {\n  return a - b;\n}\n'),
    'Read calc.js, fix the bug in add(a, b) so it adds a and b instead of subtracting, and confirm.',
    null,
    (dir) => /return\s+a\s*\+\s*b/.test(fs.readFileSync(path.join(dir, 'calc.js'), 'utf8'))
);

const p2 = await runCase(
    'reactive.read_patch_verify_test',
    (dir) => {
        fs.writeFileSync(path.join(dir, 'pricing.mjs'), 'export function totalWithTax(price, taxRate) {\n  return price - (price * taxRate);\n}\n');
        fs.writeFileSync(path.join(dir, 'pricing.test.mjs'), 'import assert from "node:assert";\nimport { totalWithTax } from "./pricing.mjs";\nassert.strictEqual(totalWithTax(100, 0.1), 110);\nconsole.log("PRICING_TEST_PASSED");\n');
    },
    'Read pricing.mjs and pricing.test.mjs, fix the bug in totalWithTax so pricing.test.mjs passes.',
    'node pricing.test.mjs',
    (dir) => {
        try {
            const out = execSync('node pricing.test.mjs', { cwd: dir, encoding: 'utf8' });
            return out.includes('PRICING_TEST_PASSED');
        } catch { return false; }
    }
);

console.log(`\nLive Proof Result: ${(p1 ? 1 : 0) + (p2 ? 1 : 0)}/2 passed`);
process.exit(p1 && p2 ? 0 : 1);
