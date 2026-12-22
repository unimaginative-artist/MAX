#!/usr/bin/env node
// Run the 20-task live end-to-end tool-calling scorecard against local Ollama.
// Supports `--compare` to run BOTH 'legacy' (1200-char silent slice) and 'new'
// (ToolTurnFormatter head+tail + paging notice + injection fence) back-to-back.

import fs from 'node:fs';
import path from 'node:path';
import { runLiveToolScorecard } from '../core/LiveToolScorecard.js';

const args = process.argv.slice(2);
const compare = args.includes('--compare');
const catArg = args.find(a => a.startsWith('--categories='));
const categories = catArg ? catArg.split('=')[1].split(',').map(s => s.trim()).filter(Boolean) : null;

async function runOne(mode) {
    console.log(`\n=== Live Tool Scorecard [${mode.toUpperCase()}] ===`);
    const res = await runLiveToolScorecard({
        formatterMode: mode,
        categories,
        onProgress: (r) => {
            const mark = r.passed ? 'PASS' : 'FAIL';
            console.log(`  [${mark}] ${r.id.padEnd(32)} (${r.rounds}r, ${r.toolCalls} tools, ${r.durationMs}ms)${r.passed ? '' : ` -> ${r.error || r.replyPreview}`}`);
        }
    });
    console.log(`Total [${mode}]: ${res.passed}/${res.total} (${res.score}%) in ${(res.durationMs / 1000).toFixed(1)}s`);
    for (const [cat, stats] of Object.entries(res.byCategory)) {
        console.log(`  - ${cat.padEnd(14)} ${stats.passed}/${stats.total}`);
    }
    return res;
}

const outDir = path.resolve(process.cwd(), '.max', 'eval', 'live-tool-scorecard');
fs.mkdirSync(outDir, { recursive: true });

if (compare) {
    const legacy = await runOne('legacy');
    const modern = await runOne('new');
    const delta = Math.round((modern.score - legacy.score) * 10) / 10;
    console.log(`\n=== A/B DELTA (new vs legacy): ${delta >= 0 ? '+' : ''}${delta} pts (${legacy.passed}/${legacy.total} -> ${modern.passed}/${modern.total}) ===`);
    fs.writeFileSync(path.join(outDir, 'latest-ab.json'), JSON.stringify({ legacy, new: modern, delta }, null, 2), 'utf8');
} else {
    const modern = await runOne('new');
    fs.writeFileSync(path.join(outDir, 'latest.json'), JSON.stringify(modern, null, 2), 'utf8');
}
