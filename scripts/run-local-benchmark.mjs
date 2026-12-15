#!/usr/bin/env node
// Run MAX's deterministic 4-pillar local benchmark, compare against the previous
// baseline in .max/eval/local-benchmark/latest.json via EvalHarness.compareRuns,
// and write a timestamped provenance receipt.

import fs from 'node:fs';
import path from 'node:path';
import { runLocalBenchmarkSuite } from '../core/LocalBenchmarkSuite.js';
import { compareRuns } from '../core/EvalHarness.js';

const outDir = path.resolve(process.cwd(), '.max', 'eval', 'local-benchmark');
fs.mkdirSync(outDir, { recursive: true });
const latestPath = path.join(outDir, 'latest.json');
const baseline = fs.existsSync(latestPath)
    ? JSON.parse(fs.readFileSync(latestPath, 'utf8'))
    : null;

const result = await runLocalBenchmarkSuite();
const comparison = baseline ? compareRuns(baseline, result) : null;

const stamp = Date.now();
const receiptPath = path.join(outDir, `run-${stamp}.json`);
fs.writeFileSync(receiptPath, JSON.stringify({ ...result, comparison }, null, 2), 'utf8');
fs.writeFileSync(latestPath, JSON.stringify(result, null, 2), 'utf8');

console.log(`\nMAX Local Benchmark v1 — Score: ${result.score}/100 (${result.passed}/${result.total} passed in ${result.durationMs}ms)`);
console.log(`Provenance: ${result.provenanceHash} | Receipt: ${receiptPath}`);
for (const [cat, stats] of Object.entries(result.byCategory)) {
    console.log(`  - ${cat.padEnd(10)} ${stats.earned}/${stats.total} pts (${stats.passed}/${stats.count} tasks)`);
}
if (comparison) {
    console.log(`Baseline Delta: ${comparison.delta >= 0 ? '+' : ''}${comparison.delta} | Accept: ${comparison.accept} (${comparison.reason})`);
}
const failed = result.details.filter(d => d.status !== 'passed');
if (failed.length > 0) {
    console.error('\nFailed tasks:');
    for (const f of failed) console.error(`  - ${f.id}: ${f.error}`);
    process.exit(1);
}
if (comparison && !comparison.accept) {
    process.exit(1);
}
process.exit(0);
