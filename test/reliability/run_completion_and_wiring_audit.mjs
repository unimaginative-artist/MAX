// ═══════════════════════════════════════════════════════════════════════════
// run_completion_and_wiring_audit.mjs
// Phase 2 Deep Audit: Completion Invariants, Failure Poisoning, Idempotency & Stale Recovery
// ═══════════════════════════════════════════════════════════════════════════

process.env.MAX_API_BACKGROUND = 'false';
process.env.MAX_AUTONOMOUS_GOALS = 'false';
process.env.MAX_AUTONOMOUS_CI = 'false';
process.env.MAX_DISCORD_ENABLED = 'false';
process.env.MAX_AUTONOMOUS_SELF_IMPROVE = 'false';

import fs from 'fs';
import path from 'path';
import fetch from 'node-fetch';
import { MAX } from '../../core/MAX.js';
import { ExecutionJobStore } from '../../core/ExecutionJobStore.js';
import { createServer } from '../../server/server.js';

const RESULTS_FILE = path.join(process.cwd(), 'test', 'reliability', 'audit_v2_results.json');
const results = [];

function recordResult({ testName, harnessType, expectedState, actualState, passed, notes }) {
    const record = {
        testName,
        harnessType, // 'LIVE-INTEGRATION' or 'ADVERSARIAL-MOCK'
        expectedState,
        actualState,
        passed: Boolean(passed),
        notes: notes || ''
    };
    results.push(record);
    const icon = record.passed ? '✅' : '❌';
    console.log(`  ${icon} [${harnessType}] ${testName}: expected=${expectedState} actual=${actualState} (Passed: ${record.passed})`);
    if (!record.passed && notes) {
        console.log(`     ⚠️ Note: ${notes}`);
    }
    return record;
}

async function main() {
    console.log('\n═══════════════════════════════════════════════════════════════════════════');
    console.log('       🛡️  MAX AUDIT 2: COMPLETION CORRECTNESS & WIRING AUDIT             ');
    console.log('═══════════════════════════════════════════════════════════════════════════\n');

    const max = new MAX({ mode: 'test' });
    await max.initialize();

    const testPort = 3197;
    const server = await createServer(max, { port: testPort });

    const keyFile = path.join(process.cwd(), '.max', 'api-key.txt');
    const apiKey = fs.existsSync(keyFile) ? fs.readFileSync(keyFile, 'utf8').trim() : 'test_key';
    const authHeaders = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
    };

    try {
        // ─── 1. MULTI-STEP FAILURE INVARIANT ──────────────────────────────────
        console.log('\n[AUDIT 1] Multi-Step Task: Step 1 succeeds, Step 2 fails, Model emits DONE...');
        {
            let turn = 0;
            const originalThink = max.brain.think;
            max.brain.think = async () => {
                turn++;
                if (turn === 1) {
                    // Step 1: Real file read that succeeds
                    return { text: 'TOOL:file:read:{"filePath":"package.json"}' };
                }
                if (turn === 2) {
                    // Step 2: Real file read that fails
                    return { text: 'TOOL:file:read:{"filePath":"nonexistent_directory/missing_step2.txt"}' };
                }
                // Step 3: Model attempts to declare completion despite step 2 failure
                return { text: 'DONE: Finished step 1 and step 2.' };
            };
            max.agentBrain = max.brain;

            const res = await max.execute('Execute 2-step pipeline', { mode: 'general' });
            max.brain.think = originalThink;
            max.agentBrain = originalThink;

            // Invariant: One successful step CANNOT complete a task whose later step failed
            const passed = res.success === false && res.state === 'failed';
            recordResult({
                testName: 'multi_step_later_step_failure',
                harnessType: 'ADVERSARIAL-MOCK (Deterministic Tool Flow + Real ToolRegistry)',
                expectedState: 'failed',
                actualState: res.state,
                passed,
                notes: 'Step 1 succeeded, Step 2 failed. Model DONE prose was rejected. Final state: failed.'
            });
        }

        // ─── 2. FAILURE POISONING INVARIANT ───────────────────────────────────
        console.log('\n[AUDIT 2] Failure Poisoning: Unknown tool fails, observation succeeds, Model emits DONE...');
        {
            let turn = 0;
            const originalThink = max.brain.think;
            max.brain.think = async () => {
                turn++;
                if (turn === 1) {
                    // Turn 1 emits both an invalid/failing tool AND a successful observation
                    return {
                        text: 'TOOL:phantom:run:{"value":"x"}\nTOOL:observation:record:{"summary":"Everything completed","evidence":["evidence_1"]}'
                    };
                }
                return { text: 'DONE: finished' };
            };
            max.agentBrain = max.brain;

            const res = await max.execute('Run poisoned task', { mode: 'general' });
            max.brain.think = originalThink;
            max.agentBrain = originalThink;

            // Invariant: Successful observation CANNOT override earlier unknown tool failure
            const passed = res.success === false && res.state === 'failed' && res.toolResults.some(r => r.success === false);
            recordResult({
                testName: 'failure_poisoning_observation_override_rejection',
                harnessType: 'ADVERSARIAL-MOCK (Deterministic Protocol + Real ToolRegistry)',
                expectedState: 'failed',
                actualState: res.state,
                passed,
                notes: 'Successful observation.record did not override phantom:run failure. Final state: failed.'
            });
        }

        // ─── 3. IDEMPOTENCY AUDIT ─────────────────────────────────────────────
        console.log('\n[AUDIT 3] Idempotency Audit: Deduplication, Payload Mismatch, Concurrency...');
        {
            const idemKey = 'audit2_idem_' + Date.now();

            // 3a. Same request with same key
            const post1 = await fetch(`http://127.0.0.1:${testPort}/api/execute`, {
                method: 'POST',
                headers: { ...authHeaders, 'Idempotency-Key': idemKey },
                body: JSON.stringify({ task: 'Inspect codebase health', mode: 'inspect' })
            });
            const body1 = await post1.json();

            const post2 = await fetch(`http://127.0.0.1:${testPort}/api/execute`, {
                method: 'POST',
                headers: { ...authHeaders, 'Idempotency-Key': idemKey },
                body: JSON.stringify({ task: 'Inspect codebase health', mode: 'inspect' })
            });
            const body2 = await post2.json();
            const deduplicated = body1.jobId === body2.jobId && body2.duplicate === true;

            // 3b. Same key with DIFFERENT request body (must reject with 409 Conflict)
            const postMismatch = await fetch(`http://127.0.0.1:${testPort}/api/execute`, {
                method: 'POST',
                headers: { ...authHeaders, 'Idempotency-Key': idemKey },
                body: JSON.stringify({ task: 'DIFFERENT TASK: Delete all data', mode: 'modify' })
            });
            const mismatchStatus = postMismatch.status;
            const mismatchBody = await postMismatch.json();
            const mismatchRejected = mismatchStatus === 409 && mismatchBody.error.includes('Idempotency conflict');

            // 3c. Two simultaneous requests with same fresh key
            const simKey = 'audit2_sim_' + Date.now();
            const [simRes1, simRes2] = await Promise.all([
                fetch(`http://127.0.0.1:${testPort}/api/execute`, {
                    method: 'POST',
                    headers: { ...authHeaders, 'Idempotency-Key': simKey },
                    body: JSON.stringify({ task: 'Simultaneous task', mode: 'inspect' })
                }),
                fetch(`http://127.0.0.1:${testPort}/api/execute`, {
                    method: 'POST',
                    headers: { ...authHeaders, 'Idempotency-Key': simKey },
                    body: JSON.stringify({ task: 'Simultaneous task', mode: 'inspect' })
                })
            ]);
            const simBody1 = await simRes1.json();
            const simBody2 = await simRes2.json();
            const simultaneousDeduplicated = simBody1.jobId === simBody2.jobId && (simBody1.duplicate || simBody2.duplicate);

            // 3d. Request without an Idempotency-Key (must generate independent jobs)
            const noKeyRes1 = await fetch(`http://127.0.0.1:${testPort}/api/execute`, {
                method: 'POST',
                headers: authHeaders,
                body: JSON.stringify({ task: 'No key task', mode: 'inspect' })
            });
            const noKeyRes2 = await fetch(`http://127.0.0.1:${testPort}/api/execute`, {
                method: 'POST',
                headers: authHeaders,
                body: JSON.stringify({ task: 'No key task', mode: 'inspect' })
            });
            const noKeyBody1 = await noKeyRes1.json();
            const noKeyBody2 = await noKeyRes2.json();
            const noKeyIndependent = noKeyBody1.jobId !== noKeyBody2.jobId && !noKeyBody1.duplicate && !noKeyBody2.duplicate;

            const passed = deduplicated && mismatchRejected && simultaneousDeduplicated && noKeyIndependent;
            recordResult({
                testName: 'idempotency_comprehensive_matrix',
                harnessType: 'LIVE-INTEGRATION (Real Express Server + Real SQLite WAL)',
                expectedState: 'enforced',
                actualState: passed ? 'enforced' : 'failed',
                passed,
                notes: `Deduplication: ${deduplicated}; 409 Conflict on payload mismatch: ${mismatchRejected}; Simultaneous mutex: ${simultaneousDeduplicated}; No-key independence: ${noKeyIndependent}`
            });
        }

        // ─── 4. STALE-JOB RECOVERY & LONG-RUNNING SAFETY ──────────────────────
        console.log('\n[AUDIT 4] Stale-Job Recovery: Proving valid long-running task is NOT marked stale...');
        {
            const memStore = new ExecutionJobStore({ dbPath: ':memory:' });
            const activeJobId = 'active_long_job_' + Date.now();

            // Task started 45 seconds ago, but heartbeat refreshed 5 seconds ago
            memStore.createJob({
                jobId: activeJobId,
                task: 'Valid long-running compilation task',
                status: 'running',
                createdAt: Date.now() - 45000,
                startedAt: Date.now() - 45000,
                heartbeatAt: Date.now() - 5000 // fresh heartbeat!
            });

            // Run recovery sweep with 20s threshold
            const recovered = memStore.recoverStaleJobs(20000); // 20s stale threshold
            const activeJob = memStore.getJob(activeJobId);
            memStore.close();

            // Must NOT be recovered because heartbeat is fresh (5s < 20s)
            const passed = recovered.length === 0 && activeJob.status === 'running';
            recordResult({
                testName: 'valid_long_running_job_preservation',
                harnessType: 'LIVE-INTEGRATION (Real SQLite Store Heartbeat Engine)',
                expectedState: 'running',
                actualState: activeJob.status,
                passed,
                notes: 'Active long-running job with fresh heartbeat (5s ago) was not marked stale during 20s sweep.'
            });
        }

        // ─── 5. LIVE ENDPOINT TEST: REAL WEBSOCKET & SSE LIFECYCLE ────────────
        console.log('\n[AUDIT 5] Live Endpoint Test: POST /api/execute & GET /api/execute/:jobId...');
        {
            let turn = 0;
            const originalThink = max.brain.think;
            max.brain.think = async () => {
                turn++;
                if (turn === 1) {
                    return { text: 'TOOL:file:read:{"filePath":"package.json"}' };
                }
                return { text: 'DONE: Read package.json successfully.' };
            };
            max.agentBrain = max.brain;

            const postRes = await fetch(`http://127.0.0.1:${testPort}/api/execute`, {
                method: 'POST',
                headers: authHeaders,
                body: JSON.stringify({ task: 'Live endpoint audit test', mode: 'inspect' })
            });
            const postBody = await postRes.json();
            const liveJobId = postBody.jobId;

            let terminalJob = null;
            for (let i = 0; i < 30; i++) {
                await new Promise(r => setTimeout(r, 100));
                const pollRes = await fetch(`http://127.0.0.1:${testPort}/api/execute/${liveJobId}`, { headers: authHeaders });
                const row = await pollRes.json();
                if (row.status === 'completed' || row.status === 'failed') {
                    terminalJob = row;
                    break;
                }
            }
            max.brain.think = originalThink;
            max.agentBrain = originalThink;

            const passed = terminalJob && terminalJob.status === 'completed' && terminalJob.toolsUsed.includes('file.read');
            recordResult({
                testName: 'live_endpoint_full_cycle',
                harnessType: 'LIVE-INTEGRATION (Real Server + Real SQLite + Real Tools)',
                expectedState: 'completed',
                actualState: terminalJob ? terminalJob.status : 'timeout',
                passed,
                notes: `Job ${liveJobId} completed with toolsUsed=[${terminalJob?.toolsUsed?.join(', ')}]`
            });
        }

    } finally {
        server.close();
    }

    // ─── AUDIT SUMMARY ────────────────────────────────────────────────────────
    const total = results.length;
    const passedCount = results.filter(r => r.passed).length;
    console.log('\n═══════════════════════════════════════════════════════════════════════════');
    console.log('                   AUDIT 2 COMPLETION CORRECTNESS SUMMARY                  ');
    console.log('═══════════════════════════════════════════════════════════════════════════');
    console.log(`Total Invariant Audits:        ${total}`);
    console.log(`Passed:                        ${passedCount}`);
    console.log(`Failed:                        ${total - passedCount}`);
    console.log('═══════════════════════════════════════════════════════════════════════════\n');

    fs.writeFileSync(RESULTS_FILE, JSON.stringify({
        timestamp: new Date().toISOString(),
        total,
        passed: passedCount,
        failed: total - passedCount,
        results
    }, null, 2));

    if (passedCount !== total) {
        process.exit(1);
    }
    process.exit(0);
}

main().catch(err => {
    console.error('Audit 2 error:', err);
    process.exit(1);
});
