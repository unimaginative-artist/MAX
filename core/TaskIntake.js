import { createHash } from 'node:crypto';

export function coolingGoal(db, goal, now = Date.now()) {
    if (!db || !goal.source || ['user','discord','cli','api','interactive','chat'].includes(goal.source) || goal.force) return false;
    const rows = db.prepare(`SELECT status, updated_at FROM execution_jobs
        WHERE task=? AND goal_id GLOB 'goal_*' AND environment='production'
        ORDER BY updated_at DESC LIMIT 3`).all(goal.title);
    return rows.length === 3 && rows.every(r=>r.status==='failed') && now-rows[0].updated_at < 86400000;
}

export function nextChecklistTask(tasks, db, now = Date.now()) {
    const history = db?.prepare(`SELECT status, updated_at, verification_json FROM execution_jobs
        WHERE goal_id = ? OR (task = ? AND goal_id GLOB 'task_[0-9]*')
        ORDER BY updated_at DESC LIMIT 3`);
    for (const title of tasks) {
        if (!title.trim() || /^(file|shell|system|browser)[:.]/i.test(title.trim())) continue;
        const id = 'task_v2_' + createHash('sha256').update(title.trim().replace(/\s+/g,' ').toLowerCase()).digest('hex').slice(0,24);
        const rows = history?.all(id,title) || [];
        if (rows.some(row => row.status !== 'failed' ||
            JSON.parse(row.verification_json || '{}')?.restartReconciliation?.safeToRetry === false)) continue;
        // A revised instruction gets a new key. Never retry exhausted work on a timer.
        if (rows.length >= 3 || (rows.length && now - rows[0].updated_at < rows.length * 900000)) continue;
        return { id, title };
    }
    return null;
}
