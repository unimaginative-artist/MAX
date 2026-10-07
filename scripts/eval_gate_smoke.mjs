#!/usr/bin/env node
// End-to-end proof of the EvalGate against the real repository.
//   1. Scores the current working tree in a sandbox (baseline, cached).
//   2. Sabotaged candidate (breaks a real module) → MUST be rejected.
//   3. Benign candidate (comment-only change)     → MUST be accepted.
// Exit code 0 only if both verdicts are correct. Live files are never touched.
//
// Usage: node scripts/eval_gate_smoke.mjs [--target core/TextSanitizer.js]

import fs from 'fs';
import path from 'path';
import { EvalGate } from '../core/EvalHarness.js';

const argIdx = process.argv.indexOf('--target');
const target = argIdx > -1 ? process.argv[argIdx + 1] : 'core/TextSanitizer.js';
const original = fs.readFileSync(path.join(process.cwd(), target), 'utf8');

const gate = new EvalGate({ enabled: true });
const t0 = Date.now();
const log = (...a) => console.log(`[eval-smoke +${((Date.now() - t0) / 1000).toFixed(1)}s]`, ...a);

log(`Baseline for working tree (target: ${target})...`);
const base = await gate.baseline();
log(`Baseline score=${base.score} passed=${base.passed}/${base.total} cached=${base.cached}`);

// Sabotage: make every exported function throw.
const sabotaged = original.replace(/export function (\w+)\s*\(([^)]*)\)\s*\{/g,
    (m, name, args) => `export function ${name}(${args}) { throw new Error('sabotaged ${name}');`);
if (sabotaged === original) {
    console.error(`Target ${target} has no "export function" declarations to sabotage; choose another --target.`);
    process.exit(2);
}

log('Evaluating sabotaged candidate (expect REJECT)...');
const bad = await gate.evaluate({ files: { [target]: sabotaged }, label: 'smoke-sabotage', source: 'smoke' });
log(`→ accept=${bad.accept} reason=${bad.reason} regressions=${bad.regressions.length} Δ=${bad.delta}`);

log('Evaluating benign candidate (expect ACCEPT)...');
const good = await gate.evaluate({ files: { [target]: `// eval-gate smoke marker\n${original}` }, label: 'smoke-benign', source: 'smoke' });
log(`→ accept=${good.accept} reason=${good.reason} regressions=${good.regressions.length} Δ=${good.delta}`);

const liveUnchanged = fs.readFileSync(path.join(process.cwd(), target), 'utf8') === original;
log(`Live file unchanged: ${liveUnchanged}`);
log(`Active sandboxes after run: ${gate.sandbox.list().length}`);

const ok = !bad.accept && good.accept && liveUnchanged && gate.sandbox.list().length === 0;
console.log(ok ? '\nEVAL GATE SMOKE: PASS' : '\nEVAL GATE SMOKE: FAIL');
process.exit(ok ? 0 : 1);
