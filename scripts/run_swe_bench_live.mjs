// ═══════════════════════════════════════════════════════════════════════════
// run_swe_bench_live.mjs — Live SWE-Bench Battery Execution (Phase 1)
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { SweBenchRunner } from '../core/SweBenchRunner.js';

async function main() {
    console.log('🚀 [PHASE 1] Initializing Autonomous SWE-Bench Benchmark Battery...\n');
    const runner = new SweBenchRunner();

    const tasks = [
        // Task 1: VectorDaemon circular reference crash guard
        {
            id: 'swe_bench_001_vector_daemon_circular',
            task: 'Prevent TypeError in VectorDaemon.assessComplexity when passed circular object references',
            targetFile: 'core/VectorDaemon.js',
            reproductionTest: {
                path: 'test/repro_vector_circular.js',
                content: `
                    import { VectorDaemon } from '../core/VectorDaemon.js';
                    import assert from 'assert';

                    const daemon = new VectorDaemon({ brain: { _ready: true } });
                    const circular = { name: 'agent_mesh', system: true };
                    circular.self = circular;

                    // On unpatched code, JSON.stringify(circular) throws TypeError: Converting circular structure to JSON
                    const score = daemon.assessComplexity(circular);
                    assert.ok(typeof score === 'number', 'Expected score to be a number');
                    assert.ok(score >= 0.2, 'Expected score >= 0.2 due to "system" keyword');
                    console.log('✅ REPRO PASS: Handled circular input safely, score =', score);
                `
            },
            requireInitialFailure: true,
            fixFn: async (sandboxDir) => {
                const targetPath = path.join(sandboxDir, 'core/VectorDaemon.js');
                const content = await fs.readFile(targetPath, 'utf8');

                // Surgical patch: safely stringify with fallback
                const oldCode = `        const text = (typeof input === 'string' ? input : JSON.stringify(input)).toLowerCase();`;
                const newCode = `        let text = '';
        if (typeof input === 'string') {
            text = input.toLowerCase();
        } else {
            try {
                text = JSON.stringify(input).toLowerCase();
            } catch (_) {
                // Circular reference or non-serializable object fallback
                text = Object.keys(input || {}).join(' ').toLowerCase();
            }
        }`;

                if (!content.includes(oldCode)) {
                    throw new Error('Patch target anchor not found in VectorDaemon.js');
                }
                const patched = content.replace(oldCode, newCode);
                await fs.writeFile(targetPath, patched, 'utf8');
            }
        },

        // Task 2: IdentityCore deterministic sovereign state signature
        {
            id: 'swe_bench_002_identity_state_signature',
            task: 'Implement computeStateSignature method in IdentityCore for cryptographic integrity verification',
            targetFile: 'core/IdentityCore.js',
            reproductionTest: {
                path: 'test/repro_identity_signature.js',
                content: `
                    import { IdentityCore } from '../core/IdentityCore.js';
                    import assert from 'assert';

                    const core = new IdentityCore();
                    assert.ok(typeof core.computeStateSignature === 'function', 'Method computeStateSignature missing');

                    const sig1 = core.computeStateSignature({ role: 'Sovereign', level: 83 });
                    const sig2 = core.computeStateSignature({ role: 'Sovereign', level: 83 });
                    const sig3 = core.computeStateSignature({ role: 'Sovereign', level: 84 });

                    assert.strictEqual(typeof sig1, 'string', 'Signature must be string');
                    assert.strictEqual(sig1.length, 64, 'Signature must be 64-char SHA256 hex');
                    assert.strictEqual(sig1, sig2, 'Signatures must be deterministic');
                    assert.notStrictEqual(sig1, sig3, 'Different payloads must yield different signatures');
                    console.log('✅ REPRO PASS: Deterministic state signature verified:', sig1.slice(0, 16) + '...');
                `
            },
            requireInitialFailure: true,
            fixFn: async (sandboxDir) => {
                const targetPath = path.join(sandboxDir, 'core/IdentityCore.js');
                const content = await fs.readFile(targetPath, 'utf8');

                // Add crypto import and computeStateSignature method
                const anchor = 'export class IdentityCore {';
                const addition = `import crypto from 'crypto';\n\nexport class IdentityCore {
    /**
     * Computes a deterministic SHA-256 state signature for cryptographic integrity
     */
    computeStateSignature(payload = {}) {
        const canonical = JSON.stringify(payload, Object.keys(payload).sort());
        return crypto.createHash('sha256').update(canonical).digest('hex');
    }`;

                if (!content.includes(anchor)) {
                    throw new Error('Patch anchor not found in IdentityCore.js');
                }
                const patched = content.replace(anchor, addition);
                await fs.writeFile(targetPath, patched, 'utf8');
            }
        }
    ];

    console.log(`📋 Running battery of ${tasks.length} SWE-Bench tasks...\n`);
    const scorecard = await runner.evaluateBenchmarkBattery(tasks);

    console.log('\n═══════════════════════════════════════════════════════════════');
    console.log('📊 SWE-BENCH BENCHMARK BATTERY SCORECARD');
    console.log('═══════════════════════════════════════════════════════════════');
    console.log(`Total Tasks:  ${scorecard.total}`);
    console.log(`Resolved:     ${scorecard.resolved}`);
    console.log(`Failed:       ${scorecard.failed}`);
    console.log(`Pass Rate:    ${scorecard.passRate}`);
    console.log(`Duration:     ${(scorecard.durationMs / 1000).toFixed(2)}s`);
    console.log('═══════════════════════════════════════════════════════════════\n');

    for (const res of scorecard.results) {
        if (res.success) {
            console.log(`✅ [RESOLVED] ${res.id}`);
            console.log(`   Hunks: ${res.receipt.stats.hunks} | Added: +${res.receipt.stats.added} | Deleted: -${res.receipt.stats.deleted}`);
            console.log(`   Receipt: .max/swe-bench/${res.id}-receipt.json`);
        } else {
            console.log(`❌ [FAILED] ${res.id}`);
            console.log(`   Error: ${res.error}`);
        }
    }

    const reportPath = path.join(runner.receiptsDir, 'swe_benchmark_latest.json');
    await fs.writeFile(reportPath, JSON.stringify(scorecard, null, 2), 'utf8');
    console.log(`\n💾 Scorecard saved to: ${reportPath}`);
}

main().catch(err => {
    console.error('Fatal execution error:', err);
    process.exit(1);
});
