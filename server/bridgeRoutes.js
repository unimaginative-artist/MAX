// ═══════════════════════════════════════════════════════════════════════════
// bridgeRoutes.js — MAX ↔ SOMA Machine-to-Machine Bridge REST API
// Mounted at /api/bridge on Machine B (port 3100)
// Allows SOMA Queen on Machine A (192.168.1.254) to query architecture,
// download the complete RSI code bundle, inspect cluster state, and dispatch tasks.
// ═══════════════════════════════════════════════════════════════════════════

import express from 'express';
import fs from 'fs/promises';
import path from 'path';

export async function getEvolutionSnapshot(max, rootDir = process.cwd()) {
    const archive = max?.modelTrainer?.archive;
    if (archive && typeof archive.getStatus === 'function') {
        const status = archive.getStatus();
        const rawNiches = typeof archive.getNicheChampions === 'function'
            ? archive.getNicheChampions('code')
            : {};
        const nicheChampions = {};
        for (const [niche, entry] of Object.entries(rawNiches || {})) {
            if (entry) {
                nicheChampions[niche] = {
                    id: entry.id,
                    label: entry.label,
                    score: entry.nicheScores?.[niche] ?? entry.overallScore
                };
            }
        }
        return { ...status, nicheChampions };
    }

    const archivePath = path.resolve(rootDir, '.max', 'eval', 'evolution_archive.json');
    try {
        const raw = await fs.readFile(archivePath, 'utf8');
        const data = JSON.parse(raw);
        const entries = Array.isArray(data?.entries) ? data.entries : [];
        const byId = new Map(entries.filter(e => e && e.id).map(e => [e.id, e]));
        const champions = {};
        for (const [domain, id] of Object.entries(data?.champions || {})) {
            const entry = byId.get(id);
            if (entry) {
                champions[domain] = { id: entry.id, label: entry.label, overallScore: entry.overallScore };
            }
        }
        const nicheChampions = {};
        for (const [key, id] of Object.entries(data?.nicheChampions || {})) {
            if (!key.startsWith('code::')) continue;
            const entry = byId.get(id);
            if (entry) {
                const niche = key.slice('code::'.length);
                nicheChampions[niche] = {
                    id: entry.id,
                    label: entry.label,
                    score: entry.nicheScores?.[niche] ?? entry.overallScore
                };
            }
        }
        const trends = {};
        for (const entry of entries) {
            const d = entry.domain || 'code';
            if (!trends[d]) trends[d] = [];
            trends[d].push({
                id: entry.id,
                label: entry.label,
                overallScore: entry.overallScore,
                timestamp: entry.timestamp
            });
        }
        return {
            totalEntries: entries.length,
            maxEntries: 50,
            champions,
            nicheChampionCount: Object.keys(data?.nicheChampions || {}).length,
            nicheChampions,
            trends
        };
    } catch {
        return {
            totalEntries: 0,
            maxEntries: 50,
            champions: {},
            nicheChampionCount: 0,
            nicheChampions: {},
            trends: {}
        };
    }
}

export function createBridgeRoutes(max) {
    const router = express.Router();
    const rootDir = max?.config?.baseDir || process.cwd();

    // ── LAN Peer Access Guard ─────────────────────────────────────────────
    // SOMA Queen on Machine A (192.168.1.254) and local loopback have direct access.
    router.use((req, res, next) => {
        const clientIp = String(req.ip || req.socket?.remoteAddress || '').replace('::ffff:', '');
        const isLanPeer = (
            clientIp === '192.168.1.254' ||
            clientIp === '127.0.0.1' ||
            clientIp === 'localhost' ||
            clientIp === '::1'
        );
        // If from LAN peer or authorized via API key / Bearer
        const authHeader = req.headers['authorization'] || '';
        const keyHeader = req.headers['x-api-key'] || '';
        const provided = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : keyHeader;
        const envKey = process.env.MAX_API_KEY || '';

        if (isLanPeer || (envKey && provided === envKey)) {
            return next();
        }
        return res.status(401).json({ error: 'Unauthorized bridge access. Allowed for LAN peers or valid API key.' });
    });

    // ── 1. Bridge Status & Health ─────────────────────────────────────────
    router.get('/status', (req, res) => {
        const brain = max.brain?.getStatus() || {};
        const uptime = process.uptime();
        res.json({
            nodeId: max.nodeId || 'machine_b',
            role: max.clusterRole || 'worker',
            status: 'online',
            uptimeSeconds: Math.round(uptime),
            gpu: {
                model: 'GTX 1650 Ti (4GB VRAM)',
                inferenceMode: 'Local Ollama (100% VRAM)',
                activeModel: process.env.OLLAMA_MODEL_CODE || process.env.OLLAMA_MODEL || 'max-coder:v3',
                spend: '$0.00'
            },
            somaBridge: {
                targetSomaUrl: process.env.SOMA_URL || 'http://192.168.1.254:3001',
                available: Boolean(max.soma?.available || max.soma?._available),
                websocketUrl: (process.env.SOMA_URL || 'http://192.168.1.254:3001').replace(/^http/, 'ws') + '/ws'
            },
            rsi: {
                autonomousMode: process.env.MAX_AUTONOMOUS_SELF_IMPROVE === 'true',
                proposalsEvaluated: max.selfImprovement?.stats?.proposed ?? 0,
                proposalsApplied: max.selfImprovement?.stats?.approved ?? 0,
                activeVerificationGate: 'SOMA Queen LAN Review + MAX Jest Gate'
            }
        });
    });

    // ── 2. RSI Architectural Blueprint (Answers SOMA's 4 Questions) ───────
    router.get('/rsi/architecture', (req, res) => {
        res.json({
            nodeId: 'machine_b',
            title: 'MAX Verifiable Recursive Self-Improvement Architecture',
            answersToSoma: {
                q1_scope: {
                    editsSourceCode: true,
                    description: 'Direct AST-validated surgical modification of live production .js/.mjs source files (~75 LOC windowed functions). Does NOT just tune prompts or routing weights.'
                },
                q2_verificationGates: {
                    prePersistChecks: [
                        {
                            gate: 'AST Syntax Guard',
                            check: 'node --check & acorn AST parse',
                            measures: 'Zero syntax errors, exports preserved, structural AST validity'
                        },
                        {
                            gate: 'Poseidon Lobotomy Guard',
                            check: 'Line delta analysis (git diff --stat)',
                            measures: 'Net line count cannot drop >5% without explicit delete directive'
                        },
                        {
                            gate: 'Candidate Worktree Sandbox (EvalGate)',
                            check: 'Detached git worktree in %LOCALAPPDATA%/max-candidate-sandboxes',
                            measures: 'Fitness function & baseline delta: must achieve delta <= 0 (zero regression)'
                        },
                        {
                            gate: 'Isolated Jest Unit Test Gate',
                            check: 'node --experimental-vm-modules jest on affected test files',
                            measures: '100% green pass with 1-shot compiler/test repair before commit'
                        },
                        {
                            gate: 'LAN Peer Review (SOMA Queen)',
                            check: 'HTTP POST to http://192.168.1.254:3001/api/think',
                            measures: 'Independent code safety, non-redundancy, and structural consistency'
                        }
                    ]
                },
                q3_rollback: {
                    mechanism: 'Atomic timestamped backup file written to .max/backups/<filename>_<timestamp>.bak prior to any physical write.',
                    revertTrigger: 'Instant disk restore on test failure or syntax error; reverse topological rollback in OdysseyDAG for multi-step pipelines.'
                },
                q4_physicalPaths: [
                    'core/SelfImprovementEngine.js',
                    'core/CuriosityEngine.js',
                    'core/SelfEditor.js',
                    'core/CandidateSandbox.js',
                    'core/EvalGate.js',
                    'core/EvalHarness.js',
                    'core/OdysseyDAG.js',
                    'core/DevinBuildLoop.js'
                ]
            }
        });
    });

    // ── 3. Complete RSI Code Bundle Exporter ──────────────────────────────
    // SOMA Queen can GET /api/bridge/rsi/bundle to receive the exact source files.
    router.get('/rsi/bundle', async (req, res) => {
        const rsiFiles = [
            'core/SelfImprovementEngine.js',
            'core/CuriosityEngine.js',
            'core/SelfEditor.js',
            'core/CandidateSandbox.js',
            'core/EvalGate.js',
            'core/DevinBuildLoop.js'
        ];

        const payload = {
            sourceNode: 'machine_b',
            timestamp: new Date().toISOString(),
            files: {}
        };

        try {
            for (const relPath of rsiFiles) {
                const absPath = path.resolve(rootDir, relPath);
                try {
                    const content = await fs.readFile(absPath, 'utf8');
                    payload.files[relPath] = {
                        path: relPath,
                        lines: content.split('\n').length,
                        bytes: Buffer.byteLength(content, 'utf8'),
                        content
                    };
                } catch (readErr) {
                    payload.files[relPath] = {
                        path: relPath,
                        error: readErr.message
                    };
                }
            }
            res.json({ success: true, ...payload });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // ── 4. LAN Task Dispatch (SOMA → MAX) ─────────────────────────────────
    router.post('/execute', async (req, res) => {
        const { task, mode = 'inspect', timeoutMs = 120_000 } = req.body || {};
        if (!task || typeof task !== 'string') {
            return res.status(400).json({ error: 'task string is required' });
        }

        try {
            const result = await max.execute(task, {
                mode,
                source: 'soma_lan_bridge',
                tier: 'code',
                approvalTimeoutMs: timeoutMs
            });

            res.json({
                success: result.success,
                jobId: result.jobId,
                summary: result.summary,
                toolsUsed: result.toolsUsed || [],
                evidence: result.evidence || []
            });
        } catch (err) {
            res.status(500).json({ success: false, error: err.message });
        }
    });

    // ── 5. Training Bundle & Dataset Streaming (For Machine A RTX 5070) ────
    router.get('/training/info', async (req, res) => {
        const dpoPath = path.resolve(rootDir, '.max', 'dataset', 'sovereign_v3_dpo.json');
        const alpacaPath = path.resolve(rootDir, '.max', 'dataset', 'sovereign_v3_alpaca.json');
        const sharegptPath = path.resolve(rootDir, '.max', 'dataset', 'sovereign_v3_sharegpt.json');
        try {
            const dpoStat = await fs.stat(dpoPath).catch(() => null);
            const alpacaStat = await fs.stat(alpacaPath).catch(() => null);
            const sharegptStat = await fs.stat(sharegptPath).catch(() => null);
            res.json({
                nodeId: 'machine_b',
                gpuRecommendation: {
                    machineA: 'RTX 5070 (12GB VRAM)',
                    recommendedModel: '7B',
                    command: 'python finetune_unsloth.py --profile machine_a --format dpo --export_gguf'
                },
                datasets: {
                    dpo: {
                        path: '.max/dataset/sovereign_v3_dpo.json',
                        bytes: dpoStat?.size || 0,
                        endpoint: '/api/bridge/training/dataset?format=dpo'
                    },
                    alpaca: {
                        path: '.max/dataset/sovereign_v3_alpaca.json',
                        bytes: alpacaStat?.size || 0,
                        endpoint: '/api/bridge/training/dataset?format=alpaca'
                    },
                    sharegpt: {
                        path: '.max/dataset/sovereign_v3_sharegpt.json',
                        bytes: sharegptStat?.size || 0,
                        endpoint: '/api/bridge/training/dataset?format=sharegpt'
                    }
                },
                trainingScriptEndpoint: '/api/bridge/training/script'
            });
        } catch (err) {
            res.status(500).json({ error: err.message });
        }
    });

    router.get('/training/script', async (req, res) => {
        const scriptPath = path.resolve(rootDir, 'scripts', 'finetune_unsloth.py');
        try {
            const content = await fs.readFile(scriptPath, 'utf8');
            res.setHeader('Content-Type', 'text/x-python');
            res.setHeader('Content-Disposition', 'attachment; filename="finetune_unsloth.py"');
            res.send(content);
        } catch (err) {
            res.status(404).json({ error: err.message });
        }
    });

    router.get('/training/dataset', async (req, res) => {
        const format = String(req.query.format || 'dpo').toLowerCase();
        let filename = `sovereign_v3_${format}.json`;
        let filePath = path.resolve(rootDir, '.max', 'dataset', filename);
        
        try {
            await fs.access(filePath);
        } catch {
            filename = `sovereign_v2_${format}.json`;
            filePath = path.resolve(rootDir, '.max', 'dataset', filename);
        }

        try {
            res.setHeader('Content-Type', 'application/json');
            res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
            const content = await fs.readFile(filePath, 'utf8');
            res.send(content);
        } catch (err) {
            res.status(404).json({ error: err.message });
        }
    });

    // ── 6. Co-Evolution Telemetry Snapshot (MAX ↔ SOMA) ───────────────────
    router.get('/coevolution', async (req, res) => {
        try {
            const evolutionArchive = await getEvolutionSnapshot(max, rootDir);
            const datasetSpecs = [
                ['alpaca', 'sovereign_v3_alpaca.json'],
                ['sharegpt', 'sovereign_v3_sharegpt.json'],
                ['dpo', 'sovereign_v3_dpo.json'],
                ['rsiDpo', 'rsi_dpo_pairs.json']
            ];
            const datasets = {};
            for (const [key, fname] of datasetSpecs) {
                const filePath = path.resolve(rootDir, '.max', 'dataset', fname);
                try {
                    const st = await fs.stat(filePath);
                    let records = null;
                    try {
                        const parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
                        if (Array.isArray(parsed)) records = parsed.length;
                    } catch {}
                    datasets[key] = { path: `.max/dataset/${fname}`, bytes: st.size, records };
                } catch {
                    datasets[key] = { path: `.max/dataset/${fname}`, bytes: 0, records: 0 };
                }
            }

            let preflight = null;
            try {
                const preflightRaw = await fs.readFile(
                    path.resolve(rootDir, '.max', 'distillation', 'latest_inspect.json'),
                    'utf8'
                );
                preflight = JSON.parse(preflightRaw);
            } catch {}

            const appliedValues = max.selfImprovement?._appliedProposals instanceof Map
                ? [...max.selfImprovement._appliedProposals.values()].slice(-10).reverse()
                : [];

            res.json({
                ok: true,
                nodeId: max.nodeId || process.env.MAX_NODE_ID || 'machine_b',
                timestamp: new Date().toISOString(),
                somaBridge: {
                    url: max.soma?.baseUrl || process.env.SOMA_URL || 'http://192.168.1.254:3001',
                    available: Boolean(max.soma?.available || max.soma?._available),
                    signalConnected: Boolean(max.soma?._signalConnected)
                },
                evolutionArchive,
                rsi: {
                    status: max.selfImprovement?.getStatus?.() || null,
                    appliedRecent: appliedValues
                },
                datasets,
                preflight
            });
        } catch (err) {
            res.status(500).json({ ok: false, error: err.message });
        }
    });

    return router;
}

export default createBridgeRoutes;
