// ═══════════════════════════════════════════════════════════════════════════
// live_endpoint_verification.mjs
// Live Endpoint Verification Against Running MAX API (Port 3100)
// Captures raw HTTP, SSE, and SQLite outbox artifacts for audit reporting
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'fs';
import path from 'path';
import fetch from 'node-fetch';
import Database from 'better-sqlite3';

async function run() {
    const keyFile = path.join(process.cwd(), '.max', 'api-key.txt');
    const apiKey = fs.readFileSync(keyFile, 'utf8').trim();
    const port = 3100;
    const authHeaders = {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
    };

    console.log('=== [1] INITIAL SUBMISSION (POST /api/execute) ===');
    const submitStart = Date.now();
    const postRes = await fetch(`http://127.0.0.1:${port}/api/execute`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({
            task: 'Inspect line count of package.json using shell.run wc',
            mode: 'inspect'
        })
    });
    const postData = await postRes.json();
    console.log('HTTP Status:', postRes.status);
    console.log(JSON.stringify(postData, null, 2));

    const jobId = postData.jobId;

    console.log('\n=== [2] STATE WHILE QUEUED / EXECUTING (GET /api/execute/:jobId) ===');
    const getImmediate = await fetch(`http://127.0.0.1:${port}/api/execute/${jobId}`, { headers: authHeaders });
    const immediateData = await getImmediate.json();
    console.log('HTTP Status:', getImmediate.status);
    console.log(JSON.stringify(immediateData, null, 2));

    console.log('\n=== [3] FINAL TERMINAL STATE (GET /api/execute/:jobId) ===');
    let finalJob = null;
    for (let i = 0; i < 40; i++) {
        await new Promise(r => setTimeout(r, 100));
        const res = await fetch(`http://127.0.0.1:${port}/api/execute/${jobId}`, { headers: authHeaders });
        const data = await res.json();
        if (data.status !== 'queued' && data.status !== 'running' && data.status !== 'executing' && data.status !== 'verifying' && data.status !== 'reporting') {
            finalJob = data;
            break;
        }
    }
    const elapsed = Date.now() - submitStart;
    console.log(`Resolution Time: ${elapsed}ms (< 3000ms: ${elapsed < 3000})`);
    console.log(JSON.stringify(finalJob, null, 2));

    console.log('\n=== [4] SQLITE PERSISTENCE (execution_jobs TABLE) ===');
    const dbPath = path.join(process.cwd(), '.max', 'execution-jobs.db');
    const db = new Database(dbPath, { readonly: true });
    const row = db.prepare('SELECT job_id, status, error, verification_json, completed_at, approval_json FROM execution_jobs WHERE job_id = ?').get(jobId);
    console.log(JSON.stringify(row, null, 2));

    console.log('\n=== [5] OUTBOX NOTIFICATION EVENTS (notification_outbox TABLE) ===');
    const outboxRows = db.prepare('SELECT id, job_id, channel, event, status, payload_json, created_at FROM notification_outbox WHERE job_id = ? ORDER BY created_at ASC').all(jobId);
    console.log(JSON.stringify(outboxRows, null, 2));

    console.log('\n=== [6] SCOPED APPROVAL ENDPOINT CONTRACT TEST ===');
    const wrongApproveRes = await fetch(`http://127.0.0.1:${port}/api/agent/approve`, {
        method: 'POST',
        headers: authHeaders,
        body: JSON.stringify({ jobId: 'nonexistent_job_123', tool: 'shell', action: 'run' })
    });
    console.log('POST /api/agent/approve (unrelated jobId) HTTP Status:', wrongApproveRes.status);
    console.log(JSON.stringify(await wrongApproveRes.json(), null, 2));

    const pendingRes = await fetch(`http://127.0.0.1:${port}/api/agent/pending-approvals`, { headers: authHeaders });
    console.log('GET /api/agent/pending-approvals HTTP Status:', pendingRes.status);
    console.log(JSON.stringify(await pendingRes.json(), null, 2));

    db.close();
}

run().catch(err => {
    console.error('Live test error:', err);
    process.exit(1);
});
