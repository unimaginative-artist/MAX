import {
    getSomaConfig,
    getSomaDiagnostics,
    isSomaHealthy,
    pollReady,
    startSoma,
    stopSoma,
} from '../core/SomaController.js';

export const SomaTool = {
    name: 'soma',
    description: 'Control the external SOMA assistant server. Use this tool when the user asks to start, stop, restart, or check SOMA.',

    actionDocs: {
        start: {
            description: 'Start SOMA and wait until its health endpoint is ready.',
            params: {
                timeoutMs: { type: 'number', required: false, default: 45000, description: 'Maximum readiness wait in milliseconds.' }
            }
        },
        status: { description: 'Check SOMA health and show its configured location.', params: {} },
        doctor: {
            description: 'Run a full 1-shot SOMA health & failure diagnosis (health latency, active/failed goals, inference bridge auth, optional targetFile inspection via Machine A sandbox).',
            params: {
                targetFile: { type: 'string', required: false, description: 'Optional SOMA relative path (e.g. arbiters/Foo.js) to inspect.' },
                checkInference: { type: 'boolean', required: false, default: false, description: 'If true, run a lightweight authenticated ping against /api/soma/reason.' }
            }
        },
        execution_status: { description: 'Check authoritative SOMA execution status (not just health reachability).', params: { jobId: 'string', taskQuery: 'string' } },
        restart: {
            description: 'Stop SOMA, start it again, and wait for readiness.',
            params: {
                timeoutMs: { type: 'number', required: false, default: 45000, description: 'Maximum readiness wait in milliseconds.' }
            }
        },
        stop: { description: 'Stop the SOMA server.', params: {} },
        swarm_status: { description: 'Get live status of SOMA Engineering Swarm and candidate files.', params: {} },
        swarm_debate: { description: 'Submit an architectural engineering proposal to SOMA 3-role adversarial debate.', params: { title: 'string', description: 'string', files: 'array' } },
        swarm_validate: { description: 'Validate patch files through SOMA Security Council.', params: { files: 'array', patch: 'object' } },
        swarm_deploy: { description: 'Deploy verified patch to SOMA through transactional engine.', params: { patch: 'object', note: 'string' } }
    },

    actions: {
        async start({ timeoutMs = 45_000 } = {}) {
            const launch = await startSoma();
            const healthy = launch.healthy || await pollReady(timeoutMs);
            const diagnostics = healthy ? null : await getSomaDiagnostics();
            return {
                ...launch,
                ...getSomaConfig(),
                success: healthy,
                healthy,
                diagnostics,
                message: healthy ? 'SOMA is online.' : `SOMA did not become healthy within ${timeoutMs}ms.`,
            };
        },

        async status() {
            const healthy = await isSomaHealthy();
            return { success: true, healthy, ...await getSomaDiagnostics() };
        },

        async doctor({ targetFile = null, checkInference = false, baseUrl = null, fetchImpl = null, sandboxActions = null } = {}, context = {}) {
            const cfg = getSomaConfig();
            const url = String(baseUrl || context?.max?.soma?.baseUrl || cfg.url || process.env.SOMA_URL || 'http://192.168.1.254:3001').replace(/\/$/, '');
            const doFetch = fetchImpl || globalThis.fetch;
            const issues = [];
            const t0 = Date.now();

            // 1. Health probe
            let healthy = false;
            let healthHttp = null;
            let healthData = null;
            try {
                const r = await doFetch(`${url}/health`, { signal: AbortSignal.timeout(5000) });
                healthHttp = r.status;
                healthy = r.ok;
                healthData = await r.json().catch(() => null);
                if (!r.ok) issues.push(`SOMA /health returned HTTP ${r.status}`);
            } catch (err) {
                issues.push(`SOMA /health unreachable at ${url}: ${err.message}`);
            }
            const latencyMs = Date.now() - t0;

            // 2. Active & failed goals snapshot
            let activeGoals = [];
            let failedGoals = [];
            if (healthy) {
                try {
                    const gr = await doFetch(`${url}/api/goals?limit=15`, { signal: AbortSignal.timeout(5000) });
                    if (gr.ok) {
                        const gd = await gr.json();
                        const all = Array.isArray(gd) ? gd : (gd.goals || gd.items || []);
                        activeGoals = all
                            .filter(g => ['pending', 'active', 'queued', 'running'].includes(String(g?.status || '').toLowerCase()))
                            .slice(0, 8)
                            .map(g => ({ id: g.id, title: String(g.title || '').slice(0, 100), status: g.status }));
                        failedGoals = all
                            .filter(g => ['failed', 'error', 'blocked'].includes(String(g?.status || '').toLowerCase()))
                            .slice(0, 8)
                            .map(g => ({ id: g.id, title: String(g.title || '').slice(0, 100), status: g.status, error: String(g.error || g.outcome?.error || '').slice(0, 120) }));
                        if (failedGoals.length > 0) {
                            issues.push(`${failedGoals.length} failed/blocked SOMA goal(s) detected`);
                        }
                    }
                } catch (err) {
                    issues.push(`Could not read SOMA /api/goals: ${err.message}`);
                }
            }

            // 3. Optional authenticated inference bridge check
            let inferenceBridge = { checked: false };
            if (checkInference && healthy) {
                const headers = typeof context?.max?.soma?._inferenceHeaders === 'function'
                    ? context.max.soma._inferenceHeaders()
                    : { 'Content-Type': 'application/json' };
                try {
                    const ir = await doFetch(`${url}/api/soma/reason`, {
                        method: 'POST',
                        headers,
                        body: JSON.stringify({ query: 'Reply with ONLY OK.' }),
                        signal: AbortSignal.timeout(10000)
                    });
                    inferenceBridge = { checked: true, ok: ir.ok, http: ir.status };
                    if (!ir.ok) issues.push(`SOMA inference bridge returned HTTP ${ir.status}`);
                } catch (err) {
                    inferenceBridge = { checked: true, ok: false, error: err.message };
                    issues.push(`SOMA inference bridge error: ${err.message}`);
                }
            }

            // 4. Optional Machine A target file inspection
            let targetInspection = null;
            if (targetFile) {
                let sbx = sandboxActions || context?.max?.tools?.get?.('sandbox')?.actions || null;
                if (!sbx) {
                    try {
                        const mod = await import('./SandboxTool.js');
                        sbx = mod.SandboxTool?.actions || null;
                    } catch {}
                }
                if (typeof sbx?.inspect_soma === 'function') {
                    targetInspection = await sbx.inspect_soma({ filePath: targetFile, startLine: 1, endLine: 60 }).catch(e => ({ success: false, error: e.message }));
                    if (!targetInspection?.success) {
                        issues.push(`Target file ${targetFile} inspection failed: ${targetInspection?.error || 'not found'}`);
                    }
                }
            }

            const recommendedNextAction = !healthy
                ? 'SOMA is unreachable on Machine A; verify Machine A process/firewall or run soma:restart.'
                : failedGoals.length > 0
                    ? `Inspect failed SOMA goal "${failedGoals[0].title}" with sandbox:inspect_soma and repair via soma_rsi:upgrade.`
                    : issues.length > 0
                        ? `Investigate: ${issues[0]}`
                        : 'SOMA is healthy and responsive.';

            return {
                success: true,
                healthy,
                baseUrl: url,
                healthHttp,
                latencyMs,
                memory: healthData?.memory || null,
                uptime: healthData?.uptime ?? null,
                activeGoals,
                failedGoals,
                inferenceBridge,
                targetInspection,
                issues,
                recommendedNextAction
            };
        },

        async execution_status({ jobId = null, taskQuery = null } = {}, context = {}) {
            const bridge = context.max?.soma;
            if (bridge?.queryExecutionStatus) {
                return await bridge.queryExecutionStatus({ jobId, taskQuery });
            }
            const healthy = await isSomaHealthy();
            return {
                target: 'SOMA',
                jobId,
                taskQuery,
                status: healthy ? 'online' : 'offline',
                executionConfirmed: false,
                reason: healthy ? 'SOMA is online, but no active execution record was found' : 'SOMA is offline'
            };
        },

        async restart({ timeoutMs = 45_000 } = {}) {
            await stopSoma();
            const launch = await startSoma();
            const healthy = await pollReady(timeoutMs);
            const diagnostics = healthy ? null : await getSomaDiagnostics();
            return {
                ...launch,
                ...getSomaConfig(),
                success: healthy,
                healthy,
                diagnostics,
                message: healthy ? 'SOMA restarted and is online.' : `SOMA did not become healthy within ${timeoutMs}ms.`,
            };
        },

        async stop() {
            await stopSoma();
            return { success: true, healthy: false, ...getSomaConfig(), message: 'SOMA stopped.' };
        },

        async swarm_status() {
            const url = process.env.SOMA_URL || 'http://127.0.0.1:3001';
            try {
                const fetch = (await import('node-fetch')).default;
                const r = await fetch(`${url}/api/soma/swarm/status`);
                if (!r.ok) return { success: false, error: `SOMA HTTP ${r.status}` };
                const data = await r.json();
                return { success: true, ...data };
            } catch (err) {
                return { success: false, error: err.message };
            }
        },

        async swarm_debate({ title, description, files = [] } = {}) {
            const url = process.env.SOMA_URL || 'http://127.0.0.1:3001';
            try {
                const fetch = (await import('node-fetch')).default;
                const r = await fetch(`${url}/api/soma/swarm/debate`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ title, description, files })
                });
                if (!r.ok) return { success: false, error: `SOMA HTTP ${r.status}` };
                const data = await r.json();
                return { success: true, ...data };
            } catch (err) {
                return { success: false, error: err.message };
            }
        },

        async swarm_validate({ files = [], patch = null } = {}) {
            const url = process.env.SOMA_URL || 'http://127.0.0.1:3001';
            try {
                const fetch = (await import('node-fetch')).default;
                const r = await fetch(`${url}/api/soma/swarm/validate`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ files, patch })
                });
                if (!r.ok) return { success: false, error: `SOMA HTTP ${r.status}` };
                const data = await r.json();
                return { success: true, ...data };
            } catch (err) {
                return { success: false, error: err.message };
            }
        },

        async swarm_deploy({ patch, note = '' } = {}) {
            const url = process.env.SOMA_URL || 'http://127.0.0.1:3001';
            try {
                const fetch = (await import('node-fetch')).default;
                const r = await fetch(`${url}/api/soma/swarm/deploy`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ patch, note })
                });
                if (!r.ok) return { success: false, error: `SOMA HTTP ${r.status}` };
                const data = await r.json();
                return { success: true, ...data };
            } catch (err) {
                return { success: false, error: err.message };
            }
        }
    },
};
