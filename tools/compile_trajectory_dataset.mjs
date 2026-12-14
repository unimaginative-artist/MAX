// ═══════════════════════════════════════════════════════════════════════════
// compile_trajectory_dataset.mjs — Compiles verified execution trajectories
//
// Extracts ground-truth agent trajectories from `.max/execution-jobs.db`.
// Only jobs with `verification_json.passed === true` and status `completed`
// are included in the positive SFT dataset (Alpaca & ShareGPT formats).
// Failed/incomplete tasks are paired for Direct Preference Optimization (DPO).
//
// This replaces ungrounded chat-based self-scoring with empirical tool
// execution receipts, teaching local models to plan, call tools, and verify.
// ═══════════════════════════════════════════════════════════════════════════

import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';

const DB_PATH = path.join(process.cwd(), '.max', 'execution-jobs.db');
const DATASET_DIR = path.join(process.cwd(), '.max', 'dataset');
const OUT_ALPACA = path.join(DATASET_DIR, 'trajectories_alpaca.json');
const OUT_SHAREGPT = path.join(DATASET_DIR, 'trajectories_sharegpt.json');
const OUT_DPO = path.join(DATASET_DIR, 'trajectories_dpo.json');

export function extractTrajectoriesFromDb(dbPath = DB_PATH) {
    if (!fs.existsSync(dbPath)) {
        return { alpaca: [], sharegpt: [], dpo: [] };
    }

    const db = new Database(dbPath, { readonly: true, fileMustExist: true });

    // Inspect available columns
    const columns = db.prepare("PRAGMA table_info(execution_jobs)").all().map(c => c.name);
    const hasEnv = columns.includes('environment');

    // Query all finished jobs
    const query = hasEnv
        ? `SELECT job_id, task, status, summary, tools_used_json, tool_results_json, verification_json, error, environment, visibility
           FROM execution_jobs
           WHERE status IN ('completed', 'failed', 'incomplete')
           ORDER BY created_at ASC`
        : `SELECT job_id, task, status, summary, tools_used_json, tool_results_json, verification_json, error
           FROM execution_jobs
           WHERE status IN ('completed', 'failed', 'incomplete')
           ORDER BY created_at ASC`;

    const rows = db.prepare(query).all();
    db.close();

    const alpaca = [];
    const sharegpt = [];
    const dpo = [];

    // Group by task to construct paired DPO preferences
    const taskGroups = new Map();

    for (const row of rows) {
        let toolsUsed = [];
        let toolResults = [];
        let verification = { passed: false };

        try { if (row.tools_used_json) toolsUsed = JSON.parse(row.tools_used_json); } catch {}
        try { if (row.tool_results_json) toolResults = JSON.parse(row.tool_results_json); } catch {}
        try { if (row.verification_json) verification = JSON.parse(row.verification_json); } catch {}

        if (row.environment === 'test' || !Array.isArray(toolResults)) continue;
        const isPositive = row.status === 'completed' && verification?.passed === true &&
            toolResults.some(r=>r?.success === true && r.tool && !['brain','observation'].includes(r.tool)) &&
            !toolResults.some(r=>r?.policyDenied || (r?.success === false && !r.resolved));
        // An unsupported claim is neither a verified solution nor a known failed attempt.
        if (row.status === 'completed' && !isPositive) continue;

        // Build clean step trajectory string
        const trajectoryLines = [];
        if (toolResults && toolResults.length > 0) {
            trajectoryLines.push('### Actions Executed:');
            for (const r of toolResults) {
                if (!r || typeof r !== 'object') continue;
                const toolName = r.tool || 'tool';
                const actionName = r.action || 'run';
                const successTag = r.success ? '✅ SUCCESS' : '❌ FAILED';
                const preview = JSON.stringify(r.params || {}).slice(0, 300);
                trajectoryLines.push(`- CALL \`${toolName}.${actionName}\` ${preview} → ${successTag}`);
            }
            trajectoryLines.push('');
        }

        if (row.summary) {
            trajectoryLines.push('### Result:');
            trajectoryLines.push(row.summary.trim());
        }

        if (row.error) {
            trajectoryLines.push(`### Error:\n${row.error}`);
        }

        const fullOutput = trajectoryLines.join('\n').trim();
        if (!row.task || !fullOutput) continue;

        const entry = {
            jobId: row.job_id,
            task: row.task.trim(),
            output: fullOutput,
            isPositive,
            tools: toolsUsed,
            error: row.error || null
        };

        if (!taskGroups.has(entry.task)) {
            taskGroups.set(entry.task, []);
        }
        taskGroups.get(entry.task).push(entry);

        // Include verified trajectories in SFT
        if (isPositive) {
            alpaca.push({
                instruction: entry.task,
                input: toolsUsed.length ? `Tools available: ${toolsUsed.join(', ')}` : '',
                output: entry.output,
                metadata: {
                    jobId: entry.jobId,
                    source: 'execution_jobs_verified',
                    tools: toolsUsed
                }
            });

            sharegpt.push({
                conversations: [
                    { from: 'human', value: entry.task },
                    { from: 'gpt', value: entry.output }
                ],
                metadata: {
                    jobId: entry.jobId,
                    source: 'execution_jobs_verified'
                }
            });
        }
    }

    // Direct Preference Optimization (DPO): pair positive (chosen) with failed/incomplete (rejected)
    for (const [task, group] of taskGroups.entries()) {
        const positives = group.filter(g => g.isPositive);
        const negatives = group.filter(g => !g.isPositive);

        if (positives.length > 0 && negatives.length > 0) {
            const chosen = positives[positives.length - 1];
            const rejected = negatives[0];

            dpo.push({
                prompt: task,
                chosen: chosen.output,
                rejected: rejected.output,
                metadata: {
                    chosenJobId: chosen.jobId,
                    rejectedJobId: rejected.jobId
                }
            });
        }
    }

    return { alpaca, sharegpt, dpo };
}

export function compileAndSaveTrajectories(dbPath = DB_PATH, datasetDir = DATASET_DIR) {
    fs.mkdirSync(datasetDir, { recursive: true });
    const { alpaca, sharegpt, dpo } = extractTrajectoriesFromDb(dbPath);

    // Merge closed-loop RSI DPO pairs from SelfImprovementEngine if present
    const rsiDpoPath = path.join(datasetDir, 'rsi_dpo_pairs.json');
    if (fs.existsSync(rsiDpoPath)) {
        try {
            const rsiPairs = JSON.parse(fs.readFileSync(rsiDpoPath, 'utf8'));
            if (Array.isArray(rsiPairs)) {
                const seenRsiSft = new Set();
                for (const rec of rsiPairs) {
                    if (!rec || typeof rec !== 'object') continue;
                    const prompt = rec.prompt || rec.instruction || '';
                    if (prompt && rec.chosen && rec.rejected) {
                        dpo.push({
                            prompt,
                            chosen: rec.chosen,
                            rejected: rec.rejected,
                            metadata: { source: 'rsi_self_improvement', outcome: rec.outcome || 'dpo', file: rec.file || null }
                        });
                    }
                    if ((rec.outcome === 'approved' || rec.outcome === 'human_corrected_dpo') && prompt && rec.chosen) {
                        const dedupeKey = `${prompt}::${String(rec.chosen).slice(0, 120)}`;
                        if (!seenRsiSft.has(dedupeKey)) {
                            seenRsiSft.add(dedupeKey);
                            alpaca.push({
                                instruction: prompt,
                                input: rec.file ? `Target file: ${rec.file}` : '',
                                output: rec.chosen,
                                metadata: { source: 'rsi_self_improvement', outcome: rec.outcome, file: rec.file || null }
                            });
                        }
                    }
                }
            }
        } catch (err) {
            console.warn('[TrajectoryCurator] Could not merge rsi_dpo_pairs.json:', err.message);
        }
    }

    const outAlpaca = path.join(datasetDir, 'trajectories_alpaca.json');
    const outSharegpt = path.join(datasetDir, 'trajectories_sharegpt.json');
    const outDpo = path.join(datasetDir, 'trajectories_dpo.json');

    fs.writeFileSync(outAlpaca, JSON.stringify(alpaca, null, 2), 'utf8');
    fs.writeFileSync(outSharegpt, JSON.stringify(sharegpt, null, 2), 'utf8');
    fs.writeFileSync(outDpo, JSON.stringify(dpo, null, 2), 'utf8');

    console.log(`[TrajectoryCurator] ✅ Extracted:`);
    console.log(`  - ${alpaca.length} verified SFT Alpaca samples → ${outAlpaca}`);
    console.log(`  - ${sharegpt.length} verified SFT ShareGPT samples → ${outSharegpt}`);
    console.log(`  - ${dpo.length} DPO preference pairs → ${outDpo}`);

    return { alpacaCount: alpaca.length, sharegptCount: sharegpt.length, dpoCount: dpo.length };
}

// Run if directly executed
if (process.argv[1] && process.argv[1].endsWith('compile_trajectory_dataset.mjs')) {
    compileAndSaveTrajectories();
}
