# 🚀 MAX 6-MONTH SOVEREIGN ROADMAP
## Target: Autonomous Senior Engineer & Full-Stack Parity (Oct 2026 – Apr 2027)

> **Mission**: Transform MAX from a local assistant into an autonomous, self-healing sovereign software engineer that matches commercial frontier agent suites (Devin, Manus, Claude Computer Use) running 24/7 on local dual-machine cluster hardware for $0.00 background spend.

---

## 🏛️ Strategic Architecture: The Sovereign Flywheel

```mermaid
flowchart TD
    subgraph MachineB ["Machine B (Worker Node — GTX 1650 Ti)"]
        MB_EXEC[Live Execution & Continuous Heartbeat]
        MB_SWARM[Lightweight Swarm Nodes & Tools]
        MB_CURATE[Trajectory & DPO Dataset Curation]
    end

    subgraph MachineA ["Machine A (Coordinator — RTX 5070 12GB)"]
        MA_TRAIN[Unsloth LoRA Fine-Tuning Pipeline]
        MA_EXPORT[GGUF Quantization: max-coder:vX]
        MA_SOMA[SOMA Queen Peer Review Gate]
    end

    MB_EXEC -->|Verified Success Trajectories| MB_CURATE
    MB_CURATE -->|Export JSONL Datasets| MA_TRAIN
    MA_TRAIN -->|Fine-Tune Weights| MA_EXPORT
    MA_EXPORT -->|Deploy Custom Model| MB_EXEC
    MB_EXEC <-->|LAN Signal & Task Bridge| MA_SOMA
```

---

## 📅 Roadmap Execution Phases

### Phase 1: Repo Mastery & Robust Multi-Agent Fallbacks
**Timeline: Months 1–2 (October 2026 – December 2026)**
*Focus: Bulletproof stability, zero-crash swarms, private operator control, and automated data collection.*

- [x] **Lightweight Swarm Nodes with Graceful Fallback**:
  - Refactored `SwarmNode.js` to run pure `Brain` inference without heavy vector or MCP duplication.
  - Implemented non-blocking graceful fallback to in-process execution upon worker thread exhaustion.
- [x] **Private Operator Command & Review Channel**:
  - Routed all self-improvement proposal action cards (`/approve`, `/deny`) and receipts to Barry's private Discord DM (`274247282096865282`) to eliminate public chat flooding.
- [x] **Resilient Tool Protocol & Provider Routing**:
  - Unified tool parsing (`TOOL:name{...}`) and intelligent interactive provider routing (DeepSeek Cloud for interactive, Local Ollama for background).
- [x] **Curated Ground Truth Ingestion**:
  - Automated continuous export of all passing test runs, terminal diagnostics, and verified code edits from `.max/execution-jobs.db` into `.max/dataset/trajectories_alpaca.json`, `trajectories_sharegpt.json`, and `trajectories_dpo.json` via `core/DatasetCurator.js` and `core/ExecutionReporter.js`.
- [x] **Autonomous Candidate Sandboxing (`core/CandidateSandbox.js`)**:
  - Enforced isolated Git worktree checkouts with Windows `node_modules` junction safety, uncommitted change mirroring, path containment assertion, and automated stale sandbox pruning in `%LOCALAPPDATA%/max-candidate-sandboxes`.


---

### Phase 2: The Closed-Loop Self-Distillation Flywheel
**Timeline: Months 3–4 (January 2027 – February 2027)**
*Focus: Transitioning core intelligence from cloud models to custom self-trained local weights.*

- [x] **Machine A Training Pipeline Active**:
  - Finalized `scripts/finetune_unsloth.py` with multi-tier hardware profiles (`--profile machine_a` for RTX 5070 12GB VRAM and `--profile machine_b` for GTX 1650 Ti 4GB), pre-flight token inspection (`--inspect`), and automated Modelfile generation for `max-coder:v3`.
  - Upgraded `tools/compile_sovereign_dataset.mjs` to v3.0, compiling 8,494 verified records across Alpaca, ShareGPT, and DPO directly incorporating verified execution trajectories and curated curiosity reasoning chains.
- [x] **Model Versioning & Seamless Deployment Gate (`core/ModelDistillationBridge.js`)**:
  - Automated candidate discovery for Q4_K_M GGUF checkpoints in `dist/max_model_gguf/`.
  - Rigorous 5-task pass@1 benchmark battery (syntax AST diagnostics, single-line tool protocol compliance, complete class non-truncation, sovereign anti-slop identity, and surgical block diffs).
  - Automated promotion to Ollama `max-coder:v3` with operator DM notifications upon achieving $\ge 80\%$ pass score.
- [x] **[OPTION 2 COMPLETE] Machine A QLoRA Training Run (`max-coder:v3`)**:
  - Executed Unsloth fine-tuning run on Machine A RTX 5070 (12GB VRAM) against the 6,574-sample sovereign dataset.
  - Successfully merged and quantized Q4_K_M GGUF (4.68 GB, 7.6B parameters, 32k context).
  - Promoted directly into Ollama as `max-coder:v3` on Machine B (`modified_at: 2026-11-01`), verified with sovereign system identity.
- [x] **Autonomous Market Sentinel Streaming (`core/quant/ClusterTradingSentinel.js`)**:
  - Multi-Peak Divergence confluence scoring combining RSI conviction (40%), Bollinger %B piercing (25%), ATR expansion (15%), and volume exhaustion (20%) with strict minimum confidence gating ($\ge 0.70$).
  - Streaming live high-conviction paper signals across WebSocket bridge to SOMA (`ws://192.168.1.254:3001/ws`) with auto-reconnect backoff, secondary HTTP fallback, and local JSON ledger persistence.
  - SOMA `MachineBSignalBridge.js` live auto-executing paper fills, $250 risk clamping, and `PositionGuardian` SL/TP tracking.
- [x] **[OPTION 4 COMPLETE] SOMA Sovereign Cross-Machine Upgrades & Manus Squad Deployment**:
  - Leveraged bidirectional WebSocket bridge and Manus child agent squad (`Scout_Soma`, `Coder_Soma`, `Auditor_Soma`) to deploy and verify SOMA self-modifications: `ResearchSourcePolicy` adaptive multi-tier sampling cache and TradingView vision telemetry for `FinanceAgentArbiter`. Fully verified with 9/9 green unit tests and Discord showcase dispatch.

---

### Phase 3: Autonomous Full-Stack Devin/Manus Parity
**Timeline: Months 5–6 (March 2027 – April 2027)**
*Focus: End-to-end task execution without human babysitting.*

- [x] **OdysseyDAG Multi-Stage Autonomous Execution (`core/OdysseyDAG.js`)**:
  - High-level user prompt decomposition (`OdysseyDAG.fromPrompt`) into topological dependency graphs (Inspect $\to$ Modify $\to$ Verify AST $\to$ Unit Tests).
  - Parallel execution levels, parameter interpolation (`{{nodeId.output.prop}}`), tool registry execution with configurable retries.
  - Candidate worktree sandboxing (`executeInSandbox`) with reverse-topological rollbacks and zero workspace pollution on failure.
- [x] **[OPTION 1 COMPLETE] Manus Dynamic Child Agent Forge (`core/AgentFactory.js` & `core/AgentManager.js`)**:
  - Spawning specialized child micro-agents in `.max/agents/<name>` with scoped least-privilege toolsets and dedicated SQLite vector memories.
  - Worktree sandbox isolation (`CandidateSandbox`) for mutating child tasks with zero production disk pollution.
  - Automatic task-to-team decomposition (`decomposeTaskToTeam`) and structured execution return lifecycle (`executeTask`).
  - Integration with `OdysseyDAG` for agent-specialized multi-stage planning.
- [x] **[OPTION 3 COMPLETE] Stateful Warp Terminal Copilot & Proactive Auto-Repair (`core/WarpTerminal.js` & `tools/WarpWorkflowTool.js`)**:
  - AI-native execution block tracking, rolling history, and real-time healing statistics (`getStats`, `getHistory`).
  - Expanded 10-pattern diagnostic matrix: missing npm packages (`npm install`), Python packages (`pip install`), JavaScript syntax errors (`node --check`), port conflicts (`EADDRINUSE`), git conflicts, test regressions, missing paths/directories (`ENOENT` $\to$ `mkdir -p`), heap memory exhaustion (`--max-old-space-size=8192`), missing binaries, and permission boundaries.
  - Autonomous self-healing execution loop (`executeWithAutoRepair`) dynamically synthesizing and applying fixes and re-running failed commands.
  - WarpWorkflowTool actions (`repair`, `history`, `stats`, `run`, `save`, `list`, `diagnose`).
- [x] **Deep Headless Web Browsing & Documentation Ingestion (`tools/BrowserTool.js`)**:
  - Real Chromium automation via Playwright with mockable driver injection for zero-flakiness testing.
  - Financial vision telemetry: `chartScreenshot` for automated TradingView multi-interval candlestick captures.
  - High-fidelity clean documentation scraping (`scrapeDocs`) stripping ads, navbars, and cookie banners.
  - Verified with 7/7 passing unit tests in `test/unit/tools/BrowserTool.test.js`.
- [x] **Continuous Recursive Self-Improvement (RSI Level 80+) (`core/SelfImprovementEngine.js`)**:
  - Upgraded `SelfImprovementEngine` with Manus child agent squad orchestration (`Scout_RSI`, `Coder_RSI`, `Auditor_RSI`).
  - Isolated Git worktree candidate execution via `CandidateSandbox` with AST lobotomy guards, syntax AST verification, unit test gates, and zero live repository contamination. Verified with 5/5 passing unit tests.
- [x] **Autonomous SWE-Bench Battery & Devin Bug Hunter (`core/SweBenchRunner.js`)**:
  - Full 5-stage sovereign engineering loop: Worktree allocation, reproduction pre-fix failure verification (catches false positives), surgical patch synthesis, post-fix TDD pass verification, zero regressions gate, unified Git diff generation, and persistent receipts in `.max/swe-bench/`. Verified with 4/4 passing unit tests.
- [x] **SOMA Command Bridge & Marionette Browser Copilot (`tools/BrowserTool.js` & SOMA `portalRoutes.js`)**:
  - Event streaming hooks (`onAction`, `emitAction`, `streamToSoma`) pushing real-time cursor coordinates and action orbs (`navigate`, `click`, `type`, `screenshot`, `chartScreenshot`) into SOMA's Aperture OS `/api/aperture/portal/session/stream` and telemetry route. Verified with 4/4 passing unit tests.
- [x] **Unattended Distillation Trigger & max-coder:v4 Flywheel (`core/ModelTrainer.js` & `core/DatasetCurator.js`)**:
  - Continuous trajectory event emitter (`sample_saved`, `threshold_reached`) in `DatasetCurator`.
  - Background distillation watcher (`startDistillationWatcher`, `stopDistillationWatcher`) in `ModelTrainer` passing hardware profiles (`--profile machine_a`) to `scripts/finetune_unsloth.py` and auto-invoking `ModelDistillationBridge` upon completion. Verified with 5/5 passing unit tests.

---

## 🎯 Target Milestones & Success Metrics

1. **Self-Healing Index**: 95%+ of internal syntax, lint, and dependency errors resolved autonomously without operator intervention.
2. **Local Cost Efficiency**: 100% of background tasks (RSI, curiosity, indexing, sentinels) operating at **$0.00 API spend**.
3. **Task Completion Rate**: Autonomous completion of multi-file software engineering tasks (spec $\to$ plan $\to$ code $\to$ test $\to$ commit) matching SWE-bench benchmark standards.
4. **Memory Longevity**: 200,000+ persistent vectorized memories with zero context drift or identity corruption.
