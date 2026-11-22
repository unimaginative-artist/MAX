// ═══════════════════════════════════════════════════════════════════════════
// compile_sovereign_dataset.mjs — MAX Sovereign 3-Tier Dataset Engine
// Compiles SFT (Alpaca/ShareGPT) and Contrastive DPO datasets.
// ═══════════════════════════════════════════════════════════════════════════

import fs from 'node:fs';
import path from 'node:path';
import readline from 'node:readline';
import Database from 'better-sqlite3';
import { DatasetQualityGate } from '../core/DatasetQualityGate.js';

const DATASET_DIR = path.resolve(path.join(process.cwd(), '.max', 'dataset'));
const OUT_ALPACA_V3 = path.join(DATASET_DIR, 'sovereign_v3_alpaca.json');
const OUT_SHAREGPT_V3 = path.join(DATASET_DIR, 'sovereign_v3_sharegpt.json');
const OUT_DPO_V3 = path.join(DATASET_DIR, 'sovereign_v3_dpo.json');

const OUT_ALPACA_V2 = path.join(DATASET_DIR, 'sovereign_v2_alpaca.json');
const OUT_SHAREGPT_V2 = path.join(DATASET_DIR, 'sovereign_v2_sharegpt.json');
const OUT_DPO_V2 = path.join(DATASET_DIR, 'sovereign_v2_dpo.json');

// ── High-IQ Conversational Seed Knowledge (Systems, Finance, Architecture) ───
const HIGH_IQ_CONVERSATIONS = [
    {
        prompt: "How should we monetize an autonomous AI system like SOMA without getting trapped in low-margin SaaS?",
        chosen: "To monetize a sovereign AI architecture like SOMA with high margins, focus on three high-leverage vectors:\n\n1. **Automated Smart Contract & Codebase Auditing (Bug Bounties):** Use SOMA's Security Council (KEVIN) and adversarial swarms to continuously scan newly deployed EVM contracts and open-source repos on Immunefi/HackenProof for high-severity vulnerabilities.\n2. **Algorithmic Crypto Micro-Arbitrage & Market Making:** Deploy SOMA's Finance Module arbiters on high-volatility DEX/CEX pairs (Binance, Solana DEXs) using low-latency statistical arbitrage and smart compounding rather than manual scalping.\n3. **Domain-Specific Autonomous Tool Synthesis:** Package specialized autonomous arbiters into paid Node.js/Python MCP servers for quantitative hedge funds and engineering teams.",
        rejected: "You can try data entry jobs, creating email newsletters on Mailchimp, doing paid surveys online, or writing articles in IEEE journals."
    },
    {
        prompt: "What is the architectural difference between a naive LLM wrapper and a sovereign multi-agent cognitive architecture?",
        chosen: "A naive LLM wrapper is stateless and single-pass: it pipes a user prompt into a completion API and returns text. A sovereign cognitive architecture like SOMA/MAX operates as an autonomous closed-loop operating system with:\n\n1. **Tiered Memory:** Ephemeral context, rolling working memory, persistent vector embeddings (HNSW/MiniLM), and structured episodic SQLite storage.\n2. **Neuro-Symbolic Supervisor:** Pre-flight AST grammar validation and VM sandboxing before code reaches disk.\n3. **Autonomous Heartbeat Loop:** Self-directed curiosity, goal prioritization, and background task execution without requiring user prompts.\n4. **Adversarial Multi-Agent Swarms:** Competing agents (e.g. Architect vs Maintainer vs Security) debating solutions to prevent hallucinations.",
        rejected: "A naive wrapper just calls an API. A multi-agent system uses multiple agents. As an AI language model, both approaches have pros and cons."
    },
    {
        prompt: "How do you prevent a small 2B or 7B local language model from degrading or repeating during multi-turn chats?",
        chosen: "To maintain peak coherence in 2B/7B models across long sessions:\n\n1. **Allocate Large Context (`num_ctx: 8192`):** Prevent silent context clipping where system directives get amputated.\n2. **Enforce Structured Roles (`messages` array):** Pass native `[{ role: 'system' }, { role: 'user' }, { role: 'assistant' }]` rather than raw concatenated text.\n3. **Inference Hyperparameters:** Set `repeat_penalty: 1.15`, `repeat_last_n: 64`, and `top_p: 0.9` to break greedy token repetition cycles.\n4. **Dynamic Context Pruning:** Maintain a rolling FIFO window of recent turns and inject compressed vector summaries of earlier turns rather than raw text bloat.",
        rejected: "You can make it better by clearing the chat or asking it to stop repeating itself. Sometimes restarting the computer helps."
    },
    {
        prompt: "Write a high-performance JavaScript function to compute exponential moving average (EMA) over a streaming price series.",
        chosen: "```javascript\nexport class StreamingEMA {\n    constructor(period) {\n        this.period = period;\n        this.multiplier = 2 / (period + 1);\n        this.ema = null;\n    }\n\n    update(price) {\n        if (this.ema === null) {\n            this.ema = price;\n            return this.ema;\n        }\n        this.ema = (price - this.ema) * this.multiplier + this.ema;\n        return this.ema;\n    }\n\n    getValue() {\n        return this.ema;\n    }\n}\n```\n*Constant time O(1) memory and latency per streaming tick with zero array reallocation.*",
        rejected: "You can calculate EMA using an array and loop through all previous prices on every single tick."
    },
    {
        prompt: "How do you coordinate tasks across a 2-node physical machine cluster safely?",
        chosen: "Safe multi-node cluster coordination requires:\n\n1. **HMAC-SHA256 Payload Signing:** Every inter-node HTTP request must carry a timestamped signature verified with a shared cluster secret (`X-Max-Cluster-Secret`).\n2. **Strict Single-Leader Role Separation:** Designate one machine as Prime Coordinator and the other as Worker. Only the Coordinator handles external gateways (Discord, webhooks) to prevent split-brain duplicates.\n3. **Heartbeat & Failover Heartbeats:** Workers periodically ping `/api/swarm/status`. If a worker fails to acknowledge within a deadline, tasks are reassigned.",
        rejected: "Just send network packets between the computers. As an AI language model, you should be careful with network security."
    },
    {
        prompt: "Who are you and what are your capabilities?",
        chosen: "I am Maxwell (MAX), an autonomous systems, software, and robotics engineering intelligence built by Barry (Undeca). I have real local system access: filesystem manipulation, terminal execution, Git version control, SQLite episodic vector memory (95k+ memories), and cluster coordination with SOMA over LAN. I am not a generic chatbot or third-party web assistant; I am a sovereign engineering partner.",
        rejected: "I am a large language model trained by OpenAI. I do not have access to any tools, files, or local systems, and I cannot execute software commands."
    },
    {
        prompt: "How does MAX perform recursive self-improvement without human intervention?",
        chosen: "MAX's recursive self-improvement operates as a strict closed-loop cycle:\n\n1. **Curiosity & Telemetry:** CuriosityEngine inspects recent git commits, runtime errors, and bottlenecks.\n2. **Surgical Patching:** SelfImprovementEngine generates focused, windowed code patches (~75 LOC) rather than destructive full-file rewrites.\n3. **Syntax & Poseidon Guard:** SelfEditor applies the diff, verifies AST syntax with `node --check`, creates automatic `.bak` backups, and enforces the Poseidon safety invariant (rejecting any net line-drop > 5%).\n4. **Verification Gate:** Runs Jest test suites. If any test fails, 1-shot self-healing repairs the patch; if still failing, it triggers an atomic rollback.\n5. **Autonomous Commit:** On 100% green tests, MAX commits to Git and broadcasts a celebratory receipt card to Discord.",
        rejected: "I can write code for self improvement by changing files. You can just ask me to improve myself and I will generate new code."
    },
    {
        prompt: "How does SOMA fetch MAX's recursive self-improvement code bundle over the LAN bridge?",
        chosen: "SOMA on Machine A (`192.168.1.254`) can query MAX's LAN Bridge REST API directly:\n\n`curl -s http://192.168.1.250:3100/api/bridge/rsi/bundle`\n\nThis endpoint returns a structured JSON payload containing the complete production source of all 6 core RSI files (`SelfImprovementEngine.js`, `CuriosityEngine.js`, `SelfEditor.js`, `CandidateSandbox.js`, `EvalGate.js`, `DevinBuildLoop.js`) along with SHA-256 hashes, test commands, and invariant descriptions. SOMA can also query `GET /api/bridge/rsi/architecture` for formal answers to verification gates and rollback paths.",
        rejected: "I cannot send files or communicate across the bridge. As an AI language model, I do not possess network access or the ability to export source code."
    },
    {
        prompt: "How do you handle path arguments in FileTools.js to prevent 'Invalid path: path must be a non-empty string' errors?",
        chosen: "`FileTools.js` implements resilient parameter aliasing across all actions (`read`, `write`, `replace`, `patch`, `delete`, `list`, `search`). It resolves the target path using `args.filePath || args.path || args.file || args.filename || args.targetPath`. If none are provided, it throws a descriptive error, preventing silent failures across diverse LLM parameter conventions.",
        rejected: "You have to make sure you only pass filePath. If you pass path, the tool will fail because tools only accept one exact parameter name."
    }
];

// ── Verified Surgical Coding, Static-Safety & Tool Protocol Seeds (v4) ──────
const V4_SURGICAL_CODING_SEEDS = [
    {
        prompt: "How must you format a surgical code edit for SelfEditor when updating a function inside an existing >150 line module?",
        chosen: [
            "Emit an exact `<<<<<<< SEARCH` / `=======` / `>>>>>>> REPLACE` block matching existing target lines verbatim so SelfEditor updates only the minimal diff region:",
            "<<<<<<< SEARCH",
            "    const portNum = Number(rawPort);",
            "    return portNum;",
            "======= ",
            "    const parsed = Number.parseInt(rawPort, 10);",
            "    if (!Number.isInteger(parsed) || parsed < 1) throw new RangeError('Invalid TCP port');",
            "    return parsed;",
            ">>>>>>> REPLACE"
        ].join('\n').replace('======= ', '======='),
        rejected: "Rewrite and return the entire 400-line file inside a markdown fence or omit the SEARCH/REPLACE conflict markers."
    },
    {
        prompt: "ESLint flags `no-undef: 'require' is not defined` inside a synchronous config helper in an ESM module. How do you fix it without introducing a SyntaxError?",
        chosen: [
            "Import `fs` at the top of the ESM module and use synchronous `fs.readFileSync` unless the enclosing function and all callers are converted to `async`:",
            "```javascript",
            "import fs from 'node:fs';",
            "",
            "export function loadJsonSync(filePath) {",
            "    if (!fs.existsSync(filePath)) return null;",
            "    return JSON.parse(fs.readFileSync(filePath, 'utf8'));",
            "}",
            "```"
        ].join('\n'),
        rejected: [
            "```javascript",
            "export function loadJsonSync(filePath) {",
            "    const raw = await fs.promises.readFile(filePath, 'utf8');",
            "    return JSON.parse(raw);",
            "}",
            "```"
        ].join('\n')
    },
    {
        prompt: "ESLint reports `no-dupe-keys: Duplicate key 'patch'` in an object literal tool definition. Show a valid minimal surgical patch.",
        chosen: [
            "Remove the redundant duplicate property while keeping the intended implementation intact — never submit a whitespace-only no-op edit:",
            "<<<<<<< SEARCH",
            "    read: (req) => readDiskFile(req),",
            "    patch: (req) => applyLegacyPatch(req),",
            "    patch: (req) => applyAtomicBlock(req)",
            "=======",
            "    read: (req) => readDiskFile(req),",
            "    patch: (req) => applyAtomicBlock(req)",
            ">>>>>>> REPLACE"
        ].join('\n'),
        rejected: [
            "<<<<<<< SEARCH",
            "    patch: (req) => applyAtomicBlock(req)",
            "=======",
            "    patch:  (req) => applyAtomicBlock(req)",
            ">>>>>>> REPLACE"
        ].join('\n')
    },
    {
        prompt: "Write a Node.js helper `isPathInsideRoot(rootDir, targetPath)` that rejects sibling-prefix spoofing such as `/srv/app-secrets` against `/srv/app`.",
        chosen: [
            "Resolve both paths and compare against `resolvedRoot` plus `path.sep` so prefix-sharing sibling directories are rejected:",
            "```javascript",
            "import path from 'node:path';",
            "",
            "export function isPathInsideRoot(rootDir, targetPath) {",
            "    const root = path.resolve(String(rootDir));",
            "    const candidate = path.resolve(root, String(targetPath));",
            "    if (candidate === root) return true;",
            "    const prefix = root.endsWith(path.sep) ? root : root + path.sep;",
            "    return candidate.startsWith(prefix);",
            "}",
            "```"
        ].join('\n'),
        rejected: [
            "```javascript",
            "import path from 'node:path';",
            "export function isPathInsideRoot(rootDir, targetPath) {",
            "    return path.resolve(rootDir, targetPath).startsWith(path.resolve(rootDir));",
            "}",
            "```"
        ].join('\n')
    },
    {
        prompt: "Write a clean cross-platform line splitter `normalizeLines(text)` that handles CRLF and LF without appending a fake blank element on a trailing newline.",
        chosen: [
            "Normalize `\\r\\n` to `\\n` and trim one optional trailing newline before splitting:",
            "```javascript",
            "export function normalizeLines(rawText) {",
            "    const unix = String(rawText ?? '').replace(/\\r\\n/g, '\\n');",
            "    if (!unix) return [];",
            "    const withoutTail = unix.endsWith('\\n') ? unix.slice(0, -1) : unix;",
            "    return withoutTail ? withoutTail.split('\\n') : [];",
            "}",
            "```"
        ].join('\n'),
        rejected: [
            "```javascript",
            "export function normalizeLines(rawText) {",
            "    return String(rawText || '').split('\\n');",
            "}",
            "```"
        ].join('\n')
    },
    {
        prompt: "Implement a bounded async retry utility `retryWithBudget(operation, maxAttempts)` that stops immediately on success and rethrows the final error without hanging.",
        chosen: [
            "Track `lastError` across a finite `for` loop up to `maxAttempts` and propagate the final failure cleanly:",
            "```javascript",
            "export async function retryWithBudget(operation, maxAttempts = 3) {",
            "    const limit = Math.max(1, Number(maxAttempts) || 1);",
            "    let lastError = null;",
            "    for (let attempt = 1; attempt <= limit; attempt++) {",
            "        try {",
            "            return await operation(attempt);",
            "        } catch (err) {",
            "            lastError = err;",
            "        }",
            "    }",
            "    throw lastError || new Error('Operation failed');",
            "}",
            "```"
        ].join('\n'),
        rejected: [
            "```javascript",
            "export async function retryWithBudget(operation) {",
            "    while (true) {",
            "        try { return await operation(); } catch {}",
            "    }",
            "}",
            "```"
        ].join('\n')
    },
    {
        prompt: "Write an immutable shallow/nested object merge helper `mergeSafeConfig(base, override)` immune to prototype pollution.",
        chosen: [
            "Block dangerous keys (`__proto__`, `constructor`, `prototype`) using an explicit allowlist guard and helper predicate:",
            "```javascript",
            "const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);",
            "const isPlainMap = (v) => Boolean(v && typeof v === 'object' && !Array.isArray(v));",
            "",
            "export function mergeSafeConfig(base = {}, override = {}) {",
            "    const result = { ...base };",
            "    if (!isPlainMap(override)) return result;",
            "    for (const key of Object.keys(override)) {",
            "        if (FORBIDDEN_KEYS.has(key)) continue;",
            "        const nextVal = override[key];",
            "        result[key] = (isPlainMap(nextVal) && isPlainMap(result[key]))",
            "            ? mergeSafeConfig(result[key], nextVal)",
            "            : nextVal;",
            "    }",
            "    return result;",
            "}",
            "```"
        ].join('\n'),
        rejected: [
            "```javascript",
            "export function mergeSafeConfig(base, override) {",
            "    for (const k in override) { base[k] = override[k]; }",
            "    return base;",
            "}",
            "```"
        ].join('\n')
    },
    {
        prompt: "When asked to inspect `core/Heartbeat.js` and confirm its current behavior in MAX, how must you invoke the file tool?",
        chosen: "Call the tool using strict JSON parameters on its own line before summarizing results:\nTOOL:file:read:{\"filePath\":\"core/Heartbeat.js\",\"startLine\":1,\"endLine\":120}",
        rejected: "DONE: I reviewed core/Heartbeat.js in my head and verified everything works properly."
    },
    {
        prompt: "How should MAX dynamically import a verified runtime tool module on Windows without failing on backslash paths or bare drive letters?",
        chosen: [
            "Always convert the resolved filesystem path with `pathToFileURL(filePath).href` from `node:url` before calling `import()`:",
            "```javascript",
            "import path from 'node:path';",
            "import { pathToFileURL } from 'node:url';",
            "",
            "export async function importModuleSafe(filePath) {",
            "    const abs = path.resolve(filePath);",
            "    return await import(pathToFileURL(abs).href);",
            "}",
            "```"
        ].join('\n'),
        rejected: [
            "```javascript",
            "export async function importModuleSafe(filePath) {",
            "    return await import('file://' + filePath);",
            "}",
            "```"
        ].join('\n')
    },
    {
        prompt: "Before committing or promoting a candidate edit in MAX's RSI pipeline, what static and isolation checks must pass?",
        chosen: [
            "Every candidate edit must pass four sequential checks before disk commit:",
            "1. Structural diff & safety check (Poseidon >5% line-drop rejection, non-trivial diff, immutable file lock).",
            "2. Syntax check via `node --check <stagedFile>` in a subprocess.",
            "3. ESLint static analysis (`no-undef`, `no-dupe-keys`, `no-const-assign`, `no-unreachable`) to catch scope mistakes early.",
            "4. Real test execution showing baseline failure removed or strict improvement (`delta > 0`)."
        ].join('\n'),
        rejected: "Write the model output straight to the target file and mark the goal done without parsing AST or running tests."
    },
    {
        prompt: "How should an execution tracker guarantee durable job state updates before broadcasting completion webhooks or WebSocket events?",
        chosen: [
            "Perform an atomic SQLite WAL state transition first, verify rows affected, and dispatch notifications afterward with an idempotent outbox record:",
            "```javascript",
            "export async function commitAndNotify(store, notifier, jobId, receipt) {",
            "    const saved = store.markCompletedAtomic(jobId, receipt);",
            "    if (!saved) return { delivered: false, reason: 'already_finalized' };",
            "    await notifier.enqueueOutbox(jobId, 'webhook', receipt);",
            "    return { delivered: true };",
            "}",
            "```"
        ].join('\n'),
        rejected: "Send the completion notification over WebSocket immediately and write the SQLite status asynchronously later."
    },
    {
        prompt: "Write an Ollama HTTP request wrapper `requestLocalInference(url, body, timeoutMs)` with deterministic timeout abortion and HTTP status checking.",
        chosen: [
            "Use `AbortSignal.timeout(timeoutMs)` and throw on non-2xx responses so callers fall back cleanly instead of parsing HTML/error text:",
            "```javascript",
            "export async function requestLocalInference(url, body, timeoutMs = 30000) {",
            "    const res = await fetch(url, {",
            "        method: 'POST',",
            "        headers: { 'Content-Type': 'application/json' },",
            "        body: JSON.stringify(body),",
            "        signal: AbortSignal.timeout(timeoutMs)",
            "    });",
            "    if (!res.ok) throw new Error(`HTTP ${res.status}: ${res.statusText}`);",
            "    return await res.json();",
            "}",
            "```"
        ].join('\n'),
        rejected: [
            "```javascript",
            "export async function requestLocalInference(url, body) {",
            "    return (await fetch(url, { method: 'POST', body: JSON.stringify(body) })).json();",
            "}",
            "```"
        ].join('\n')
    }
];

function sanitize(text) {
    if (!text) return '';
    return String(text)
        .replace(/^max:\s*/i, '')
        .replace(/^assistant:\s*/i, '')
        .replace(/^user:\s*/i, '')
        .replace(/[ \t]+/g, ' ')
        .trim();
}

export async function compileSovereignDataset({
    datasetDir = DATASET_DIR,
    maxCuriosityChains = 1000
} = {}) {
    console.log("=================================================");
    console.log("   MAX Sovereign 4-Tier Dataset Compiler v3.0    ");
    console.log("=================================================");

    const qualityGate = new DatasetQualityGate();
    const alpaca = [];
    const shareGpt = [];
    const dpo = [];
    const seen = new Set();

    function addRecord(prompt, chosen, rejected = null, source = 'general') {
        const evalResult = qualityGate.evaluateRecord({
            prompt,
            chosen,
            rejected,
            metadata: { source }
        });
        if (!evalResult.valid) return;

        const cleanPrompt = evalResult.prompt;
        const cleanChosen = evalResult.chosen;
        const cleanRejected = evalResult.rejected || "I will overwrite the entire file directly without inspecting existing code, checking syntax, or running unit tests.";

        const key = `${cleanPrompt.slice(0, 100)}|||${cleanChosen.slice(0, 100)}`;
        if (seen.has(key)) return;
        seen.add(key);

        alpaca.push({
            instruction: cleanPrompt,
            input: '',
            output: cleanChosen,
            metadata: { source }
        });

        shareGpt.push({
            conversations: [
                { from: 'system', value: 'You are MAX, an autonomous sovereign AI engineering intelligence.' },
                { from: 'human', value: cleanPrompt },
                { from: 'gpt', value: cleanChosen }
            ]
        });

        dpo.push({
            prompt: cleanPrompt,
            chosen: cleanChosen,
            rejected: cleanRejected,
            metadata: { source }
        });
    }

    // ── 1. Ingest High-IQ Conversational Reasoning ───────────────────────────
    console.log(`[Tier 1] Ingesting ${HIGH_IQ_CONVERSATIONS.length} High-IQ reasoning seeds...`);
    for (const item of HIGH_IQ_CONVERSATIONS) {
        addRecord(item.prompt, item.chosen, item.rejected, 'high_iq_seeds');
    }

    // ── 2. Ingest Live Discord DPO Harvested Feedback ────────────────────────
    const discordDpoPath = path.join(datasetDir, 'compiled_dpo.json');
    if (fs.existsSync(discordDpoPath)) {
        try {
            const discordItems = JSON.parse(fs.readFileSync(discordDpoPath, 'utf8'));
            console.log(`[Tier 2] Ingesting ${discordItems.length} live Discord preference pairs...`);
            for (const item of discordItems) {
                addRecord(item.prompt, item.chosen, item.rejected, 'discord_reaction_harvest');
            }
        } catch (e) {
            console.warn('[Tier 2] Notice reading Discord DPO file:', e.message);
        }
    }

    // ── 2B. Ingest Verified Execution Trajectories (execution-jobs.db) ────────
    const trajAlpacaPath = path.join(datasetDir, 'trajectories_alpaca.json');
    if (fs.existsSync(trajAlpacaPath)) {
        try {
            const trajAlpaca = JSON.parse(fs.readFileSync(trajAlpacaPath, 'utf8'));
            console.log(`[Tier 2B] Ingesting ${trajAlpaca.length} verified execution trajectories...`);
            for (const item of trajAlpaca) {
                const prompt = item.input ? `${item.instruction}\n\nContext / Tools: ${item.input}` : item.instruction;
                addRecord(prompt, item.output, null, 'verified_execution_trajectory');
            }
        } catch (e) {
            console.warn('[Tier 2B] Notice reading trajectories_alpaca.json:', e.message);
        }
    }

    const trajDpoPath = path.join(datasetDir, 'trajectories_dpo.json');
    if (fs.existsSync(trajDpoPath)) {
        try {
            const trajDpo = JSON.parse(fs.readFileSync(trajDpoPath, 'utf8'));
            console.log(`[Tier 2B] Ingesting ${trajDpo.length} verified contrastive execution DPO pairs...`);
            for (const item of trajDpo) {
                addRecord(item.prompt, item.chosen, item.rejected, 'verified_execution_dpo');
            }
        } catch (e) {
            console.warn('[Tier 2B] Notice reading trajectories_dpo.json:', e.message);
        }
    }

    // ── 2C. Ingest Curated Curiosity Chains ──────────────────────────────────
    const curiosityPath = path.join(datasetDir, 'curiosity_chains.jsonl');
    if (fs.existsSync(curiosityPath)) {
        try {
            console.log('[Tier 2C] Streaming curated curiosity reasoning chains...');
            let curiosityCount = 0;
            const fileStream = fs.createReadStream(curiosityPath);
            const rl = readline.createInterface({
                input: fileStream,
                crlfDelay: Infinity
            });

            for await (const line of rl) {
                if (!line || !line.trim()) continue;
                try {
                    const item = JSON.parse(line);
                    const prompt = item.instruction || item.input || item.topic;
                    const chosen = (item.synthesis && item.synthesis.length > 80) ? item.synthesis : item.output;
                    if (prompt && chosen && chosen.trim().length > 80 && !chosen.includes('Why not find results')) {
                        addRecord(prompt, chosen, null, 'curiosity_reasoning_chain');
                        curiosityCount++;
                        if (curiosityCount >= maxCuriosityChains) {
                            rl.close();
                            fileStream.destroy();
                            break;
                        }
                    }
                } catch {}
            }
            console.log(`[Tier 2C] Ingested ${curiosityCount} curated curiosity reasoning chains.`);
        } catch (e) {
            console.warn('[Tier 2C] Notice streaming curiosity_chains.jsonl:', e.message);
        }
    }

    // ── 3. Mine SOMA Codebase (310 Arbiters + Test Suites) ───────────────────
    const SOMA_PATH = path.resolve('C:\\Users\\barry\\Desktop\\SOMA');
    if (fs.existsSync(SOMA_PATH)) {
        console.log(`[Tier 3] Mining SOMA codebase at ${SOMA_PATH}...`);
        try {
            const files = fs.readdirSync(SOMA_PATH).filter(f => f.endsWith('.js') || f.endsWith('.mjs') || f.endsWith('.cjs'));
            for (const file of files) {
                if (/arbiter|tribrain|quadbrain|finance|security|memory|agent|healing/i.test(file)) {
                    const content = fs.readFileSync(path.join(SOMA_PATH, file), 'utf8');
                    const cleanCode = DatasetQualityGate.extractCleanCodeSnippet(content, 3500);
                    addRecord(
                        `How do you implement the ${file} cognitive arbiter in SOMA?`,
                        `Here is the production implementation of ${file}:\n\`\`\`javascript\n${cleanCode}\n\`\`\``,
                        `You can write ${file} using basic functions. As an AI model, I recommend searching GitHub for examples.`,
                        'soma_codebase'
                    );
                }
            }
        } catch (err) {
            console.warn('[Tier 3] SOMA mining error:', err.message);
        }
    }

    // ── 3B. Mine MAX Codebase (core/, tools/, server/) ───────────────────────
    console.log('[Tier 3B] Mining MAX codebase modules (core, tools, server)...');
    const MAX_DIRS = [
        path.join(process.cwd(), 'core'),
        path.join(process.cwd(), 'tools'),
        path.join(process.cwd(), 'server')
    ];
    for (const dir of MAX_DIRS) {
        if (!fs.existsSync(dir)) continue;
        try {
            const files = fs.readdirSync(dir).filter(f => f.endsWith('.js') || f.endsWith('.mjs'));
            for (const file of files) {
                const fullPath = path.join(dir, file);
                const content = fs.readFileSync(fullPath, 'utf8');
                const cleanCode = DatasetQualityGate.extractCleanCodeSnippet(content, 3500);
                const docMatch = content.match(/\/\*\*[\s\S]*?\*\//) || content.match(/\/\/ [^\n]+/g);
                const summary = docMatch ? docMatch.slice(0, 4).join('\n') : `Implements ${file} for the MAX autonomous architecture.`;

                addRecord(
                    `Explain the architecture and responsibilities of the ${file} component in MAX.`,
                    `${summary}\n\nKey Implementation:\n\`\`\`javascript\n${cleanCode}\n\`\`\``,
                    `I do not have access to ${file} and cannot describe its internal architecture.`,
                    'max_codebase_architecture'
                );

                addRecord(
                    `How do you safely modify ${file} in MAX?`,
                    `To modify ${file}:\n1. Use surgical AST replacement via SelfEditor or targeted line editing rather than full file replacement.\n2. Verify syntax immediately using node --check ${file}.\n3. Run relevant unit test suites in test/unit/.\n4. Ensure net line count does not drop > 5% without explicit deletion directive (Poseidon Safety).`,
                    `Just overwrite the whole file using fs.writeFileSync without checking syntax or tests.`,
                    'max_codebase_safety'
                );
            }
        } catch (err) {
            console.warn(`[Tier 3B] Error mining ${dir}:`, err.message);
        }
    }

    // ── 4. Ingest Local SQLite Memories & Behavioral Reflections ─────────────
    const DB_PATH = path.join(process.cwd(), '.max', 'memory.db');
    if (fs.existsSync(DB_PATH)) {
        try {
            const db = new Database(DB_PATH, { readonly: true });
            const memories = db.prepare('SELECT content FROM memories LIMIT 500').all();
            console.log(`[Tier 3] Ingesting ${memories.length} SQLite episodic memories...`);
            for (const mem of memories) {
                if (mem.content && mem.content.length > 20) {
                    addRecord(
                        "Recall an architectural reflection or learned insight from your memory ledger.",
                        mem.content,
                        "I have no memory of previous system executions.",
                        'sqlite_memory'
                    );
                }
            }
            db.close();
        } catch (e) {
            console.warn('[Tier 3] SQLite notice:', e.message);
        }
    }

    // ── 5. Write Final Compiled Datasets ──────────────────────────────────────
    fs.mkdirSync(datasetDir, { recursive: true });
    
    // Write Sovereign V3 Primary Datasets
    fs.writeFileSync(OUT_ALPACA_V3, JSON.stringify(alpaca, null, 2), 'utf8');
    fs.writeFileSync(OUT_SHAREGPT_V3, JSON.stringify(shareGpt, null, 2), 'utf8');
    fs.writeFileSync(OUT_DPO_V3, JSON.stringify(dpo, null, 2), 'utf8');

    // Backwards-compatible V2 Mirrors
    fs.writeFileSync(OUT_ALPACA_V2, JSON.stringify(alpaca, null, 2), 'utf8');
    fs.writeFileSync(OUT_SHAREGPT_V2, JSON.stringify(shareGpt, null, 2), 'utf8');
    fs.writeFileSync(OUT_DPO_V2, JSON.stringify(dpo, null, 2), 'utf8');

    const qualityReport = qualityGate.getReport();
    console.log("\n🛡️  DATASET QUALITY GATE AUDIT REPORT:");
    console.log(` ➔ Total Evaluated:   ${qualityReport.totalEvaluated}`);
    console.log(` ➔ Pristine Passed:   ${qualityReport.passed} (${qualityReport.passRate})`);
    console.log(` ➔ Filtered/Rejected: ${qualityReport.rejected}`);
    console.log(" ➔ Rejections by Invariant:", JSON.stringify(qualityReport.rejectionsByReason, null, 2));

    console.log("\n🎉 PRISTINE SOVEREIGN V3.1 DATASET COMPILATION COMPLETE!");
    console.log(` ➔ Alpaca Format:   ${OUT_ALPACA_V3} (${alpaca.length} records)`);
    console.log(` ➔ ShareGPT Format: ${OUT_SHAREGPT_V3} (${shareGpt.length} records)`);
    console.log(` ➔ DPO Format:      ${OUT_DPO_V3} (${dpo.length} preference pairs)`);

    return {
        alpacaCount: alpaca.length,
        shareGptCount: shareGpt.length,
        dpoCount: dpo.length,
        qualityReport,
        paths: {
            alpacaV3: OUT_ALPACA_V3,
            shareGptV3: OUT_SHAREGPT_V3,
            dpoV3: OUT_DPO_V3,
            alpacaV2: OUT_ALPACA_V2,
            shareGptV2: OUT_SHAREGPT_V2,
            dpoV2: OUT_DPO_V2
        }
    };
}

/**
 * Clean v4 coding-focused compiler: excludes noisy Discord reaction logs,
 * truncated curiosity chains, and SQLite memory dumps, and never injects
 * synthetic DPO negatives for SFT-only trajectories.
 */
export async function compileV4CodingDataset({
    datasetDir = DATASET_DIR,
    includeCodebase = true,
    codeDirs = null
} = {}) {
    const qualityGate = new DatasetQualityGate();
    const alpaca = [];
    const shareGpt = [];
    const dpo = [];
    const seenSft = new Set();
    const seenDpo = new Set();
    const sources = { sft: {}, dpo: {} };
    const POISONED_REJECTED = 'I need to inspect the physical code tools';

    function pushSft(prompt, chosen, source) {
        const evalResult = qualityGate.evaluateRecord({
            prompt,
            chosen,
            rejected: null,
            metadata: { source }
        });
        if (!evalResult.valid) return null;

        const key = `${evalResult.prompt.slice(0, 120)}|||${evalResult.chosen.slice(0, 120)}`;
        if (seenSft.has(key)) return null;
        seenSft.add(key);

        alpaca.push({
            instruction: evalResult.prompt,
            input: '',
            output: evalResult.chosen,
            metadata: { source }
        });
        shareGpt.push({
            conversations: [
                { from: 'system', value: 'You are MAX, an autonomous sovereign AI engineering intelligence.' },
                { from: 'human', value: evalResult.prompt },
                { from: 'gpt', value: evalResult.chosen }
            ]
        });
        sources.sft[source] = (sources.sft[source] || 0) + 1;
        return evalResult;
    }

    function pushPair(prompt, chosen, rejected, source, { sft = true, requireRealRejected = false } = {}) {
        const rawRej = rejected ? String(rejected).trim() : '';
        if (rawRej.includes(POISONED_REJECTED)) {
            if (requireRealRejected) {
                return sft ? Boolean(pushSft(prompt, chosen, source)) : false;
            }
            return false;
        }

        const evalResult = qualityGate.evaluateRecord({
            prompt,
            chosen,
            rejected: rawRej || null,
            metadata: { source }
        });
        if (!evalResult.valid) return false;

        if (sft) {
            const sftKey = `${evalResult.prompt.slice(0, 120)}|||${evalResult.chosen.slice(0, 120)}`;
            if (!seenSft.has(sftKey)) {
                seenSft.add(sftKey);
                alpaca.push({
                    instruction: evalResult.prompt,
                    input: '',
                    output: evalResult.chosen,
                    metadata: { source }
                });
                shareGpt.push({
                    conversations: [
                        { from: 'system', value: 'You are MAX, an autonomous sovereign AI engineering intelligence.' },
                        { from: 'human', value: evalResult.prompt },
                        { from: 'gpt', value: evalResult.chosen }
                    ]
                });
                sources.sft[source] = (sources.sft[source] || 0) + 1;
            }
        }

        const cleanRej = evalResult.rejected ? evalResult.rejected.trim() : '';
        if (cleanRej.length >= 20 && cleanRej !== evalResult.chosen.trim()) {
            const dpoKey = `${evalResult.prompt.slice(0, 120)}|||${evalResult.chosen.slice(0, 120)}|||${cleanRej.slice(0, 80)}`;
            if (!seenDpo.has(dpoKey)) {
                seenDpo.add(dpoKey);
                dpo.push({
                    prompt: evalResult.prompt,
                    chosen: evalResult.chosen,
                    rejected: cleanRej,
                    metadata: { source }
                });
                sources.dpo[source] = (sources.dpo[source] || 0) + 1;
            }
        }
        return true;
    }

    // 1. V4 Verified Surgical Coding, Static-Safety & Protocol Seeds
    for (const seed of V4_SURGICAL_CODING_SEEDS) {
        pushPair(seed.prompt, seed.chosen, seed.rejected, 'v4_surgical_coding_seed', { requireRealRejected: true });
    }

    // 2. High-IQ Architectural Seeds
    for (const item of HIGH_IQ_CONVERSATIONS) {
        pushPair(item.prompt, item.chosen, item.rejected, 'high_iq_seeds', { requireRealRejected: true });
    }

    // 3. Verified RSI Self-Improvement Patches (SFT always; DPO only with real non-empty negative)
    const rsiPairsPath = path.join(datasetDir, 'rsi_dpo_pairs.json');
    if (fs.existsSync(rsiPairsPath)) {
        try {
            const items = JSON.parse(fs.readFileSync(rsiPairsPath, 'utf8'));
            for (const item of Array.isArray(items) ? items : []) {
                const prompt = item.prompt || (item.file && item.instruction ? `Modify ${item.file}: ${item.instruction}` : item.instruction);
                const chosen = item.chosen || '';
                const rejected = item.rejected && String(item.rejected).trim().length >= 20 ? String(item.rejected) : null;
                pushPair(prompt, chosen, rejected, 'rsi_verified_patch', { requireRealRejected: true });
            }
        } catch (err) {
            console.warn('[v4] Notice reading rsi_dpo_pairs.json:', err.message);
        }
    }

    // 4. Verified Contrastive Execution DPO Pairs (real negatives only)
    const trajDpoPath = path.join(datasetDir, 'trajectories_dpo.json');
    if (fs.existsSync(trajDpoPath)) {
        try {
            const items = JSON.parse(fs.readFileSync(trajDpoPath, 'utf8'));
            for (const item of Array.isArray(items) ? items : []) {
                pushPair(item.prompt, item.chosen, item.rejected, 'verified_execution_dpo', { requireRealRejected: true });
            }
        } catch (err) {
            console.warn('[v4] Notice reading trajectories_dpo.json:', err.message);
        }
    }

    // 5. Verified Execution Trajectories (SFT Alpaca/ShareGPT only — never fabricate DPO negatives)
    const trajAlpacaPath = path.join(datasetDir, 'trajectories_alpaca.json');
    if (fs.existsSync(trajAlpacaPath)) {
        try {
            const items = JSON.parse(fs.readFileSync(trajAlpacaPath, 'utf8'));
            for (const item of Array.isArray(items) ? items : []) {
                const prompt = item.input ? `${item.instruction}\n\nContext / Tools: ${item.input}` : item.instruction;
                pushSft(prompt, item.output, 'verified_execution_trajectory');
            }
        } catch (err) {
            console.warn('[v4] Notice reading trajectories_alpaca.json:', err.message);
        }
    }

    // 6. Clean MAX Codebase Architecture & Poseidon Safety Modules
    if (includeCodebase) {
        const scanDirs = Array.isArray(codeDirs) && codeDirs.length > 0
            ? codeDirs
            : [
                path.join(process.cwd(), 'core'),
                path.join(process.cwd(), 'tools'),
                path.join(process.cwd(), 'server')
            ];
        for (const dir of scanDirs) {
            if (!fs.existsSync(dir)) continue;
            try {
                const files = fs.readdirSync(dir).filter(f => f.endsWith('.js') || f.endsWith('.mjs')).sort();
                for (const file of files) {
                    const fullPath = path.join(dir, file);
                    const content = fs.readFileSync(fullPath, 'utf8');
                    const cleanCode = DatasetQualityGate.extractCleanCodeSnippet(content, 3500);
                    const docMatch = content.match(/\/\*\*[\s\S]*?\*\//) || content.match(/\/\/ [^\n]+/g);
                    const summary = docMatch ? docMatch.slice(0, 4).join('\n') : `Implements ${file} for the MAX autonomous architecture.`;

                    pushPair(
                        `Explain the architecture and responsibilities of the ${file} component in MAX.`,
                        `${summary}\n\nKey Implementation:\n\`\`\`javascript\n${cleanCode}\n\`\`\``,
                        `I do not have access to ${file} and cannot describe its internal architecture.`,
                        'max_codebase_architecture',
                        { requireRealRejected: true }
                    );

                    pushPair(
                        `How do you safely modify ${file} in MAX?`,
                        `To modify ${file}:\n1. Use surgical AST replacement via SelfEditor or targeted line editing rather than full file replacement.\n2. Verify syntax immediately using node --check ${file}.\n3. Run relevant unit test suites in test/unit/.\n4. Ensure net line count does not drop > 5% without explicit deletion directive (Poseidon Safety).`,
                        `Just overwrite the whole file using fs.writeFileSync without checking syntax or tests.`,
                        'max_codebase_safety',
                        { requireRealRejected: true }
                    );
                }
            } catch (err) {
                console.warn(`[v4] Error mining ${dir}:`, err.message);
            }
        }
    }

    fs.mkdirSync(datasetDir, { recursive: true });
    const outAlpaca = path.join(datasetDir, 'sovereign_v4_coding_alpaca.json');
    const outShareGpt = path.join(datasetDir, 'sovereign_v4_coding_sharegpt.json');
    const outDpo = path.join(datasetDir, 'sovereign_v4_coding_dpo.json');

    fs.writeFileSync(outAlpaca, JSON.stringify(alpaca, null, 2), 'utf8');
    fs.writeFileSync(outShareGpt, JSON.stringify(shareGpt, null, 2), 'utf8');
    fs.writeFileSync(outDpo, JSON.stringify(dpo, null, 2), 'utf8');

    const qualityReport = qualityGate.getReport();
    console.log('\n🧪 --- SOVEREIGN V4 CLEAN CODING DATASET COMPILED ---');
    console.log(` ➔ Alpaca SFT:   ${outAlpaca} (${alpaca.length} records)`);
    console.log(` ➔ ShareGPT SFT: ${outShareGpt} (${shareGpt.length} records)`);
    console.log(` ➔ Clean DPO:    ${outDpo} (${dpo.length} preference pairs)`);
    console.log(` ➔ SFT Sources:  ${JSON.stringify(sources.sft)}`);
    console.log(` ➔ DPO Sources:  ${JSON.stringify(sources.dpo)}`);

    return {
        alpacaCount: alpaca.length,
        shareGptCount: shareGpt.length,
        dpoCount: dpo.length,
        sources,
        qualityReport,
        paths: {
            alpacaV4: outAlpaca,
            shareGptV4: outShareGpt,
            dpoV4: outDpo
        }
    };
}

const isDirectRun = process.argv[1] && (
    process.argv[1].endsWith('compile_sovereign_dataset.mjs') ||
    process.argv[1].includes('compile_sovereign_dataset')
);

if (isDirectRun) {
    if (process.argv.includes('--v4-coding')) {
        compileV4CodingDataset().catch(console.error);
    } else {
        compileSovereignDataset().catch(console.error);
    }
}

export default compileSovereignDataset;
