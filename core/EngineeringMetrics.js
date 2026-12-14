export function engineeringMetrics(db, now = Date.now()) {
    const since = now - 7*86400000;
    const daily = db.prepare(`SELECT date(created_at/1000,'unixepoch','localtime') AS day,
        count(*) AS jobs, sum(status='failed') AS failed, sum(status='completed') AS completed,
        sum(status='completed' AND coalesce(json_extract(verification_json,'$.passed'),0)=1
          AND EXISTS(SELECT 1 FROM json_each(tool_results_json) WHERE json_extract(value,'$.success')=1
            AND json_extract(value,'$.tool') NOT IN ('brain','observation'))) AS evidenced,
        sum(status='completed' AND json_array_length(tool_results_json)=0) AS empty,
        sum(coalesce(json_type(verification_json,'$.promoted')='array',0)) AS promoted
        FROM execution_jobs WHERE created_at>=? AND environment='production'
        GROUP BY day ORDER BY day DESC`).all(since);
    const repeats = db.prepare(`SELECT substr(task,1,150) AS title, count(*) AS failures, max(updated_at) AS latest
        FROM execution_jobs WHERE status='failed' AND environment='production' AND created_at>=?
        GROUP BY task HAVING count(*) > 1 ORDER BY failures DESC LIMIT 10`).all(since);
    return {since,daily,repeats};
}

export function dashboard({daily,repeats}) {
    const escape = s => String(s ?? 0).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    const table = rows => rows.length ? '<table><tr>'+Object.keys(rows[0]).map(k=>'<th>'+k+'</th>').join('')+
        '</tr>'+rows.map(row=>'<tr>'+Object.values(row).map(v=>'<td>'+escape(v)+'</td>').join('')+'</tr>').join('')+'</table>' : '<p>No records</p>';
    return '<!doctype html><meta charset="utf-8"><title>MAX engineering</title><style>body{background:#101721;color:#e6edf3;font:16px system-ui;max-width:1100px;margin:5% auto;padding:16px}th{text-align:left;color:#6ce2c5}td,th{padding:12px;border-bottom:1px solid #344257}table{width:100%}</style>'+
        '<h1>MAX · Last seven days</h1><p>Production jobs by local day. Evidenced completions passed verification with a successful tool receipt. Empty completions have no receipts.</p>'+
        table(daily)+'<h2>Repeated failures</h2>'+table(repeats.map(r=>({...r,latest:new Date(r.latest).toLocaleString()})));
}
