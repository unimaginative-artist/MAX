// ═══════════════════════════════════════════════════════════════════════════
// maxwell-forge-panel.js — Automatic "MAX Forge" live execution & telemetry
// overlay for the existing Maxwell app (zero edits to server.js required).
//
// Automatically tracks any `/api/execute` job launched from Maxwell, streams
// live execution blocks, file:line diagnostics, modified files, and exposes
// 1-click autonomous task dispatch + Resume + Day/Night GPU status.
// ═══════════════════════════════════════════════════════════════════════════

(function initMaxForgePanel() {
    if (window.__MAX_FORGE_MOUNTED) return;
    window.__MAX_FORGE_MOUNTED = true;

    const getAuthHeaders = () => {
        const key = window.__MAX_API_KEY || localStorage.getItem('maxwell_api_key') || '';
        const h = { 'Content-Type': 'application/json' };
        if (key) h['X-Api-Key'] = key;
        return h;
    };

    const getGpuWindowLabel = () => {
        const h = new Date().getHours();
        const isNight = h >= 20 || h < 9;
        return isNight ? 'Night Shift (8p-9a)' : 'Focus GPU (9a-8p)';
    };

    // ── Inject scoped styles matching Maxwell's dark neon aesthetic ──
    const style = document.createElement('style');
    style.textContent = `
        #max-forge-pill {
            position: fixed;
            right: 18px;
            bottom: 18px;
            z-index: 9998;
            display: flex;
            align-items: center;
            gap: 8px;
            padding: 8px 14px;
            border-radius: 999px;
            background: rgba(14, 18, 28, 0.94);
            border: 1px solid rgba(56, 189, 248, 0.45);
            color: #e2e8f0;
            font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
            font-size: 12px;
            cursor: pointer;
            box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
            backdrop-filter: blur(10px);
            transition: transform 0.15s ease, border-color 0.2s ease;
        }
        #max-forge-pill:hover { transform: translateY(-1px); border-color: #38bdf8; }
        #max-forge-pill.active { border-color: #34d399; box-shadow: 0 0 18px rgba(52, 211, 153, 0.35); }
        #max-forge-dot {
            width: 8px; height: 8px; border-radius: 50%;
            background: #38bdf8;
        }
        #max-forge-pill.active #max-forge-dot {
            background: #34d399;
            animation: maxForgePulse 1.3s infinite;
        }
        @keyframes maxForgePulse {
            0%, 100% { opacity: 1; transform: scale(1); }
            50% { opacity: 0.4; transform: scale(1.3); }
        }
        #max-forge-drawer {
            position: fixed;
            right: 18px;
            bottom: 62px;
            width: 420px;
            max-width: calc(100vw - 36px);
            max-height: 74vh;
            z-index: 9999;
            display: none;
            flex-direction: column;
            border-radius: 14px;
            background: rgba(11, 15, 25, 0.97);
            border: 1px solid rgba(148, 163, 184, 0.25);
            color: #e2e8f0;
            font-family: ui-sans-serif, system-ui, -apple-system, sans-serif;
            box-shadow: 0 18px 48px rgba(0, 0, 0, 0.65);
            backdrop-filter: blur(14px);
            overflow: hidden;
        }
        #max-forge-drawer.open { display: flex; }
        .mf-header {
            display: flex; align-items: center; justify-content: space-between;
            padding: 12px 14px;
            border-bottom: 1px solid rgba(148, 163, 184, 0.16);
            background: rgba(15, 23, 42, 0.85);
        }
        .mf-title { font-weight: 700; font-size: 13px; letter-spacing: 0.02em; color: #f8fafc; }
        .mf-close {
            background: transparent; border: none; color: #94a3b8;
            font-size: 16px; cursor: pointer; padding: 2px 6px;
        }
        .mf-close:hover { color: #f8fafc; }
        .mf-strip {
            display: flex; flex-wrap: wrap; gap: 6px;
            padding: 8px 14px;
            border-bottom: 1px solid rgba(148, 163, 184, 0.12);
            font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
            font-size: 11px;
        }
        .mf-badge {
            padding: 2px 8px; border-radius: 999px;
            background: rgba(30, 41, 59, 0.9);
            border: 1px solid rgba(148, 163, 184, 0.2);
            color: #cbd5e1;
        }
        .mf-badge.ok { border-color: rgba(52, 211, 153, 0.45); color: #6ee7b7; }
        .mf-body {
            padding: 12px 14px;
            overflow-y: auto;
            display: flex; flex-direction: column; gap: 10px;
        }
        .mf-input-row { display: flex; flex-direction: column; gap: 6px; }
        .mf-textarea {
            width: 100%; box-sizing: border-box; min-height: 58px; resize: vertical;
            padding: 8px 10px; border-radius: 8px;
            background: rgba(15, 23, 42, 0.9);
            border: 1px solid rgba(148, 163, 184, 0.25);
            color: #f8fafc; font-size: 12px; font-family: inherit;
        }
        .mf-actions { display: flex; gap: 8px; }
        .mf-btn {
            flex: 1; padding: 7px 10px; border-radius: 8px; border: none;
            font-size: 12px; font-weight: 600; cursor: pointer;
        }
        .mf-btn-primary { background: #0284c7; color: #fff; }
        .mf-btn-primary:hover { background: #0ea5e9; }
        .mf-btn-secondary {
            background: rgba(30, 41, 59, 0.95); color: #cbd5e1;
            border: 1px solid rgba(148, 163, 184, 0.25);
        }
        .mf-btn-secondary:hover { border-color: #38bdf8; color: #fff; }
        .mf-block {
            padding: 9px 10px; border-radius: 8px;
            background: rgba(15, 23, 42, 0.85);
            border: 1px solid rgba(148, 163, 184, 0.16);
            font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
            font-size: 11px; line-height: 1.45;
            white-space: pre-wrap; word-break: break-word;
        }
        .mf-block.ok { border-left: 3px solid #34d399; }
        .mf-block.err { border-left: 3px solid #f87171; }
        .mf-label { font-size: 11px; color: #94a3b8; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; }
    `;
    document.head.appendChild(style);

    // ── Mount DOM elements ──
    const pill = document.createElement('button');
    pill.id = 'max-forge-pill';
    pill.type = 'button';
    pill.innerHTML = `<span id="max-forge-dot"></span><span id="max-forge-pill-text">MAX Forge • Ready</span>`;

    const drawer = document.createElement('div');
    drawer.id = 'max-forge-drawer';
    drawer.innerHTML = `
        <div class="mf-header">
            <span class="mf-title">⚡ MAX Forge — Live Execution</span>
            <button class="mf-close" id="max-forge-close" title="Close">✕</button>
        </div>
        <div class="mf-strip" id="max-forge-strip">
            <span class="mf-badge" id="mf-brain">Brain: checking...</span>
            <span class="mf-badge ok" id="mf-gpu">${getGpuWindowLabel()}</span>
            <span class="mf-badge" id="mf-jobs">Jobs: 0</span>
        </div>
        <div class="mf-body">
            <div class="mf-input-row">
                <textarea class="mf-textarea" id="mf-task-input" placeholder="Run an autonomous coding task (auto-uses RepoMap, sandbox, syntax check & tests)..."></textarea>
                <div class="mf-actions">
                    <button class="mf-btn mf-btn-primary" id="mf-run-btn" type="button">Run Autonomous Task</button>
                    <button class="mf-btn mf-btn-secondary" id="mf-resume-btn" type="button">▶ Resume</button>
                </div>
            </div>
            <div class="mf-label" id="mf-status-label">Live Execution Receipts</div>
            <div id="mf-feed">
                <div class="mf-block">Idle — any autonomous task started here or via /api/execute will stream receipts automatically.</div>
            </div>
        </div>
    `;

    document.body.appendChild(pill);
    document.body.appendChild(drawer);

    const pillText = document.getElementById('max-forge-pill-text');
    const brainBadge = document.getElementById('mf-brain');
    const gpuBadge = document.getElementById('mf-gpu');
    const jobsBadge = document.getElementById('mf-jobs');
    const taskInput = document.getElementById('mf-task-input');
    const runBtn = document.getElementById('mf-run-btn');
    const resumeBtn = document.getElementById('mf-resume-btn');
    const feedEl = document.getElementById('mf-feed');
    const statusLabel = document.getElementById('mf-status-label');

    let activeJobId = null;
    let pollTimer = null;

    const toggleDrawer = (forceOpen = null) => {
        const shouldOpen = forceOpen === null ? !drawer.classList.contains('open') : Boolean(forceOpen);
        drawer.classList.toggle('open', shouldOpen);
    };

    pill.addEventListener('click', () => toggleDrawer());
    document.getElementById('max-forge-close').addEventListener('click', () => toggleDrawer(false));

    function escapeHtml(s) {
        return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    }

    function renderJob(job) {
        if (!job) return;
        const status = String(job.status || job.state || 'running');
        const isDone = ['completed', 'failed', 'blocked', 'cancelled', 'incomplete'].includes(status);
        pill.classList.toggle('active', !isDone);
        pillText.textContent = isDone ? `MAX Forge • ${status}` : `MAX Forge • ${status}...`;
        statusLabel.textContent = `Job ${job.jobId || activeJobId || ''} — ${status.toUpperCase()}`;

        const blocks = [];
        if (job.summary || job.error) {
            const cls = job.success === true || status === 'completed' ? 'ok' : (isDone ? 'err' : '');
            blocks.push(`<div class="mf-block ${cls}">${escapeHtml(job.summary || job.error)}</div>`);
        }

        const receipts = Array.isArray(job.toolResults) ? job.toolResults : [];
        for (const r of receipts.slice(-8)) {
            const ok = r.success === true;
            const target = r.filePath || r.command || r.params?.filePath || r.params?.command || '';
            const diag = r.diagnostic ? `\nDiagnostic: [${r.diagnostic.errorType}] ${r.diagnostic.message}${r.diagnostic.locations?.length ? ` @ ${r.diagnostic.locations.join(', ')}` : ''}` : '';
            const errLine = !ok && !diag && r.error ? `\nError: ${String(r.error).slice(0, 180)}` : '';
            blocks.push(
                `<div class="mf-block ${ok ? 'ok' : 'err'}">${ok ? '✅' : '❌'} ${escapeHtml(r.tool)}.${escapeHtml(r.action)}${target ? ` (${escapeHtml(String(target).slice(0, 90))})` : ''}${escapeHtml(diag)}${escapeHtml(errLine)}</div>`
            );
        }

        if (blocks.length === 0) {
            blocks.push(`<div class="mf-block">Executing autonomous steps... (waiting for first tool receipt)</div>`);
        }
        feedEl.innerHTML = blocks.join('');
    }

    async function trackJob(jobId) {
        if (!jobId) return;
        activeJobId = jobId;
        pill.classList.add('active');
        toggleDrawer(true);
        if (pollTimer) clearInterval(pollTimer);

        const pollOnce = async () => {
            try {
                const res = await fetch(`/api/execute/${encodeURIComponent(jobId)}`, { headers: getAuthHeaders() });
                if (!res.ok) return;
                const data = await res.json();
                renderJob(data.job || data);
                const st = String((data.job || data).status || '');
                if (['completed', 'failed', 'blocked', 'cancelled', 'incomplete'].includes(st)) {
                    clearInterval(pollTimer);
                    pollTimer = null;
                }
            } catch {}
        };

        await pollOnce();
        pollTimer = setInterval(pollOnce, 2500);
    }

    async function dispatchTask(taskText, mode = 'modify') {
        const clean = String(taskText || '').trim();
        if (!clean) return;
        runBtn.disabled = true;
        pill.classList.add('active');
        pillText.textContent = 'MAX Forge • Dispatching...';
        feedEl.innerHTML = `<div class="mf-block">Dispatching: ${escapeHtml(clean.slice(0, 160))}</div>`;
        try {
            const res = await fetch('/api/execute', {
                method: 'POST',
                headers: getAuthHeaders(),
                body: JSON.stringify({ task: clean, mode, source: 'maxwell_ui', async: true })
            });
            const data = await res.json().catch(() => ({}));
            if (data.jobId) {
                await trackJob(data.jobId);
            } else {
                renderJob(data);
            }
        } catch (err) {
            feedEl.innerHTML = `<div class="mf-block err">Dispatch error: ${escapeHtml(err.message)}</div>`;
            pill.classList.remove('active');
        } finally {
            runBtn.disabled = false;
        }
    }

    runBtn.addEventListener('click', () => dispatchTask(taskInput.value, 'modify'));
    resumeBtn.addEventListener('click', () => dispatchTask('resume', 'modify'));

    // ── Automatic fetch hook: auto-track any /api/execute call from Maxwell UI ──
    const origFetch = window.fetch.bind(window);
    window.fetch = async (...args) => {
        const res = await origFetch(...args);
        try {
            const url = typeof args[0] === 'string' ? args[0] : (args[0]?.url || '');
            const method = String(args[1]?.method || 'GET').toUpperCase();
            if (url.includes('/api/execute') && method === 'POST' && res.ok) {
                const clone = res.clone();
                clone.json().then(d => {
                    if (d?.jobId && d.jobId !== activeJobId) trackJob(d.jobId);
                }).catch(() => {});
            }
        } catch {}
        return res;
    };

    // ── Lightweight /health telemetry poll (zero GPU load) ──
    async function pollHealth() {
        try {
            gpuBadge.textContent = getGpuWindowLabel();
            const res = await origFetch('/health');
            if (!res.ok) return;
            const h = await res.json();
            const brainReady = Boolean(h?.systems?.brain?.fast || h?.ready);
            brainBadge.textContent = `Brain: ${brainReady ? 'online' : 'offline'}`;
            brainBadge.classList.toggle('ok', brainReady);
            const activeGoals = h?.systems?.goals?.active ?? 0;
            jobsBadge.textContent = `Goals: ${activeGoals}`;
        } catch {}
    }

    pollHealth();
    setInterval(pollHealth, 12_000);
})();
