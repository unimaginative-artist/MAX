import os from 'os';
import { existsSync, readFileSync, writeSync } from 'fs';
import { execSync } from 'child_process';
import { MAX } from './core/MAX.js';
import { createServer } from './server/server.js';
import { startDiscordOllama } from './scripts/start-discord-ollama.mjs';

// Single-Instance Enforcement: Guarantee only ONE MAX daemon runs and connects to Discord
try {
    const cmd = `powershell -NoProfile -Command "Get-CimInstance Win32_Process -Filter \\"Name='node.exe'\\" | Where-Object { $_.ProcessId -ne ${process.pid} -and $_.CommandLine -like '*start-max-api.mjs*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"`;
    execSync(cmd, { stdio: 'ignore', timeout: 5000 });
} catch {}

// Process safety & crash resilience
const origProcessExit = process.exit;
process._allowExit = false;
process.exit = function(code) {
    const trace = new Error('process.exit trace').stack;
    const msg = `\n[MAX Process] 🚨 process.exit(${code}) called! Stack trace:\n${trace}\n`;
    try { writeSync(2, msg); } catch {}
    if (process._allowExit) {
        return origProcessExit.apply(this, arguments);
    }
    const guardMsg = `[MAX Process] 🛡️ Daemon Governor BLOCKED process.exit(${code}) to prevent daemon crash.\n`;
    try { writeSync(2, guardMsg); } catch {}
    return;
};
process.on('uncaughtException', (err) => {
    const msg = `\n[MAX Process] 💥 Uncaught exception: ${err?.stack || err?.message || err}\n`;
    try { writeSync(2, msg); } catch {}
});
process.on('unhandledRejection', (reason) => {
    const msg = `\n[MAX Process] ⚠️ Unhandled rejection: ${reason?.stack || reason?.message || reason}\n`;
    try { writeSync(2, msg); } catch {}
});
process.on('beforeExit', (code) => {
    const msg = `\n[MAX Process] ⚠️ beforeExit event fired with code ${code}\n`;
    try { writeSync(2, msg); } catch {}
});
process.on('exit', (code) => {
    if (!process.env.MAX_DISCORD_ENABLED) {
        const msg = `\n[MAX Process] 🛑 exit event fired with code ${code}\n`;
        try { writeSync(2, msg); } catch {}
    }
    const msg = `\n[MAX Process] 🛑 exit event fired with code ${code}\n`;
    try { writeSync(2, msg); } catch {}
});
const shutdownHooks = [];
const handleShutdown = (sig) => {
    const msg = `\n[MAX Process] 🛑 Received ${sig}. Shutting down gracefully...\n`;
    try { writeSync(2, msg); } catch {}
    for (const fn of shutdownHooks) {
        try { fn(); } catch {}
    }
    process._allowExit = true;
    origProcessExit(0);
};
process.on('SIGINT', () => handleShutdown('SIGINT'));
process.on('SIGTERM', () => handleShutdown('SIGTERM'));

// Brain loads provider credentials from config/api-keys.env. This launcher also
// needs its own routing and coordinator settings from the workspace .env.
if (existsSync('.env')) {
    const launchKeys = new Set([
        'BRAVE_SEARCH_API_KEY',
        'MAX_LOCAL_FIRST',
        'MAX_PRIME_URL',
        'MAX_PRIME_API_KEY',
        'SOMA_URL',
        'MAX_DAILY_BUDGET',
        'MAX_AUTO_APPROVE_SELF_MOD',
        'MAX_AUTONOMOUS_SELF_IMPROVE',
        'MAX_AUTONOMOUS_GOALS',
        'MAX_AUTONOMOUS_JUDGE',
        'MAX_DAILY_AUTO_RSI_CAP',
        'MAX_RSI_SYNTHESIZE_TESTS',
        'MAX_RSI_AUTO_GIT_COMMIT',
        'MAX_RSI_REQUIRE_PROOF'
    ]);
    for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
        const match = line.match(/^\s*([A-Za-z_][A-Za-z_0-9]*)\s*=\s*(.*?)\s*$/);
        if (!match || !launchKeys.has(match[1]) || process.env[match[1]] !== undefined) continue;
        process.env[match[1]] = match[2].replace(/^(["'])(.*)\1$/, '$2');
    }
}
process.env.LOCAL_FIRST = process.env.LOCAL_FIRST ?? process.env.MAX_LOCAL_FIRST ?? 'false';

// Safe all-day autonomy configuration
process.env.MAX_API_BACKGROUND = 'true';
process.env.MAX_AUTONOMOUS_GOALS = process.env.MAX_AUTONOMOUS_GOALS || 'true';
process.env.MAX_AUTONOMOUS_JUDGE = process.env.MAX_AUTONOMOUS_JUDGE || 'true';
process.env.MAX_AUTONOMOUS_CI = 'false'; // Keep infinite CI test loops strictly off
process.env.MAX_CLUSTER_ROLE = 'worker';
process.env.MAX_NODE_ID = 'machine_b';
process.env.MAX_AUTO_APPROVE = process.env.MAX_AUTO_APPROVE || 'write';
process.env.MAX_ECO_MODE = 'true'; // Thermal governor: 45s pacing & unit-only test runs
process.env.MAX_WORKER_ALLOW_CLOUD = 'true'; // Permit DeepSeek & SOMA cloud/LAN tiers when available
process.env.MAX_DISCORD_ENABLED = 'true';
process.env.MAX_EXTERNAL_SEND = 'true';
process.env.MAX_AUTONOMOUS_SELF_IMPROVE = 'true';
process.env.MAX_DAILY_AUTO_RSI_CAP = process.env.MAX_DAILY_AUTO_RSI_CAP || 'unlimited';
process.env.MAX_RSI_SYNTHESIZE_TESTS = process.env.MAX_RSI_SYNTHESIZE_TESTS || 'true';
process.env.MAX_RSI_AUTO_GIT_COMMIT = process.env.MAX_RSI_AUTO_GIT_COMMIT || 'true';
process.env.MAX_RSI_REQUIRE_PROOF = process.env.MAX_RSI_REQUIRE_PROOF || 'true';
process.env.MAX_DAILY_BUDGET = process.env.MAX_DAILY_BUDGET || '0.50';
process.env.SOMA_URL = process.env.SOMA_URL || 'http://192.168.1.254:3001';
// Operator-selected local roster: chat, coding, and quick/background responses.
process.env.LOCAL_FIRST = 'true';
process.env.MAX_LOCAL_FIRST = 'true';
const LOCAL_QWEN35 = 'hf.co/HauhauCS/Qwen3.5-4B-Uncensored-HauhauCS-Aggressive:Q4_K_M';
process.env.OLLAMA_MODEL = LOCAL_QWEN35;
// Keep ONE unified model resident on the 4 GB GTX 1650 Ti — loading a separate 1.5B fast model
// evicts Qwen3.5-4B from VRAM every 45s, causing 30s+ reload timeouts and dumb 1.5B coding fallbacks.
process.env.OLLAMA_MODEL_FAST = LOCAL_QWEN35;
process.env.OLLAMA_MODEL_SMART = LOCAL_QWEN35;
process.env.OLLAMA_MODEL_VISION = LOCAL_QWEN35;
process.env.OLLAMA_MODEL_CODE = LOCAL_QWEN35;
// GTX 1650 Ti (4 GB VRAM): 4096 ctx fits Qwen3.5-4B on GPU (~3.0 GiB); 8192 spills to CPU (4.76 GiB) and triggers Discord 23s timeouts.
// Large files are handled via ContextPagerArbiter (context:page_lines / context:page_symbol) + ToolTurnFormatter head/tail.
process.env.MAX_OLLAMA_NUM_CTX = process.env.MAX_OLLAMA_NUM_CTX || '4096';

// Keep HTTP/approval handling schedulable while Ollama is CPU-bound. Heavy
// background work is paced by MAX_ECO_MODE rather than starving the API process.
try {
    os.setPriority(process.pid, os.constants.priority.PRIORITY_NORMAL);
    console.log('🌿 Eco pacing active; API process priority is Normal');
} catch {}

console.log('🚀 Launching MAX API Server on port 3100 (Autonomous Cluster Worker Mode)...');
await startDiscordOllama();
const max = new MAX({
    mode: 'api',
    runtimeMode: 'api',
    clusterRole: 'worker',
    nodeId: 'machine_b'
});
await max.initialize();

const port = process.env.MAX_PORT ? parseInt(process.env.MAX_PORT, 10) : 3100;
await createServer(max, { port, host: '0.0.0.0' });
console.log(`✅ MAX REST API running at http://0.0.0.0:${port}`);

// Start 24/7 Quant Trading Sentinel on Machine B (Paper Simulated Mode)
if (process.env.MAX_QUANT_SENTINEL !== 'false') {
    try {
        const { ClusterTradingSentinel } = await import('./core/quant/ClusterTradingSentinel.js');
        const sentinel = new ClusterTradingSentinel({
            somaCoreUrl: process.env.SOMA_URL || 'http://192.168.1.254:3001',
            apiKey: process.env.MAX_PRIME_API_KEY || process.env.SOMA_API_KEY || '',
            pollIntervalMs: Number(process.env.MAX_QUANT_POLL_MS) || 60000,
            cooldownMs: 3600000,
            dryRun: false
        });
        sentinel.start().catch((err) => {
            console.warn(`[QuantSentinel] Background cycle warning: ${err.message}`);
        });
        max.quantSentinel = sentinel;
        sentinel.on('signal_ack', (ack) => {
            max.financeRadar?.dispatchSignal?.(ack).catch(() => {});
        });
        shutdownHooks.push(() => sentinel.stop());
        console.log('📈 [QuantSentinel] 24/7 Cluster Trading Sentinel ONLINE on Machine B');
    } catch (sentinelErr) {
        console.warn(`[QuantSentinel] Failed to boot sentinel: ${sentinelErr.message}`);
    }
}

// Announce worker readiness to Machine A coordinator
const coordinatorUrl = process.env.MAX_COORDINATOR_URL || process.env.MAX_PRIME_URL || 'http://192.168.1.254:3100';
const primeApiKey = process.env.MAX_PRIME_API_KEY || '';
setTimeout(async () => {
    try {
        console.log(`[Cluster] 📡 Announcing machine_b to coordinator at ${coordinatorUrl}...`);
        const res = await fetch(`${coordinatorUrl}/api/swarm/control/refresh`, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${primeApiKey}`,
                'Content-Type': 'application/json',
                'X-Max-Node-Id': 'machine_b'
            }
        });
        if (res.ok) {
            console.log(`[Cluster] ✅ Successfully registered with coordinator at ${coordinatorUrl}`);
        } else {
            console.warn(`[Cluster] ⚠️ Coordinator responded with HTTP ${res.status}`);
        }
    } catch (err) {
        console.warn(`[Cluster] ⚠️ Could not contact coordinator: ${err.message}`);
    }
}, 3000);
