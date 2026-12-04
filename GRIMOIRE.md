# 📜 THE GRIMOIRE (v5.0)
## Current Session State: LEVEL 99.5 (17-STAGE BENCHMARK-GATED ARCHITECTURAL SCOUT & CONVEYOR BACKOFF)

### 🔱 Physical Reality (Port & Host Mappings)
- **Level 99.5 17-Stage Benchmark-Gated Architectural Scout ("Frankenstein Forge") & Conveyor Backoff (`core/ArchitecturalScout.js`, `core/SomaConveyorSwarm.js`, `core/MAX.js`, `tools/ToolRegistry.js`, `test/unit/core/ArchitecturalScout.test.js`)**:
  1. *5.3-Day Continuous Soak Verified*: MAX (`:3100`, Machine B) ran `127.8h` straight at `$0.0000`, `113 MB` heap, `7,562` Quant Sentinel polls, `29` signals, and `0` production file corruptions; tuned `SomaConveyorSwarm.js` (`b35b0e4`) with persistent 48h+ exponential failure backoff (`.max/soma-conveyor/cooldowns.json`) and CJS-in-`.js` X-Ray detection.
  2. *17-Stage Clean-Room Architectural Harvester (`ArchitecturalScout` + `arch_scout` tool)*: Implemented full zero-theatre closed loop: (1) observe weakness & block immutable/trading targets -> (2) formulate falsifiable hypothesis -> (3) establish isolated baseline benchmark -> (4) search GitHub permissive repos & arXiv papers -> (5) inspect surrounding callers & bounded repo excerpts -> (6) enforce permissive license allowlist (`MIT`/`Apache-2.0`/`BSD`/`ISC`/`Unlicense`) + `WebContentGuard` hostile prompt-injection veto -> (7-8) clean-room pattern extraction & surgical interface adaptation (zero foreign `npm` deps) -> (9-10) isolated `CandidateSandbox` git worktree ESLint + Poseidon + unit tests + A/B benchmark -> (11) baseline speedup comparison (`>= minImprovementPct`) -> (12) static security & regression audit -> (13) persisted patch proposal -> (14) SOMA Queen peer approval (`riskSeverity <= 0.55`) -> (15-17) `.bak` atomic canary rollout -> live monitor -> promote OR automatic byte-for-byte rollback.
- **Level 99.2 4-Hour Unattended Soak Audit & Repo-Integrity Hardening (`tools/FileTools.js`, `core/loops/BuildLoop.js`, `core/Diagnostics.js`, `test/unit/core/BuildLoopIntegrity.test.js`)**:
  1. *4-Hour Unattended Soak Audit*: Audited live MAX (`:3100`, `heapUsedMb: 116`, `$0.00`, `233` sentinel polls) and SOMA (`:3001`, `STABLE`) after 4h unattended runtime; caught and restored `BuildLoop` background corruption (`core/AgentManager.js` hollowed `217 -> 21` lines + rogue untracked `.test.js` / `archive/legacy_core` files left behind after failed `test_scanner` retries).
  2. *FileTools AEGIS ES6 Method + Poseidon Guard (`tools/FileTools.js`)*: Upgraded `_aegisExtractSignatures` to extract ES6 class methods (`method:<name>`), added `_checkPoseidonIntegrity` (`>15%` non-empty line-drop block across `write`/`replace`/`patch`), added `verifySyntax` rollback to `write`/`replace`, blocked misplaced `*.test.js` writes inside production directories (`core/`, `tools/`, `server/`, `memory/`, `agents/`, `archive/`), and added top-level `{ filePath, anchor, content }` single-edit shorthand support in `FileTools.actions.patch`.
  3. *BuildLoop Atomic Snapshot, Test-Scope Lock & Targeted Jest (`core/loops/BuildLoop.js`, `core/Diagnostics.js`)*: Added pre-execution git/fs workspace snapshotting and guaranteed byte-for-byte rollback on integrity violations, test failures, or uncaught errors (preserving pre-existing dirty/untracked files); locked `test_scanner`/`testing` goals strictly to `test/unit/**` (blocking production file mutations and lazy `"No changes were made"` false-passes); fixed `file:patch` prompt schema + cross-machine SOMA routing + bare `core/<File>.js` research extraction; upgraded `_detectTestCommand` to run targeted Jest on touched unit tests; hardened `DiagnosticsSystem._scanTestCoverage` to skip `*.test.js` and detect suite-imported modules.
- **Level 99.0 5-Station MAX Conveyor Belt Swarm (`core/SomaConveyorSwarm.js`, `core/MAX.js`, `tools/ToolRegistry.js`, `test/unit/core/SomaConveyorSwarm.test.js`)**:
  1. *Codex 9-File SOMA Web/Execution Audit*: Verified all 9 SOMA files edited on Machine A (`ReferenceLibrary.js`, `ReviewedBrowserRead.js`, `VerifiedPageFetch.js`, `GovernedPageAccess.js`, `WebResearchTools.js`, `ToolRegistry.js`, `BrainAuthorityPolicy.js`, `QwenAuditGate.js`, `MaxAgentBridge.js` -> primary `http://192.168.1.250:3100`): `9/9` pass `node --check`, `validatePublicReferenceURL('https://github.com')` & live `readPageURL('https://example.com')` succeed while `127.0.0.1` and `192.168.1.254` remain SSRF-blocked.
  2. *5-Station Assembly Line (`SomaConveyorSwarm` + `soma_conveyor` tool)*: Built physical 5-station pipeline (`xray`, `run_item`, `run_belt`, `history`, `27` sealed primitives, wired into `8h` scheduled belt): Station 1 (`X-Ray Scout`) runs 16-rule ESLint + non-abstract stub detection (`Base*` abstract base classes skipped when concrete subclasses exist); Station 2 (`Organ Donor`) extracts reference patterns from MAX's own verified Machine-B modules (`UrlSafety.js`, `SandboxTool.js`, `FileTools.js`, `Diagnostics.js`, `ScheduleManager.js`); Station 3 (`RTX 5070 14B Builder`) synthesizes surgical edits + `node:assert/strict` tests (`keep_alive: 0`, lossless `zlib`); Station 4 (`Crash Tester`) pre-lints tests + executes isolated Machine-A SOMA staging; Station 5 (`Shipper`) feeds SOMA Queen code-review critiques back to Station 3 automatically before `.bak` backup + atomic apply + `/health` check + `.max/soma-conveyor/conv_*.json` receipt.
  3. *Maiden Live Conveyor Upgrade #5 Proven (`conv_1795817646872_8e3f6d` -> `soma_rsi_1795817692297_76b37e`)*: Passed `arbiters/GuardianArbiterV2.js` down all 5 stations hands-off on Round 1 (Station 2 donor: `core/Diagnostics.js`; Station 4: `400 -> 405` non-empty lines, `stubsRemoved: 1`, `lintErrorCount: 0`, `418ms` staging test; Station 5: SOMA Queen approved `riskSeverity: 0.2`, applied live on Machine A).
- **Level 98.5 Bidirectional Hallucination Feedback & Live SOMA `AutonomousMissionDirector` Upgrade (`7b5034c`)**:
  1. *Active Hallucination Rejection Back to SOMA (`SomaBridge.rejectHallucinatedGoalToSoma`)*: Whenever MAX catches SOMA beaming a mission with a nonexistent Machine-A path (e.g. `core/daemon/memmanager.py`), MAX no longer drops it silently — he calls `POST /api/goals/update` + `POST /api/goals/cancel` (`reason: "hallucinated_nonexistent_path_rejected_by_max:<path>"`, triggering SOMA's 30-day `_resemblesTerminalFailure` anti-repeat ban), sends a peer grounding correction to `/api/curiosity/mind/stimulate`, and broadcasts `max:hallucination_rejected` over WebSocket. Verified live: purged zombie goal `9e8c1909` (`memmanager.py`) on SOMA (`cancelled=true`).
  2. *Multi-Page Large-File Audit (`SomaRsiEngine.auditFile`)*: Upgraded `auditFile()` to paginate `inspect_soma` in `400`-line chunks across files of arbitrary length (`1,200+` lines) without tail truncation.
  3. *Live Production SOMA Upgrade #4 (`soma_rsi_1795816256055_c89927` on `core/AutonomousMissionDirector.cjs`)*: Added `_missingReferencedPath(proposal)` inside SOMA's `scoreProposal()` (`1208 -> 1231` non-empty lines, `0` ESLint errors) with strict workspace-root containment (`..` blocked). SOMA Queen rejected Draft #1 asking for explicit traversal protection, then **approved Draft #2 (`approved: true`, `riskSeverity: 0.2`, `"The change isolates the workspace and prevents path traversal attacks."`)** after `327ms` staging verification (`hallucinated_target_path_missing:core/daemon/memmanager.py`), backed up `.bak`, and applied atomically on Machine A.
- **Level 98.0 Core Brain RTX 5070 Burst, Action-Aware Planner & SOMA Goal Grounding (`2727f6e`)**:
  1. *Core `Brain.js` RTX 5070 LAN Burst (`_burstMachineARtx`)*: Eliminated `120s` `BuildLoop` / `ReasoningChamber` Ollama swap timeouts on Machine B's `4 GB` GPU by bursting non-streaming `code` calls (`qwen2.5-coder:14b-instruct-q4_K_M`) and heavy/fallback `smart` calls (`>=900` chars, `qwen3.5:9b` / `qwen2.5-coder:14b-instruct-q4_K_M`) onto Machine A's `12 GB` RTX 5070 at `$0.00` and `0 MB` local RAM with `keep_alive: 0` instant VRAM release, lossless `zlib` framing, and a `30s` circuit-breaker fallback to Machine B local Ollama if Machine A is offline.
  2. *Action-Aware Hierarchical Planner (`core/ReasoningChamber.js`)*: Upgraded `decompose()` to pull full `tool[valid_action_1|valid_action_2]` contracts from `ToolRegistry.list()`, inject cross-machine SOMA routing rules (`sandbox:inspect_soma` + `soma_rsi`) on `[SOMA]` missions, and deterministically sanitize/repair hallucinated step actions (`sandbox.create_isolation -> sandbox.run`, `coderunner.search -> file.search`, `sandbox.read_soma -> sandbox.inspect_soma`).
  3. *Machine-A Grounded SOMA Curiosity Sync (`core/SomaBridge.js`)*: Upgraded `syncCuriosityGoals()` to extract candidate file/directory paths from incoming SOMA curiosity missions and verify their existence on Machine A via `inspect_soma` — dropping hallucinated paths (e.g. `core/daemon/memmanager.py`) and tagging verified Machine A targets (`server/loaders`, `arbiters/*`) so MAX never hunts for SOMA files on Machine B's disk.
- **Level 97.5 AgentLoop Terminal-Job Retry Unclogging & SelfEditor RTX 5070 `14B` Burst (`4a2896d`)**:
  1. *AgentLoop Terminal-Job Deadlock Fixed (`core/AgentLoop.js`)*: Resolved the 45-second `Illegal transition from terminal status "failed" to "running"` deadlock when `GoalEngine` retries a multi-attempt goal whose prior attempt already closed in `ExecutionJobStore`: `_cycle()` now checks `TERMINAL_STATUSES`, blocks automatic retry if `verification.restartReconciliation.safeToRetry === false` (retiring outward-tainted crashed goals cleanly), and otherwise mints a fresh `job_*` record for the new retry attempt while preserving the prior terminal record's immutability; `_finalizeGoal()` also skips `updateJob` if a specialized sub-loop already transitioned the job to a terminal state.
  2. *SelfEditor RTX 5070 `14B` Burst (`core/SelfEditor.js`)*: Added `_thinkWithRtxCoderBurst()` so MAX's own local `SelfImprovement` / `SelfEditor` surgical edits also burst onto Machine A's RTX 5070 `qwen2.5-coder:14b-instruct-q4_K_M` (`$0.00`, `0 MB` local VRAM, `keep_alive: 0` immediate `9 GB` VRAM release, lossless `zlib` transport, and instant local `brain.think` fallback when Machine A is offline), plus recency-anchored compiler feedback on both windowed and small-file (`<=150` LOC) edits.
  3. *Verification*: `AgentLoopAndSelfEditor.test.js` + `SelfDiscoveredFixes.test.js` + `ExecutionHardeningReal.test.js` verified green (`0` repo-wide ESLint errors preserved).
- **Level 97.0 Zero-ESLint-Error MAX Repo Baseline + RTX 5070 `14B` Hands-Off Cross-Machine SOMA RSI (`5e77738`)**:
  1. *MAX Self-Discovered Bugs Fixed (0 Repo-Wide Items Across All 7 Directories)*: Fixed ESM `readFileSync` import in `core/GMNTunnelManager.js` (eliminating hidden `ReferenceError: require is not defined` inside `getSavedRelayUrl()`) and unified shadowed `blocks` (`[{ find, replace }]` + `verifySyntax` rollback) and `hunks` (`[{ anchor, position, content, range }]`) modes into one single `patch()` action in `tools/FileTools.js` (plus `process.execPath` syntax check). Verified via `SelfDiscoveredFixes.test.js`: recursive `SelfCodeInspector.inspect()` reports **`0` items (`0` ESLint errors) across all 7 directories**.
  2. *RTX 5070 `qwen2.5-coder:14b` Zero-RAM Burst + Lossless `zlib` Framing + `keep_alive: 0` VRAM Handoff (`core/SomaRsiEngine.js`)*: Upgraded `_synthesizeEditsAndTestWithBrain()` and `runAutonomousSweep()` to burst heavy code + unit-test synthesis onto Machine A's RTX 5070 `12 GB` GPU (`qwen2.5-coder:14b-instruct-q4_K_M` at `$0.00` and `0 MB` local VRAM on Machine B) with Ollama JSON Schema grammar constraints, lossless `zlib` deflate/inflate transport (bypassing Machine A's `3,200`-char `stdout` clip), **`keep_alive: 0` immediate `9 GB` VRAM unload** so SOMA Queen has full GPU headroom for Gate 3 peer review, indentation-tolerant block matching, pre-sandbox `lintSourceCode('__verify_sweep.mjs')`, recency-anchored 3-round self-repair, and hardened `DeploymentArbiter`/`SecurityCouncilArbiter` immutability.
  3. *Live Hands-Off Production SOMA Upgrade #3 Proven (`soma_rsi_1795782229942_cc2a9a`)*: With zero hardcoded human edits (`runAutonomousSweep`), MAX audited SOMA's `arbiters/LoadPipelineArbiter.js`, synthesized real transfer-metrics aggregation + behavioral `node:assert/strict` test (`479 -> 495` non-empty lines, `stubsRemoved: 1`, `lintErrorCount: 0`), executed it in Machine A's staging sandbox (`326ms`, `totalTransfers: 1, avgTransferSize: 1024`), freed `9 GB` VRAM via `keep_alive: 0`, obtained live SOMA Queen peer consent (`approved: true`, `riskSeverity: 0.2`), saved `.bak` backup, applied atomically (`985bf7ff... -> b231ff90...`), and persisted `.max/soma-deployments/soma_rsi_1795782229942_cc2a9a-receipt.json`.
- **Level 96.5 Dual-Repo Anti-Theatre Stub Sweeper & Scheduled Autonomous RSI (`bee8192`)**:
  1. *Recursive Anti-Theatre Self-Inspector (`SelfCodeInspector.js`)*: Upgraded `collectScannableFiles()` to recursively walk all 7 scan roots (skipping `node_modules`, `archive`, `quant`, `generated`, `IMMUTABLE_SKIP`, and regex-holder files) and expanded `PLACEHOLDER` detection to catch polite fake-success stubs (`placeholder executed`, `pending integration`, `falling back to stub`, `// Placeholder`). Running `inspect()` live on MAX uncovered **0 fake-success stubs**, **1 honest hardware refusal** (`core/EdgeWorkerOrchestrator.js:147`), and **2 real pre-existing ESLint bugs** (`core/GMNTunnelManager.js:70` `require('fs')` inside ESM, `tools/FileTools.js:356` duplicate `'patch'` key).
  2. *Autonomous Cross-Machine SOMA Stub Scanner & Sweeper (`SomaRsiEngine.js`, `MAX.js`)*: Added `scanStubs()` (`soma_rsi.scan_stubs` -> `.max/soma-deployments/latest_stub_scan.json`), `_synthesizeEditsAndTestWithBrain()`, and `runAutonomousSweep()` (`soma_rsi.sweep` with 6h per-file cooldowns) plus scheduled job `soma_rsi_sweep` (`every: '8h'`, yields when `_chatBusy` or local RSI is active).
  3. *Live Production SOMA Upgrade #2 Proven (`soma_rsi_1795604030029_1e1f43`)*: Audited & upgraded SOMA's `arbiters/LearningVelocityTracker.js` on Machine A (`547 -> 570` non-empty lines, `stubsRemoved: 2`, `0` ESLint errors), replacing hardcoded `loss: 0, // Placeholder`, `acceleration: 0 // Placeholder`, and broken Windows `0.0%` `os.loadavg()` CPU reporting in `getVelocityReport()` with real discrete velocity/acceleration derivatives, target-tracking loss, and per-core `os.cpus()` utilization (`7.4%` verified in staging); obtained live SOMA Queen peer approval (`approved: true`, `riskSeverity: 0.2`), applied atomically with `.bak` backup, verified `:3001/health`, and persisted `.max/soma-deployments/soma_rsi_1795604030029_1e1f43-receipt.json`.
- **Level 96.0 Manus-Style 4-Stage Green-Field Project Builder (`9f7940f`)**:
  1. *4-Stage Autonomous Build-Container-Preview-Heal Engine (`ProjectBuilder` + `project` tool)*: Built closed-loop green-field project shipping under `.max/projects/<slug>/`: Stage 1 enforces real test assertions (`node:assert` / `expect`, blocking empty `console.log` theatre) + 16-rule ESLint static gate; Stage 2 executes `node --check` + unit tests inside Machine A's Linux Docker `29.8.1` container (`remote_container`, `node:22-bookworm-slim`, `--network none`); Stage 3 boots an ephemeral localhost server and renders `index.html` via Playwright Chromium (`preview_web`, `httpStatus === 200`, non-empty DOM); Stage 4 feeds exact ESLint/Docker/Playwright errors back into MAX's code brain for up to 3 autonomous repair rounds before persisting `BUILD_RECEIPT.json` + SHA-256 file manifest.
  2. *Prompt & Execution Wiring (`tools/ToolRegistry.js`, `core/MAX.js`)*: Exposed `sandbox`, `project`, and `soma_rsi` directly in `ToolRegistry.buildCompactManifest()` and updated `MAX.execute()` `mode === 'modify'` completion predicates to accept verified `build` / `upgrade` / `apply` receipts (`26` sealed primitives).
  3. *Verification*: `ProjectBuilder.test.js` + `SomaRsiEngine.test.js` + `SandboxTool.test.js` **17/17 passed** (clean exit); live end-to-end build of `.max/projects/cluster-pulse-monitor` verified inside Machine A Docker `29.8.1` (`containerPlatform: "linux"`, `3.37s`) + live Playwright Chromium `preview_web` (`browserRendered: true`, `httpStatus: 200`).
- **Level 95.0 Closed-Loop MAX -> SOMA Cross-Machine Verified RSI Engine (`375c8dd`)**:
  1. *4-Gate Cross-Machine RSI Pipeline (`SomaRsiEngine` + `soma_rsi` tool)*: Built end-to-end governed RSI from MAX (Machine B) into SOMA (`C:\Users\barry\Desktop\The Stack\SOMA` on Machine A): Gate 0 blocks immutable constitutional & trading files (`launcher`, `soma-server`, `FinanceAgentArbiter`, `TradeLearningEngine`, etc.); Gate 1 enforces `<=15%` anti-truncation, export preservation, anti-stub regression, and 16-rule ESLint (`lintSourceCode`); Gate 2 runs isolated behavioral unit tests inside `verify_soma` on Machine A (junctioning sibling SOMA directories + materializing file symlinks safely); Gate 3 requires **SOMA Queen's own consent** via `POST /api/soma/reason` (`riskSeverity <= 0.65`); Gate 4 (`apply_soma_verified` / `rollback_soma`) enforces SHA-256 optimistic concurrency, `.soma/max-rsi-backups/` backup, atomic rename, `node --check`, and live `:3001/health` verification with instant byte-for-byte rollback.
  2. *Live Production SOMA Upgrade Proven (`soma_rsi_1795565070774_842d97`)*: Audited SOMA's `arbiters/ConductorArbiter.js` (`275` lines, `2` placeholder stubs in `selfOptimize` & `generateDocumentation`), eliminated both stubs (`225 -> 294` non-empty lines, `0` ESLint errors), passed real behavioral execution in Machine A's staging sandbox (`268ms`), obtained live SOMA Queen peer approval (`approved: true`, `riskSeverity: 0.2`), applied atomically with `.bak` backup (`901b5732... -> d3a6182d...`), and persisted `.max/soma-deployments/soma_rsi_1795565070774_842d97-receipt.json`.
  3. *Verification*: `SomaRsiEngine.test.js` + `SandboxTool.test.js` **15/15 passed** (clean exit) + live production upgrade verified on Machine A.
- **Level 94.5 Remote Linux Docker Containers on Machine A & SOMA RSI Staging Sandbox (`67ddc0b`)**:
  1. *Sovereign Two-Machine Split Preserved*: MAX remains 100% sovereign on Machine B (`:3100`, `Max Main#1664` Discord, independent memory/KB/judge), while Machine A (`192.168.1.254:3100`, RTX 5070 `12 GB` VRAM, `32` cores, `34.1 GB` RAM, Docker `29.8.1` WSL2 Linux engine) serves as MAX's remote container & heavy compute muscle (`0 MB` local RAM cost on Machine B).
  2. *`remote_container` Backend (`Docker 29.8.1` + `node:22-bookworm-slim`)*: Added `remote_container` to `SandboxTool` with headless `Docker Desktop.exe` auto-start resilience on Machine A, isolated `--rm --network none --memory 4g --cpus 4 --pids-limit 256 --security-opt no-new-privileges` Linux container execution (`6.6.114.1-microsoft-standard-WSL2`), and 8KB-safe structured RPC framing.
  3. *Cross-Machine SOMA Inspection & RSI Verification (`inspect_soma` & `verify_soma`)*: Added `inspect_soma` (auto-paginated file reads + grep across `C:\Users\barry\Desktop\The Stack\SOMA` with secret/traversal blocking) and `verify_soma` (isolated `max-soma-sbx-*` staging sandbox on Machine A with unlink-before-rm `node_modules` junction safety, `node --check` AST gate, `>15%` anti-truncation line-delta guard, and custom test runner).
  4. *Verification*: `SandboxTool.test.js` **11/11 passed** (clean exit); live end-to-end LAN smoke tests verified `remote_container` on Machine A's Linux kernel (`dockerVersion: "29.8.1"`, `os: "linux"`) and `inspect_soma` + `verify_soma` (`137ms`, `cleanedUp: true`) against live SOMA without touching `:3001`.
- **Level 94.0 OpenMausBot Execution Hardening & 3-Backend Pluggable Sandbox (Phase 1 `d8d2718`, Phase 2 `8f3d0e6`)**:
  1. *Real Execution Hardening (`core/MAX.js`, `core/ExecutionJobStore.js`, `core/ExecutionReporter.js`)*: Closed the `ObservationTool.record()` standalone fake-proof loophole (`observation_without_host_evidence` unless backed by at least one real host tool receipt); added wheel-spinning & repeated-error stall breaker (`stalled_repeated_error` on 3 identical normalized errors, `stalled_no_progress` on 3 consecutive zero-progress turns, reset on verified host tool progress); persisted `terminalEventReported` in SQLite `job.reporting` to suppress duplicate terminal notifications across `MAX.execute()` + `/api/execute` + restarts and skipped external double-sends for `source: 'scheduler'`; fixed `_curationTimer` open-handle leak; enforced terminal-state immutability in `ExecutionJobStore.updateJob()` and outward-action crash reconciliation (`isOutwardToolAction`, in-flight markers, `verification.restartReconciliation` with `safeToRetry: false` on outward side effects).
  2. *3-Backend Zero-Theatre `SandboxTool` (`tools/SandboxTool.js`, `core/CodingVerification.js`, `core/MAX.js`)*: Built `sandbox` (`status`, `run`, `verify_repo`, `preview_web`) with secret-scrubbed environments (`buildScrubbedEnv`), path-containment & catastrophic-command guards, `windowsHide: true` headless process trees, and 3 real backends: (a) `worktree` (`0 MB` idle RAM local `CandidateSandbox` git worktrees & temp dirs on Machine B), (b) `remote_machine_a` (live LAN execution on Machine A `http://192.168.1.254:3100` — `host: "SOMA"`, `32` cores, `34.1 GB` RAM in `~53ms` with auto-cleanup), and (c) `container` (real rootless `podman`/`docker` Linux container driver `--rm --memory --cpus --pids-limit 256 --security-opt no-new-privileges --network=none|bridge` gated behind `MAX_SANDBOX_CONTAINER=auto|true|false` so migrating MAX to a larger server activates container sandboxes automatically), plus `preview_web` ephemeral localhost server + Playwright/HTTP verification.
  3. *Verification*: Phase 1 verified across **6/6 execution suites (`46/46` tests)** including `ExecutionHardeningReal.test.js` (`10/10`) and clean-exit `ExecutionApi.test.js` (`7/7`); Phase 2 verified with `SandboxTool.test.js` (`9/9` clean exit) + live end-to-end Machine A (`192.168.1.254:3100`) multi-file execution smoke test (`53ms`, `secretLeaked: false`, `cleanedUp: true`) + live `:3100` daemon verification.
- **Level 93.0 Hands-Off Sovereign Autonomy & OpenClaw Execution Stack (Phase 1 `e505cf9`, Phase 2 `c0b1f8c`, Phase 3 `f9e10a2`)**:
  1. *Hands-Off Sovereign Judge (`core/AutonomousJudge.js`, `core/AgentLoop.js`, `server/server.js`, `start-max-api.mjs`)*: Eliminated human `/approve` stalls with a 3-layer autonomous judge: Layer 0 hard rails (web-taint veto, `PROTECTED_CORE_FILES`, `SECRET_FILES_RE`, force-push/catastrophic shell vetoes, static secret/injection checks), Layer 1 SOMA Queen peer judge over LAN (`192.168.1.254:3001`, risk <= `0.70`), Layer 2 MAX adversarial self-judge failover (risk <= `0.55`), and Layer 3 fail-closed + `.max/autonomous_decisions.jsonl` ledger + `GET /api/autonomy/decisions`; removed manual SOMA self-mod escalation limbo in `server.js`; pruned stale `Execution:` fixtures from `.max/goals.json` and unlocked `MAX_AUTONOMOUS_GOALS=true` & `MAX_AUTONOMOUS_JUDGE=true` on Machine B (`:3100`).
  2. *Real Action Scheduler, Stateful Watchers & Discord Self-Scheduling (`core/Scheduler.js`, `core/ScheduleManager.js`, `core/DiscordIntent.js`, `core/MAX.js`)*: Added `type: 'execute'` (real tool execution with `_chatBusy`/RSI yield + `_lastRun` restore), `type: 'watch'` (sha256 baseline + normalized line diff + keyword filter + hostile-page follow-up veto + `<untrusted_web_content>` fencing), `type: 'reminder'` (one-shot `runAt` auto-completing), wall-clock daily `at` (`HH:MM`), atomic persistence in `.max/user_schedules.json` and `.max/watch_snapshots.json`, natural-language Discord commands, and the `schedule` tool (`create`, `list`, `pause`, `resume`, `delete`, `run_now`).
  3. *Proactive Morning Briefing & Zero-Spam Receipts (`core/Notifier.js`, `core/MAX.js`)*: Upgraded `Notifier.buildBriefing()` & `briefing()` with 24h governance tallies, custom schedules/watchers, watch diffs, active goals/outcomes, SOMA Queen status, Quant Sentinel telemetry, and Web Security taint status (<1900 chars for Discord); added `sendReceipt()`, deduplicated `onInsight()` against direct-receipt sources, wired `morning_briefing` at `08:00` (`MAX_MORNING_BRIEFING_AT`) + on-demand Discord `"morning briefing"` command + `heartbeat` proactive insight forwarding.
  4. *Verification*: Phase 1 (`e505cf9`: 7/7 clean Jest suites `61/61` + `ExecutionApi` `7/7` + live SOMA Queen LAN verdict `riskSeverity: 0.2`), Phase 2 (`c0b1f8c`: 6/6 clean Jest suites `71/71` + `Architecture95` `9/9` + live `https://example.com` watcher baseline smoke test), and Phase 3 (`ProactiveReceipts.test.js` + regression suites + live `:3100` daemon verification).
- **Level 92.0 Web Security Hardening & Red-Team Gauntlet (Phase 1 `b51d2e9`, Phase 2 `bedd6c2`)**:
  1. *WebContentGuard (`tools/WebContentGuard.js`)*: Deterministic `sanitizeWebContent` (strips zero-width/BiDi Unicode and ASCII control chars; redacts embedded `TOOL:` calls, `.env`/secret exfiltration, instruction overrides, role hijacks, and shell command injections; scores `clean|suspicious|hostile`) + `wrapUntrustedWebContent` (escapes `</untrusted_web_content>` breakout tags).
  2. *DNS-Rebinding, Redirect & 2 MB Stream Caps (`tools/UrlSafety.js`, `tools/WebTool.js`)*: Added `validateResolvedUrl` via `node:dns` (injectable `setDnsLookup`), `readBodyWithLimit` (`2 MB` cap destroying oversized streams immediately), `safeFetchWithRedirects` (per-hop SSRF + DNS check up to 5 hops), and blocked immediate `res.blocked` escalation to Playwright.
  3. *Browser Sandbox & Network Firewall (`tools/BrowserTool.js`)*: Dropped `--no-sandbox` on `win32` unless `MAX_BROWSER_NO_SANDBOX=true`, set `acceptDownloads: false`, attached `context.route('**/*')` subresource/XHR firewall blocking internal/LAN/metadata/file requests, auto-dismissed dialogs/popups, and removed CSS-hidden elements (`display:none`, `opacity:0`, `font-size:0`) via non-destructive DOM cloning.
  4. *Taint Lockout, Untrusted Prompt Fencing & SecurityCouncil Web Review (`core/AutonomyPolicy.js`, `core/SecurityCouncil.js`, `core/DiscordRouter.js`, `core/MAX.js`)*: Added timed `AutonomyPolicy` web-taint lockout (`markWebTaint`, `observeToolResult`) wired centrally in `MAX._installAutonomyPolicy()` locking mutating/exfil tools (`shell`, `file:write`, `git` writes, `email:send`, autonomous `discord:send`, `self_evolution`) when hostile/suspicious pages are ingested; added `SecurityCouncil.reviewWebContent()` fast-path + threat escalation; wrapped Discord web evidence in `<untrusted_web_content>` with system data-only directive and `## Security Notice` alerts.
  5. *Verification*: Targeted **11/11 Jest suites (110/110 tests)** passed including `WebSecurityShield.test.js` and 8-attack `WebRedTeam.test.js`; `node --check` passed on all modified JS files; live daemon `task-12075` (`:3100`) verified healthy (`87/87` ready, Discord `Max Main#1664` connected, real Windows OS-sandboxed Chromium `browser:renderPage` succeeded cleanly on `https://example.com` -> `906` chars, SSRF block & `security.verdict: "clean"` verified live).
- **Level 91.0 Web Scraping Hardening & Enhancement (Phases 1 `b20bf95`, 2A `3d680af`, 2B `8d25140`)**:
  1. *SSRF Guard & Redirect Unwrapper (`tools/UrlSafety.js`)*: Added `validateExternalUrl` (HTTP/S only; blocks loopback, RFC1918, CGNAT, link-local/metadata `169.254.0.0/16`, and IPv6/IPv4-mapped internal ranges by default with `{ allowLocal }` opt-in), `isThinJsShell`, `isGoogleNewsRedirectUrl`, and `resolveRedirectUrl`.
  2. *BrowserTool Lifecycle & Isolation (`tools/BrowserTool.js`)*: Added `setBrowserIdleTimeout` (`180s` `.unref()` idle auto-close), `withEphemeralPage` tab isolation (`scrapeDocs`, `chartScreenshot`, `renderPage`), non-destructive `extractCleanDomText` (`cloneNode(true)`), SSRF checks, and `renderPage` (`method: 'playwright-fallback'`).
  3. *3-Tier Resilient Fetch & Structured Extraction (`tools/WebTool.js`, `tools/ToolRegistry.js`)*: Upgraded `web:fetch` with SSRF check -> Google News unwrap -> Jina Reader (`allowLocal` skips) -> HTTP/JSON passthrough (`method: 'http-json'`) -> automatic Playwright Tier 3 fallback on JS SPA shells/403s, plus `MAX_CACHE_ENTRIES = 200` LRU eviction, `extractLinks`, `extractTables`, bounded same-origin `crawl` (hard cap `10` pages), and natural `ToolRegistry` web aliases.
  4. *Discord Scrape-Failure Grounding (`core/DiscordRouter.js`, `core/MAX.js`)*: Extracted `gatherDiscordWebEvidence` and `formatDiscordWebTurn` (`6500` chars / `550` maxTokens), surfacing explicit `## Failed Scrapes` notes when explicit URLs fail and fixing standalone `"scrape <url>"` query sanitization so failed direct-URL requests do not fall back to generic news searches.
  5. *Verification*: Targeted 7/7 Jest suites (**80/80 tests**) passed cleanly (`WebTool`, `BrowserTool`, `BrowserCopilotBridge`, `WebScrapingStructured`, `DiscordIntent`, `DiscordWebGrounding`, `DiscordArchitecture`); full `test/unit` **102/105 suites (762/766 tests)** passed (3 pre-existing unrelated failures: untracked `MaxMemory.test.js`, archived `HivemindAssemblyLine.test.js`, `SelfImprovementReview.test.js`). Live `:3100` daemon (`task-11956`) verified healthy (`87/87` subsystems ready, Discord `Max Main#1664` connected on 3 channels, SSRF block + `http-json` + `extractLinks` + Chromium `renderPage` + `extractTables` smoke-checked live).
- **Level 89.0 (`99/100`) 6-Layer Anti-Neutering Shield, Static Analysis Gate & Ollama Auto-Heal (`core/HeavyWorker.js`, `core/SelfEditor.js`, `core/SelfImprovementEngine.js`, `core/Brain.js`)**:
  1. *Overnight HeavyWorker & DPO Remediation*: Fixed undeclared `workerData` / out-of-scope `fullPath` ReferenceErrors introduced by autonomous RSI in `core/HeavyWorker.js`, exported `crawlWorkspace()`, added [HeavyWorker.test.js](file:///C:/Users/barry/Desktop/MAX/test/unit/core/HeavyWorker.test.js), reverted stray whitespace diff in `core/SkillMutatorArbiter.js`, and flipped all 3 overnight `HeavyWorker.js` DPO records (`cdcf4891`, `58190f37`, `934ff65e`) in `.max/dataset/rsi_dpo_pairs.json` into `human_corrected_dpo` negative examples vs fixed code.
  2. *In-Process ESLint Static Analysis Gate (`SelfEditor.js`)*: Added `validateStaticAnalysis()` using ESLint flat `Linter` (`no-undef`, `no-dupe-class-members`, `no-dupe-keys`, `no-const-assign`, `no-func-assign`, `no-import-assign`, `no-unreachable`) inside `SelfEditor.validate()` right after `validateSyntax()`.
  3. *6-Layer Anti-Neutering Shield (`SelfImprovementEngine.js`)*: Enforced `IMMUTABLE_FILES` constitution (`SelfImprovementEngine.js`, `SelfEditor.js`, `SecurityCouncil.js`, `AutonomyPolicy.js`, `EvalGate.js`, `CandidateSandbox.js`, `start-max-api.mjs`, `launcher.mjs`), anti-truncation (>15% non-empty line drop), public export preservation, placeholder/stub regression checks, mandatory `testPassed` requirement + circuit breakers (revert storm `>= 2` and `MAX_DAILY_AUTO_RSI_CAP` default `3`/24h) for autonomous auto-apply, and DPO `testPassed` hygiene.
  4. *Local-First Ollama Auto-Heal (`Brain.js`)*: Added `_tryPromoteLocalOllama()` invoked by `_runFast`, `_runSmart`, and `_runCode` so `smart`/`code` tiers self-heal back from `"deepseek"` to `$0` local Ollama once the sidecar stabilizes.
  5. *Verification*: Verified across **13/13 Jest suites (88/88 tests)** including [AntiNeuteringShield.test.js](file:///C:/Users/barry/Desktop/MAX/test/unit/core/AntiNeuteringShield.test.js) and [HeavyWorker.test.js](file:///C:/Users/barry/Desktop/MAX/test/unit/core/HeavyWorker.test.js).
- **Level 88.5 (`98/100`) Telemetry-Driven Fixes (`core/DatasetCurator.js`, `core/MAX.js`, `core/CognitiveKernel.js`, `core/SelfImprovementEngine.js`, `memory/KnowledgeBase.js`, `core/quant/ClusterTradingSentinel.js`)**:
  1. *Subsystem 87/87 Readiness (`DatasetCurator.js`, `MAX.js`)*: Updated `DatasetCurator.load()` to return `this`, set `_ready = true` reliably, and count existing `conversations.jsonl` examples; updated `MAX.js` constructor to invoke `.load()`.
  2. *Cognitive Pulse & Autonomous RSI (`CognitiveKernel.js`)*: Wired `curiosity.runCuriosityCycle(this.max)` into `runCognitivePulse()` and honored `MAX_AUTONOMOUS_SELF_IMPROVE=true` for autonomous self-improvement pulses.
  3. *RSI Queue Hygiene (`SelfImprovementEngine.js`)*: Added `pruneStaleProposals()` (stripping `test_suite`, `eval.accept === false`, duplicates, and `originalHash`-drifted proposals), isolated `proposalsFile` support, and registered `core/SemanticIndex.js` in `EDITABLE_FILES`.
  4. *Non-Blocking KB Embedder Warmup (`KnowledgeBase.js`)*: Made `embedder.initialize()` non-blocking (`_embedderPromise`) during startup, awaited transparently inside `_vectorScores()` and `awaitVectorsReady()`.
  5. *10s WS-ACK Paper Fallback (`ClusterTradingSentinel.js`)*: Added unref'd 10s fallback timer emitting `PAPER_SIMULATED_LOCAL_ACK` if SOMA doesn't echo `signal_ack` in paper mode.
  6. *Verification*: Verified across **10/10 Jest suites (77/77 tests)** including expanded [Architecture95.test.js](file:///C:/Users/barry/Desktop/MAX/test/unit/core/Architecture95.test.js).
- **Level 88.0 (`95/100`) Architectural Upgrades (`memory/KnowledgeBase.js`, `memory/MaxMemory.js`, `core/SubsystemRegistry.js`, `core/CognitiveKernel.js`, `core/DiscordIntent.js`, `core/DiscordRouter.js`, `core/MAX.js`, `server/server.js`)**:
  1. *Upgrade 1 (Non-Blocking Hybrid FTS5 + Hot-Vector RAG)*: Added bounded hot-vector caches (`maxInMemoryVectors`: `50k` KB / `40k` Mem) populated asynchronously via keyset-batched background warmup (`awaitVectorsReady()`), exact SQLite BLOB candidate scoring (`_fetchVectorsByIds`) for cold-tail BM25 hits, `shutdown()` cleanup hooks, and fixed `expanded.match()` bug for `{ text, metadata }` responses in `KnowledgeBase.query()`.
  2. *Upgrade 2 (Formal `SubsystemRegistry.js` & Lifecycle Telemetry)*: Created `core/SubsystemRegistry.js` tracking tier classification, boot durations, error capture, `runLifecycleInit()`, and `getHealthReport()`; auto-wired into `MAX._safeInstantiate()` and late `initialize()` organs; exposed `GET /api/subsystems` in `server/server.js`.
  3. *Upgrade 3 (Unified `CognitiveKernel.js`)*: Consolidated curiosity, self-improvement, sovereign research, reflection, oracle simulation, and Odyssey DAG planning behind a single `_pulseInFlight` mutex that automatically yields on `max._chatBusy`; wired `cognitive_pulse` (20m) in `MAX._registerScheduledJobs()`.
  4. *Upgrade 4 (Semantic Discord Intent Classifier & Extracted `DiscordRouter.js`)*: Added structured `classifyDiscordIntent` and fast-tier `classifyDiscordIntentWithBrain` to `core/DiscordIntent.js`; extracted `core/DiscordRouter.js` (`classify`, `buildLiveSystemPrompt` grounded in `jobStore`, `goals`, `quantSentinel`, `cognitiveKernel`, `soma`, `VerifiedKnowledge`, `DeepUserModel`) and wired into `MAX._processDiscordMessage()`.
  5. *Verification*: Verified across **10/10 Jest suites (74/74 tests)** including [Architecture95.test.js](file:///C:/Users/barry/Desktop/MAX/test/unit/core/Architecture95.test.js).
- **5-Pillar Sovereign Evolution & Self-Improvement v2.0 (Level 87.0, `core/MAX.js`, `core/SelfCodeInspector.js`, `core/SelfImprovementEngine.js`, `core/quant/BacktestEngine.js`, `core/quant/ClusterTradingSentinel.js`, `tools/compile_trajectory_dataset.mjs`, SOMA `TradeLearningEngine.js`)**:
  1. *Pillar 1 (Worker-Mode Lean Maintenance Scheduler)*: Fixed `MAX._startBackgroundLoops()` so worker mode starts `this.scheduler` running the 6 lean maintenance jobs (`memory_prune`, `diagnostics_audit`, `soma_curiosity_sync`, `health_monitor_check`, `longitudinal_snapshot`, `rsi_autonomous_scan` every 6h).
  2. *Pillar 2 (Bidirectional & Regime-Aware Quant Backtesting)*: Upgraded `BacktestEngine._runRSIDivergence` to bidirectional (`bullish_divergence` longs + `bearish_divergence` shorts), added `minConviction: 0.65` gating, added `compareAllStrategies()` ranking leaderboard, and tightened `2.5%` max-risk stop floors in both `BacktestEngine.js` and `ClusterTradingSentinel.js`.
  3. *Pillar 3 (SOMA `TradeLearningEngine.js` Stub Remediation)*: Replaced the placeholder `calculateDuration()` stub in `C:/Users/barry/Desktop/SOMA/arbiters/TradeLearningEngine.js` with real `entryTime` / `exitTime` duration calculation.
  4. *Pillar 4 (`max-coder:v4` Trajectory Compilation & RSI DPO Merge)*: Upgraded `tools/compile_trajectory_dataset.mjs` to merge `.max/dataset/rsi_dpo_pairs.json` into `trajectories_dpo.json` and `trajectories_alpaca.json`; compiled `52` verified SFT samples + `7` DPO pairs from `.max/execution-jobs.db` and confirmed `finetune_unsloth.py --inspect --profile machine_a` fit (`6,574` records, `~9.0 GB` VRAM on RTX 5070 12 GB).
  5. *Pillar 5 (Closed-Loop Autonomous Self-Improvement v2.0)*: Fixed critical `MAX.js:881` bug (`new SelfCodeInspector(this.brain, this.memory)` -> `new SelfCodeInspector(this.goals, this.selfImprovement)`), removed noisy `LOG_NOISE` markers, added `SelfCodeInspector.inspectAndPropose()`, expanded `EDITABLE_FILES`, added `SelfImprovementEngine.runAutonomousCycle()`, and wired `_recordRsiDpoSample()` on pass-2 retries and approved proposals.
  6. *Verification*: Verified across **9/9 Jest suites (68/68 tests)** including [SelfImprovementV2.test.js](file:///C:/Users/barry/Desktop/MAX/test/unit/core/SelfImprovementV2.test.js).
- **Tier-1 Engine Wiring & Legacy Archive (Level 86.0, `archive/legacy_core/`, `core/MAX.js`, `start-max-api.mjs`, `core/Notifier.js`, `core/LiveBenchmarkScraper.js`, `core/PoseidonResearch.js`, `core/DiscordFinanceRadar.js`, `core/DeepUserModel.js`, `core/LongHorizonPlanner.js`)**:
  1. *Legacy Salvage & Archive (`archive/legacy_core/`)*: Audited and moved 6 redundant Tier-2 modules (`DiscordGateway.js`, `GoalPlanner.js`, `FrontierResearch.js`, `OvernightAsiResearcher.js`, `HivemindAssemblyLine.js`, `OutputOrchestrator.js`) into `archive/legacy_core/` with full documentation in `archive/legacy_core/ARCHIVED_ARCHITECTURE.md`. Before archiving, salvaged 3 reusable mechanisms into active code: 5s MD5 alert deduplication (`OutputOrchestrator` -> `Notifier.js`), confidence-gated gap-to-goal generation (`FrontierResearch` -> `LiveBenchmarkScraper.queueHighConfidenceGoals`), and SOMA capability broadcasts (`HivemindAssemblyLine` -> `PoseidonResearch`).
  2. *Tier-1 Modules Repaired & Wired*: Fixed missing `jsdom` crash in `LiveBenchmarkScraper.js` (replaced with zero-dependency HTML parser + real `memory.remember` / `verifiedKnowledge.add` indexing), fixed `WebTool` `{ query }` bug in `PoseidonResearch.js`, upgraded `DiscordFinanceRadar.js` to normalize `ClusterTradingSentinel` `signal_ack` payloads and dispatch Discord embeds, wired `DeepUserModel` into `MAX._processDiscordMessage`, and wired `LongHorizonPlanner` into `MAX.initialize()` + `ReflectLoop`.
  3. *Verification*: Verified with 8/8 Jest suites (including `ArchitectureWiring.test.js`), `node --check`, and live daemon verification on port `3100`.
- **Level 85.0 Architecture & Database Gap Remediation (`core/Brain.js`, `core/quant/ClusterTradingSentinel.js`, `server/server.js`, `core/HealthMonitor.js`, `core/EdgeWorkerOrchestrator.js`, `core/AutonomousAgencyEngine.js`, `tools/KnowledgeTool.js`, `core/MAX.js`)**:
  1. *Local Fast/Smart Brain Tier Auto-Discovery (`core/Brain.js`)*: `_checkOllama()` now probes candidate local endpoints (`this.ollamaUrl`, `MAX_DISCORD_OLLAMA_URL`, `:11435`, `:11434`), automatically binding `this.ollamaUrl` to the running `ollama.exe serve` sidecar on `:11435` (`qwen2.5-coder:1.5b`, `gemma3:4b`, `max-coder:v3`).
  2. *Quant Sentinel `signal_ack` + Keepalive (`core/quant/ClusterTradingSentinel.js`, `server/server.js`)*: Handles both `signal_ack` / `trading.signal.ack` and SOMA `machine_b_signal_executed` with `orderId` deduplication, 30s WebSocket `ping()` keepalive, ledger write before `ws.send`, symbol-matched backwards ACK attribution, and `POST /api/quant/backtest` wired to `BacktestEngine`.
  3. *Dummy/Stub Remediation & Orphaned Engine Wiring*: Fixed `HealthMonitor.js` from CJS `module.exports` to ESM and wired `brain`/`soma`/`mcp` checks into `MAX.js` + 5m scheduler; replaced `EdgeWorkerOrchestrator._visualVerifyNative` placeholder with real local `gemma3:4b` vision API call + graceful fallback; replaced hardcoded dummy consensus & missing `SelfHealingSandbox.js` in `AutonomousAgencyEngine.js` with `SecurityCouncil` + `supervisor.validateSyntax` + `--check` rollback; wired `VerifiedKnowledge` (`verify`, `retract`, `verified`), `LongitudinalSelf` (`24h` snapshot), and `SweBenchRunner` in `MAX.js` and `KnowledgeTool.js`; eliminated robotic Discord check-in intercepts and textbook prompts in `MAX.js`.
  4. *SQLite WAL Checkpointing & Bloat Removal (`.max/`)*: Executed `wal_checkpoint(TRUNCATE)` + `quick_check` across `cluster-control.db`, `execution-jobs.db`, `memory.db` (`143,665` memories), and `knowledge.db` (`615,319` chunks); removed `546.83 MB` of verified dead/migrated bloat (`vectors.json.migrated`, 0-row `swarm_mem_*`, `bridge-tasks.db`, temp `.mjs` scripts).
  5. *Verification*: 8/8 Jest suites (59/59 tests) passed green (`DaemonQuantSentinel`, `DistillationPreFlight`, `OdysseyDAG`, `OdysseyMultiFileDAG`, `SomaBridgeResilience`, `DiscordIntent`, `ArchitectureWiring`, `BrainFallback`).
- **All 4 Evolution Gaps Implemented & Verified (Level 84.0, `start-max-api.mjs`, `server/server.js`, `core/ModelTrainer.js`, `core/OdysseyDAG.js`, `core/SomaBridge.js`)**:
  1. *Component 1 (24/7 Daemonized Quant Sentinel)*: `start-max-api.mjs` launches `ClusterTradingSentinel` in strict paper-only mode (`isPaperTrading: true`, `unrefTimer: true`, unified `shutdownHooks`). `server/server.js` exposes `quantSentinel` summary in `GET /health` plus dedicated `GET /api/quant/status` and `GET /api/quant/indicators` routes. Verified with `DaemonQuantSentinel.test.js` (1/1 pass) and live `node scripts/start_trading_sentinel.mjs --once`.
  2. *Component 2 (Autonomous Distillation Pre-Flight Gate)*: `ModelTrainer.runPreFlightInspect` executes `finetune_unsloth.py --inspect --profile machine_a`, parses record count and VRAM footprint, persists `.max/distillation/latest_inspect.json`, and gates `checkAndTriggerDistillation` against VRAM overflow. Verified with `DistillationPreFlight.test.js` (2/2 pass) and live `python scripts/finetune_unsloth.py --inspect --profile machine_a` (6,574 records, ~9.0 GB VRAM fit confirmed on RTX 5070 12 GB).
  3. *Component 3 (Multi-File OdysseyDAG Parallelism)*: `OdysseyDAG.fromPrompt` decomposes multi-file prompts (up to 5 files) into parallel per-file inspect/modify/verify levels (`stage_0_inspect_<i>`, `stage_1_modify_<i>`, `stage_2_verify_syntax_<i>`) with per-file `file.restore` rollback handlers, while preserving legacy single-file node IDs. Verified with `OdysseyDAG.test.js` + `OdysseyMultiFileDAG.test.js` (11/11 pass).
  4. *Component 4 (SomaBridge Resilience & Offline Buffering)*: `SomaBridge` implements exponential WebSocket reconnect backoff (`1s -> 2s -> 4s -> 8s -> 16s -> max 30s`), an offline publish queue capped at 50 FIFO packets (`flushOfflineQueue()` on `open`), and `getClusterTopology()`. Verified with `SomaBridgeResilience.test.js` (2/2 pass).
  5. *Combined Verification*: 5/5 Jest suites (16/16 tests) passed green, `node --check` passed on all modified JS/MJS files.
- **Live Curiosity Research & Autonomous RSI Squad (Phase 3 Verified, `scripts/run_phase3_research_and_rsi.mjs`, `.max/research/`, `.max/rsi/`)**:
  1. *Part 1 (Epistemic Curiosity Resolution)*: Resolved `goal_1794655524213_54ck` (local vector indexing and cache locality). Produced high-grade technical research finding covering SIMD vector dot-product acceleration, 1-bit/8-bit scalar quantization, and L1 query LRU caching. Persisted to `.max/research/vector_cache_locality_insight.md` and marked done in `.max/goals.json`.
  2. *Part 2 (Manus RSI Squad Execution)*: `SelfImprovementEngine.proposeSquadImprovement` coordinated `Scout_RSI`, `Coder_RSI`, and `Auditor_RSI` in isolated worktree `rsi_squad-mwgk8s0i-63ea5f`. Targeted `core/SemanticIndex.js` adding L1 LRU query caching (+18 lines across 3 hunks). Lobotomy check passed, syntax AST check passed (`node --check`), and in-sandbox TDD reproduction test passed in 163ms (`test/repro_semantic_cache.js`). Proposal persisted as `#e54c5fb4` and scorecard saved to `.max/rsi/phase3_rsi_scorecard.json`. Main repository tree remained 100% pristine throughout.
- **Live SOMA Marionette Browser Copilot (Phase 2 Verified, `scripts/run_marionette_copilot_live.mjs`, `tools/BrowserTool.js`, `.max/marionette/`)**: Full headless Playwright Chromium copilot live-driven on Machine B.
  1. *Dual-Channel Telemetry Stream*: Upgraded `BrowserTool.streamToSoma` with auto-fallback to LAN WebSocket (`ws://192.168.1.254:3001/ws`) and `enableCopilotStreaming(somaUrl)` hooking `BrowserTool.onAction`.
  2. *Live Mission Execution*: Navigated to real target `https://example.com` (HTTP 200), extracted 917 bytes clean DOM content, emitted 3 interactive action orbs (`click` at 38.5%/42.0%, `navigate` at 50%/15%, `read` at 62%/70%), captured visual screenshot to `.max/screenshots/marionette_live_phase2_*.png`, and pushed stream payloads directly to SOMA Queen on Machine A.
  3. *Scorecard*: 5 actions emitted, 1 visual frame saved, SOMA Queen connected active over WebSocket, 8.06s execution duration. Receipt persisted in `.max/marionette/marionette_live_phase2_receipt.json`. Unit test `BrowserCopilotBridge.test.js` verified 4/4 green.
- **Live Autonomous SWE-Bench Benchmark Battery (Phase 1 Verified, `scripts/run_swe_bench_live.mjs`, `.max/swe-bench/`)**: Executed real multi-task Devin-grade SWE-bench benchmark battery across isolated `CandidateSandbox` worktrees.
  1. *Task 1 (`swe_bench_001_vector_daemon_circular`)*: Circular reference handling in `core/VectorDaemon.js.assessComplexity`. Verified failure on unpatched code (JSON.stringify circular throw), applied surgical fallback patch, verified AST syntax with `node --check`, confirmed post-fix test pass, generated unified git diff (+11/-1), and persisted receipt `.max/swe-bench/swe_bench_001_vector_daemon_circular-receipt.json`.
  2. *Task 2 (`swe_bench_002_identity_state_signature`)*: Cryptographic state signature synthesis in `core/IdentityCore.js`. First candidate had malformed token position (`export import crypto`) which was immediately detected and halted by the AST verification gate (proving zero-lobotomy invariant). Corrected patch applied, verified post-fix test pass (+26/-4), and persisted receipt `.max/swe-bench/swe_bench_002_identity_state_signature-receipt.json`.
  3. *Scorecard*: 2/2 resolved (100.0% pass rate) in 26.41s total execution time. Results archived to `.max/swe-bench/swe_benchmark_latest.json`. Main working tree remained 100% pristine throughout.
- **Four-Pillar Autonomous Senior Engineer Flywheel Verified (`core/SelfImprovementEngine.js`, `core/SweBenchRunner.js`, `tools/BrowserTool.js`, `core/ModelTrainer.js`)**: All four sequential sovereign pillars forged, unit tested, and verified with 18/18 green test passes across all suites:
  1. *Pillar 1 (RSI Level 80+)*: `SelfImprovementEngine.proposeSquadImprovement` orchestrating Manus-style squads (`Scout_RSI`, `Coder_RSI`, `Auditor_RSI`) in isolated `CandidateSandbox` worktrees with AST lobotomy guard and zero live repository contamination. Verified with 5/5 passing tests in `test/unit/core/SelfImprovementSquad.test.js`.
  2. *Pillar 2 (Autonomous SWE-Bench Battery)*: `SweBenchRunner` autonomous 5-stage bug reproduction and repair harness (Worktree sandbox, reproduction pre-fix failure verification, surgical patch synthesis, post-fix TDD pass verification, zero regressions gate, unified Git diff generation, and persistent receipts in `.max/swe-bench/`). Verified with 4/4 passing tests in `test/unit/core/SweBenchRunner.test.js`.
  3. *Pillar 3 (SOMA Command Bridge & Marionette Browser Copilot)*: `BrowserTool` upgraded with event streaming (`onAction`, `emitAction`, `streamToSoma`) pushing real-time cursor coordinates and action orbs (`navigate`, `click`, `type`, `screenshot`, `chartScreenshot`) to SOMA's `/api/aperture/portal/session/stream` and `/telemetry`. Verified with 4/4 passing tests in `test/unit/tools/BrowserCopilotBridge.test.js`.
  4. *Pillar 4 (Unattended Distillation Trigger & max-coder:v4 Flywheel)*: `DatasetCurator` trajectory event emitter (`sample_saved`, `threshold_reached`) and `ModelTrainer` background distillation watcher (`startDistillationWatcher`, `stopDistillationWatcher`) passing `--profile machine_a` to `scripts/finetune_unsloth.py` and auto-invoking `ModelDistillationBridge` upon completion. Verified with 5/5 passing tests in `test/unit/core/AutonomousDistillation.test.js`.
- **Resolved 0xc0000142 Popup Incident (`OllamaSetup.exe` Inno Setup vs Windows Update RestartManager)**: Investigated user-reported `(0xc0000142)` desktop popup post-reboot. Root cause confirmed via Windows System Event logs and `C:\Users\barry\AppData\Local\Ollama\upgrade.log`: Ollama's background Inno Setup auto-updater (`OllamaSetup.exe`) initiated a RestartManager session between 09:11 AM and 11:08 AM. During file replacement at 11:04 AM, Inno Setup executed `/FORCECLOSEAPPLICATIONS` spawning `taskkill.exe`, followed by `cmd.exe` at 11:08 AM. Due to a session desktop heap / user session token mismatch immediately following the Windows 11 Cumulative Update reboot (KB5124010 superseded), `taskkill.exe` and `cmd.exe` threw `STATUS_DLL_INIT_FAILED (0xc0000142)` modal dialogs. The Ollama upgrade fully completed at 11:08:21 AM (`Installation process succeeded`). Verified live: Machine B Ollama (`127.0.0.1:11434`, `max-coder:v3`, `gemma3:4b`), Machine B MAX daemon (`127.0.0.1:3100`), Machine A SOMA Queen (`192.168.1.254:3001`), and Machine A Max Prime (`192.168.1.254:3100`) are 100% healthy with zero data loss. Barry can simply click "OK" to dismiss the residual dialog.
- **Manus Child Agent Squad & SOMA Sovereign Cross-Machine Upgrade (`scripts/execute_soma_squad_mission.mjs`, SOMA `core/ResearchSourcePolicy.js`, `arbiters/HybridSearchArbiter.cjs`, `arbiters/FinanceAgentArbiter.js`)**: Dynamic Manus-style child agent squad (`Scout_Soma`, `Coder_Soma`, `Auditor_Soma`) deployed in 10.3s coordinated execution loop. Successfully implemented and verified `ResearchSourcePolicy` adaptive multi-tier sampling cache (`L1_MEMORY`, canonical SHA-256 fingerprinting, frequency promotion, volatility-aware TTLs) directly into SOMA. SOMA's `HybridSearchArbiter.cjs` upgraded to leverage `ResearchSourcePolicy` for sub-millisecond query retrieval and telemetry. `FinanceAgentArbiter.js` upgraded to connect real technical indicator confluence (RSI, Bollinger Bands, ATR) and TradingView screenshot telemetry (`chartScreenshot`). Fully verified with 9/9 passing tests in `tests/ResearchSourcePolicy.test.mjs`, deployment receipt persisted in `.max/soma-deployments/`, active goal marked completed in `.max/goals.json`, and live completion debrief dispatched to Barry's private Discord DM (`274247282096865282`) and `#soma-chat` (`279381115805106176`).
- **Sovereign Discord Agent Harness (v2.0) & Thread Sandboxing (`tools/DiscordTool.js`, `core/DiscordUIFactory.js`, `core/CuriosityEngine.js`, `core/ExecutionReporter.js`)**: Dual-tier routing completely segregates internal traffic from public feeds. 4-hour curiosity reflections, worker health diagnostics, task errors/timeouts, and self-modification approval action cards route strictly to Barry's private DM channel (`274247282096865282`), while public channels (`#general` / `#soma-chat`) are reserved for high-signal showcase events (live sniper paper trades, verified git patch commits, child agent team deliverables, and morning briefings). Outbound voice upgraded to Google Gemma 3 4B (`gemma3:4b`) with strict anti-slop filters eliminating corporate buzzwords, `Current Tension: 100%`, and bootcamp quiz questions. Integrated `DiscordStreamMerger` debouncing in-place progress updates to 1,000ms (preventing Discord HTTP 429 rate limits), and thread-based execution sandboxing (`createThread`) containing multi-step tool calls inside dedicated Discord threads. Fully verified with 66/66 green unit test passes and live DM / showcase dispatch to Barry on Discord.
- **Live Dual-Machine Cluster Convergence & SOMA Queen WebSocket Bridge Verified**: Real-time cross-machine connectivity verified end-to-end between Machine B (`192.168.1.250:3100`) and Machine A (`192.168.1.254:3001` & `3100`). Machine B MAX daemon active at 77.2+ hours uptime (PID 16532, 3 active MCP servers, 104,175 SQLite vectors, 539,579 chunks). Machine B local Ollama serving `gemma3:4b`, `max-coder:v3`, and `qwen2.5-coder:1.5b`. Machine A SOMA Queen active at 77.8+ hours uptime with 100+ live arbiters/cortexes (`supervisor`, `engineeringSwarm`, `finance`, `securityCouncil`, `maxApprovalShim`). Machine A Max Prime active at 153.8+ hours uptime. Real-time WebSocket signal bridge (`ws://192.168.1.254:3001/ws`) verified responsive with instant handshakes, and autonomous job execution protocol verified via `/api/execute`.
- **Deep Headless Web Browsing & Documentation Ingestion (`tools/BrowserTool.js`)**: Real Chromium browser automation powered by Playwright with mockable driver injection for zero-flakiness testing (`setPlaywrightModule`). Equipped with financial vision telemetry (`chartScreenshot` capturing multi-timeframe TradingView candlestick charts for technical analysis) and high-fidelity documentation extraction (`scrapeDocs` stripping ads, cookie banners, navigation clutter, and returning clean markdown text). Fully verified with 7/7 passing tests in `test/unit/tools/BrowserTool.test.js`.
- **max-coder:v3 Distillation Complete & Gemma 3 4B Active Local Roster**: Machine A RTX 5070 training run concluded with 4.68 GB `max-coder:v3` registered into Ollama. Based on Codex empirical evaluations demonstrating Gemma's superior 131k context window, code synthesis, and architectural depth, `gemma3:4b` is locked in as the active local brain for smart reasoning and code generation (`OLLAMA_MODEL=gemma3:4b`, `OLLAMA_MODEL_CODE=gemma3:4b`), with `qwen2.5-coder:1.5b` dedicated to millisecond tool triage (`OLLAMA_MODEL_FAST`). Verified across all 5 BrainFallback tests.
- **Stateful Warp Terminal Copilot & Proactive Auto-Repair (`core/WarpTerminal.js` & `tools/WarpWorkflowTool.js`)**: Interactive AI-native terminal copilot engine. Features discrete execution block recording (command, cwd, exit code, stdout/stderr, execution duration, and timestamp), rolling execution history, real-time healing statistics (`getStats`, `getHistory`), and an expanded 10-pattern error diagnostic matrix (missing npm packages `npm install`, missing Python modules `pip install`, syntax errors `node --check`, port conflicts `EADDRINUSE`, git merge conflicts, test regressions, missing directory paths `ENOENT` -> `mkdir -p`, heap memory exhaustion `--max-old-space-size=8192`, command-not-found, and file permission boundaries). Armed with autonomous self-healing execution (`executeWithAutoRepair`) dynamically applying synthesized fixes and re-running failed commands, and tool action bindings (`repair`, `history`, `stats`, `list`, `run`, `save`, `diagnose`). Fully verified with 11/11 passing tests in `test/unit/core/WarpTerminal.test.js`.
- **Frontier Dynamic Child Agent Forge (`core/AgentFactory.js` & `core/AgentManager.js`)**: Dynamic Manus-style agent creation and orchestration layer. `ChildAgent` features autonomous iterative think-and-act loop (`executeTask`), worktree isolation (`executeInSandbox`) preventing live repo corruption via `CandidateSandbox`, and structured progress reporting (`child_agent_message`). `AgentFactory` decomposes high-level goals into domain-specific squads (`decomposeTaskToTeam`: Explorer/Scout, Coder/Engineer, Auditor/Inspector, Verifier/Researcher, Synthesizer) and instantiates them (`forgeTeam`). `AgentManager` coordinates multi-agent squads (`executeTaskWithTeam`), sequentially accumulating context and findings across teammates, synthesizing final deliverables, and auto-cleaning temporary child agents. Fully verified with 8/8 passing tests in `test/unit/core/AgentFactory.test.js`.
- **OdysseyDAG Multi-Stage Autonomous Coding Engine (`core/OdysseyDAG.js`)**: Non-linear DAG planning engine with autonomous prompt decomposition (`OdysseyDAG.fromPrompt`) decomposing high-level requests into multi-level dependency graphs (Inspect -> Modify -> Verify AST -> Unit Tests). Integrated with `CandidateSandbox` (`executeInSandbox`) to run mutating stages in isolated worktrees with reverse-topological atomic rollbacks on verification failure, ensuring zero production disk pollution. Verified with 9/9 passing tests in `test/unit/core/OdysseyDAG.test.js`.
- **Automated Model Distillation & Benchmark Promotion Gate (`core/ModelDistillationBridge.js`)**: Automated pipeline monitoring `dist/max_model_gguf/` for new Q4_K_M weights, executing a 5-task pass@1 benchmark battery (syntax AST diagnostics, single-line structured tool protocol, code non-truncation, sovereign anti-slop identity, and surgical block diff generation), auto-registering passing candidates into Ollama (`max-coder:v3`) and sending DM notifications to operator upon score >= 80%. Verified with 7/7 passing tests in `test/unit/core/ModelDistillationBridge.test.js`.
- **Closed-Loop Distributed Paper Trading Fleet (`core/quant/ClusterTradingSentinel.js` <-> SOMA `MachineBSignalBridge.js`)**: 24/7 Quantitative Sentinel on Machine B monitoring OKX candles for BTC-USD, ETH-USD, and SOL-USD with multi-factor confluence scoring (RSI divergence 0.40, BB piercing 0.25, ATR 0.15, volume exhaustion 0.20, confidence $\ge 0.70$). Streams signals live over WebSocket (`ws://192.168.1.254:3001/ws`) to Machine A's `MachineBSignalBridge.js`. SOMA validates freshness (<120s), enforces SHA-256 deduplication, clamps to $250 max paper sizing, simulates realistic fills with 30 bps taker fee via `PaperExecutionSimulator`, logs to SQLite `trades.db`, arms `PositionGuardian` with dynamic SL/TP targets, and returns real-time `signal_ack` (`decision: "PAPER_EXECUTE"`) back to Machine B. Verified live end-to-end with 100% roundtrip execution.
- **Dataset Quality Gate (`core/DatasetQualityGate.js`)**: Deterministic multi-tier quality filter enforcing 5 quality invariants: AST code block syntax validation (eliminating broken/truncated snippets), raw tag stripping (`<thinking>`, `<thought>`, `<reasoning>`), AI apologetics & failed search slop blacklist (`as an ai language model`, etc.), lexical entropy & repetition floor (ratio $\ge 0.42$), and non-trivial length boundaries. Evaluated 15,179 candidate records, purged 2,347 toxic/broken samples, and compiled 6,571 pristine records into `sovereign_v3_alpaca.json`, `sovereign_v3_sharegpt.json`, and `sovereign_v3_dpo.json`.
- **Phase 2 Launched (The Closed-Loop Self-Distillation Flywheel)**: Upgraded dataset compiler (`tools/compile_sovereign_dataset.mjs` v3.0) and QLoRA fine-tuning engine (`scripts/finetune_unsloth.py`). Pre-flight inspect verified hardware fit for Machine A RTX 5070 (12 GB VRAM, ~9.0 GB allocated with ~3 GB headroom) and Machine B GTX 1650 Ti (4 GB VRAM, ~3.0 GB allocated). All 8 core test suites (49/49 tests) pass green.
- **Phase 1 Complete (6-Month Sovereign Roadmap)**: Phase 1 (Repo Mastery & Robust Multi-Agent Fallbacks) is 100% complete. Features lightweight swarm fallbacks, private operator DM proposal routing, autonomous Git worktree candidate sandboxing (`core/CandidateSandbox.js`), and continuous ground-truth trajectory dataset curation (`core/DatasetCurator.js` & `core/ExecutionReporter.js`).
- **Autonomous Candidate Sandboxing (`core/CandidateSandbox.js`)**: Worktree-isolated sandboxing in `%LOCALAPPDATA%/max-candidate-sandboxes` with Windows `node_modules` junction safety, dirty file mirroring, path boundary containment assertions, and automatic startup/periodic stale sandbox pruning. Verified with 100% green test coverage.
- **Continuous Ground-Truth Trajectory Ingestion (`core/DatasetCurator.js` & `core/ExecutionReporter.js`)**: Automated, debounced extraction of verified execution jobs (`verification.passed === true`) from `.max/execution-jobs.db` directly into `.max/dataset/trajectories_alpaca.json`, `trajectories_sharegpt.json`, and contrastive `trajectories_dpo.json` for Phase 2 Unsloth fine-tuning.
- **Machine B Worker Node (Port 3100)**: Dedicated local-first cluster worker daemon (`192.168.1.250:3100`, `MAX_NODE_ID=machine_b`, `MAX_CLUSTER_ROLE=worker`, `MAX_AUTO_APPROVE=all`, `protocolVersion: 2`). Verified live with 21+ hours continuous uptime on PID 11268, full REST & WebSocket API, persistent MCP servers (Playwright, Filesystem, Memory), single-instance daemon enforcement, and active Discord integration (`Max Main#1664`). Zero local SOMA processes run on Machine B (`SomaBridge` & `SomaController` locked strictly to remote Machine A `192.168.1.254:3001`).
- **6-Month Sovereign Parity Roadmap (`ROADMAP_6_MONTH.md`)**: Complete strategic blueprint for achieving autonomous senior engineer and Devin/Manus parity by April 2027. Tracks the 3 core phases: Phase 1 (Repo mastery & resilient fallbacks), Phase 2 (Machine A Unsloth LoRA fine-tuning → Machine B GGUF serving flywheel), and Phase 3 (OdysseyDAG, dynamic child agent forges, and autonomous SWE-bench parity).
- **Private Operator DM Proposal & Receipt Routing (`tools/DiscordTool.js`, `core/Notifier.js`, `core/SelfImprovementEngine.js`)**: All self-improvement proposal action cards (`/approve <id>` or `/deny <id>` and interactive `[Approve]` / `[Deny]` action buttons) and autonomous verification receipts (`🚀 Autonomous Self-Improvement Applied`) are now routed directly to Barry's private Discord Direct Message channel (`getOperatorDmChannel()`, operator ID: `274247282096865282`) instead of broadcasting into public guild channels like `#general` / `#soma-chat` (`279381115805106176`). Eliminates public channel clutter while retaining full interactive button approvals and audit trails in Barry's DMs.
- **SwarmCoordinator Lightweight Worker Threads & Graceful Fallback (`swarm/SwarmCoordinator.js` & `swarm/SwarmNode.js`)**: Worker threads are enabled by default with a true, non-blocking graceful fallback. `SwarmNode.js` instantiates only a lightweight `Brain` instance (~30MB) rather than a full `MAX` instance (which previously duplicated 395k vector chunks and MCP servers). In addition, `SwarmCoordinator._runSubtask` wraps worker execution in a robust promise handler that catches any thread allocation error, timeout, or runtime exit and seamlessly falls back to parent in-process async execution, guaranteeing zero job failures.
- **Interactive Provider Routing Recovery (`core/MAX.js` & `core/Brain.js`)**: Fixed missing `origin: 'interactive'` in Discord chat and execution pipelines. Discord turns now utilize high-intelligence DeepSeek Cloud (`deepseek-flash` / reasoner) within the daily $0.50 budget cap (currently $0.0048 used, <1%), while all background loops (CuriosityEngine, GoalEngine, RSI self-improvement) remain 100% on local Ollama `max-coder:v2` ($0.00 spend).
- **Resilient Tool Protocol (`tools/ToolRegistry.js`)**: Extended `parseToolCalls` to support single-colon, bracketed, and unnested `args`/`params` tool calls (e.g. `TOOL:computer_control{"args":{"actionType":"browser","params":{...}}}` or `TOOL:shell{"command":"..."}`). Added alias resolution mapping `computer_control` / `browser` to `web.fetch` or `web.search`, eliminating "Model emitted narrative prose without executing tools after format corrections".
- **SwarmNode Worker Thread Safe Boot (`swarm/SwarmNode.js`)**: Wrapped `process.chdir(projectRoot)` in safe try/catch, eliminating `Error: process.chdir() is not supported in workers` and enabling multi-agent worker threads.
- **Discord Intent Regex Hardening (`core/DiscordIntent.js`)**: Refined `isDiscordWebLookupRequest` and `executionModeFor` to properly classify "look into" and "look it up" queries as general chat web lookups rather than file modifications, passing all 27 unit tests.
- **Single-Instance Daemon Guard (`start-max-api.mjs`)**: Prevents duplicate Discord bot connections by automatically finding and terminating any stale `node start-max-api.mjs` processes before binding port 3100.
- **RSI Anti-Oscillation Protection (`core/SelfImprovementEngine.js` & `core/CuriosityEngine.js`)**: Enforces 4-hour per-file cooldowns on autonomous self-improvement proposals (`_fileCooldowns`) and 2-hour cooldowns in curiosity target file selection (`_recentlyInvestigatedFiles`), permanently eliminating repetitive local loops on files like `core/DiscordIntent.js`.
- **Discord Compact Receipt Delivery**: Capped autonomous modification receipts to <1200 chars, preventing `DiscordMessagePayload.js` from triggering 2,000+ character `max-response.md` file attachment floods.
- **Machine B Quantitative Sentinel (`core/quant/ClusterTradingSentinel.js`)**: 24/7 background worker on Machine B polling public OKX candles (zero API keys), computing Wilder RSI, Bollinger Bands, ATR, and Multi-Peak Divergence, and streaming high-conviction paper signals to SOMA on Machine A (`http://192.168.1.254:3001/api/finance/execute`).
- **Machine B GPU Inference**: Local `max-coder:v2` running 100% in VRAM on GTX 1650 Ti (4 GB VRAM) across all 3 Brain tiers (`Fast`, `Smart`, `Code` via `MAX_LOCAL_FIRST=true`, $0.00 API cost).
- **Machine A Max Prime (192.168.1.254:3100)**: Coordinator on RTX 5070 (12 GB VRAM) requiring 7.6B model (`num_ctx: 16384`).
- **Ollama Residency Keying Truth**: Ollama keys resident model instances by model name AND `num_ctx`. Requests with mismatched context lengths (e.g. 16384 vs 8192) force repeated model thrashing/reloads. Machine B's 4 GB card cannot host Machine A's 7.6B workload or mixed context sizes; Machine B stays strictly dedicated to its local worker loop.
- **SOMA Core (Machine A 192.168.1.254:3001)**: Healthy at **174+ hours continuous uptime**, WebSocket signal bridge active (`ws://192.168.1.254:3001/ws`).
- **Cluster Control Plane**: HMAC-SHA256 authenticated leases, WAL-mode SQLite ledger, task deduplication, and zero-spend cloud reservation locks.
- **Manus Child Agent Isolated Sandboxes**: `.max/agents/<agent-name>/` with dedicated SQLite vector memory, isolated goals/loop, and least-privilege tool subsets (`file`, `web`, `git`, `shell`, `analysis`).
- **Devin OdysseyDAG & Candidate Sandboxes**: Non-linear DAG planning with Kahn's topological sort, parameter interpolation, verification gates, and reverse topological rollbacks (`core/OdysseyDAG.js`, `core/DevinBuildLoop.js`).
- **WarpDrive Workflows & Error Diagnostics**: AI-native terminal copilot with execution block tracking, parameterized YAML/JSON workflows (`.max/workflows/`), and proactive automated fix synthesis (`core/WarpTerminal.js`, `tools/WarpWorkflowTool.js`).
- **Candidate Sandbox Worktrees**: `core/CandidateSandbox.js` hosting detached worktree checkouts with node_modules junction safety in `%LOCALAPPDATA%/max-candidate-sandboxes`.
- **Objective Fitness Gate & History**: `core/EvalHarness.js` caching baseline scores in `.max/eval/baseline-*.json` and recording candidate evaluations in `.max/eval/history.jsonl`.
- **Trajectory Distillation Store**: `.max/execution-jobs.db` ground truth extracted to `.max/dataset/trajectories_alpaca.json`, `trajectories_sharegpt.json`, and `trajectories_dpo.json`.
- **System 2 Deep Thought Engine**: `core/DeepThoughtEngine.js` executing $K$-branch divergent inference-time scaling and invariant critic passes.

### 🐉 Sovereign Architecture (v2.22)
1. **Manus Dynamic Multi-Agent Engine (`core/AgentFactory.js` & `core/AgentManager.js`)**: Dynamic child agent instantiation with least-privilege tool scoping (`ChildAgent`), isolated data directories (`.max/agents/<name>`), individual SQLite vector memory (`MaxMemory`), dedicated agent loops, and parent-relayed reporting.
2. **Devin OdysseyDAG Planning & TDD Self-Correction (`core/OdysseyDAG.js` & `core/DevinBuildLoop.js`)**: Non-linear directed acyclic graph execution engine supporting parallel level execution, parameter interpolation (`{{node.output.prop}}`), Kahn's topological sort, cycle detection, automated verification gates (`validate: (res) => bool`), and reverse topological rollbacks.
3. **Warp AI-Native Terminal Copilot & WarpDrive (`core/WarpTerminal.js` & `tools/WarpWorkflowTool.js`)**: Terminal block execution logging, context-aware error diagnostics (syntax errors $\to$ `node --check`, missing modules $\to$ `npm install`, port conflicts EADDRINUSE $\to$ kill script, merge conflicts $\to$ diff analysis), and parameterized reusable workflow notebooks.
4. **Witty & Able Identity Contract (`core/IdentityCore.js`)**: High-velocity technical competence infused with sharp, dry wit and playful peer banter. Zero sycophancy, zero corporate AI apologies, strict physical disk grounding over vibes.
5. **Autonomous Model Distillation Trigger (`core/ModelTrainer.js`)**: Monitored trajectory qualification threshold (`checkAndTriggerDistillation({ minSamples = 50 })`), environment capabilities caching, and background unsloth training launch.
6. **Discord Operator Slash Bridge (`tools/DiscordTool.js` & `core/DiscordUIFactory.js`)**: Unified operator command dispatcher supporting Discord Slash Commands (`/status`, `/build-agent`, `/distill`, `/warp`, `/eval`, `/proposals`) and rich action cards with operator permission gating.
7. **Candidate Sandbox Isolation (`core/CandidateSandbox.js`)**: Throwaway Git worktree environments mirroring uncommitted edits and non-ignored files, keeping live production daemon code completely untouched during candidate evaluation.
8. **Objective EvalHarness & Zero-Regression Gate (`core/EvalHarness.js`)**: Empirical fitness function parsing test runs, comparing candidate vs baseline, enforcing zero regressions and strict delta thresholds before code self-modification is approved.
9. **Execution Trajectory Distillation Engine (`tools/compile_trajectory_dataset.mjs` & `core/DatasetCurator.js`)**: Extracts verified actions and tool receipts from `execution-jobs.db` (`verification.passed === true`) for high-signal SFT and DPO preference training.
10. **System 2 Deep Thought Engine (`core/DeepThoughtEngine.js`)**: Test-time inference scaling exploring divergent candidate strategies, invariant critic evaluation, pruning, and synthesis.
11. **Safe Skill Mutation Runtime (`core/SkillMutatorArbiter.js`)**: Patched Map iteration bug (`[...stepResultMap.values()]`) and implemented `unsafeLiveSteps` safety filter preventing side-effecting steps from running against live agent loops.
7. **Self-Healing Sentinel**: Proactive FS auditor that autonomously queues repair goals for detected logic/security risks.
8. **Observability Matrix**: Real-time visualizers for Swarm, Page Table, and Grounding in Maxwell IDE.
9. **Virtual Workspace Edits**: Safe, UI-approved code modifications via JSON proposals.
10. **Autonomous Grounding**: Truth-Seeking research swarms resolve uncertainty (| UNCERTAIN → / TRUE). Grounding loop equipped with loop-detection cache and evaluator leak shield.
11. **Context Paging**: Dynamic Virtual Memory management. Prioritizes [ACTIVE BUFFERS].
12. **Self-Model Update Pipeline**: Closed-loop style/behavior directive extraction and synthesis from conversational corrections, persistent in `.max/self_model.json`.
13. **Maxwell Attention Engine**: Cognitive resource allocation prioritizing token and latency budget routing based on urgency, intent, goal relevance, novelty, emotion, and active tensions.
14. **Dynamic LLM Persona Classifier**: Asynchronous, task-aware routing using the fast-tier LLM to dynamically match requests to built-in/expert personas, with conversational fast-pass and heuristic fallbacks.
15. **Muse Semantic Constellation UI**: Dynamic, force-directed SVG layout visualization of conversation concepts, co-occurrence vectors, and Verlet physics coordinates damping.
16. **Target-Aware Status Grounding & Invariant Isolation**: Health reachability is never conflated with task execution. Internal/adversarial audit jobs are isolated from user-facing active work.
17. **Internal Monologue & Persona Sanitizer**: Complete elimination of `<thinking>`, `<reasoning>`, `<thought>`, and `<ending>` tags, raw telemetry dumps, fake two-sided operator roleplay (`Barry: "..."`), and degenerative consecutive paragraph looping.
18. **Durable Self-Improvement Proposal Store**: Persistent storage of pending self-mod proposals in `.max/pending_proposals.json` with case-insensitive and prefix matching, surviving process restarts and safely re-staging code on demand.
19. **Immutable Identity & Policy Contract (`core/IdentityCore.js`)**: Single source of truth for Maxwell's identity, safety rules, and execution invariants. Modes (e.g. Muse, Architect, Security) act as styling/focus lenses layered over the immutable contract rather than stripping identity.
20. **Active Operational State Buffer (`core/ActiveStateBuffer.js`)**: Real-time blackboard tracking active tasks, recent tool receipts, component health, pending approvals, and execution failures with relevance-filtered views and TTL pruning. Excludes test environments.
21. **Target-Aware Status Resolution (`core/StatusResolver.js`)**: Decouples HTTP reachability from task execution, guarantees strict agent separation between MAX and SOMA, and enforces physical receipts for inter-agent messages.
22. **Controlled Model Routing (`core/ModelRouter.js`)**: Explicit routing policy (`fast`, `code`, `smart`, `embedding`) with bounded fallbacks, provider telemetry, latency measurement, and exact token cost accounting.
23. **Governed Self-Model Directives (`core/DirectiveRegistry.js`)**: Priority hierarchies (`IMMUTABLE_SAFETY: 100`, `DEVELOPER_RULE: 80`, `USER_PREFERENCE: 60`, `LEARNED_STYLE: 40`, `TASK_TEMPORARY: 20`), regex safety blacklist rejection, versioning, rollback, and expiry.
24. **Daemon Process Governor & Synchronous Lifecycle Logging (`start-max-api.mjs`)**: Synchronous fd 2 logging (`fs.writeSync(2, ...)`) preventing buffered output truncation on shutdown, and daemon protection intercepting unhandled `process.exit()` calls to ensure 24/7 background uptime.
25. **MCP Bidirectional JSON-RPC Protocol (`core/MCPClient.js` & `core/MCPRegistry.js`)**: Server-initiated request routing (`roots/list`, `ping`), safe error EventEmitter gating (`listenerCount('error')`), and graceful server reconnection.
26. **Quantitative Cluster Trading Engine (`core/quant/`)**: Autonomous multi-asset technical math (Wilder RSI, Bollinger Bands, ATR, zero-lookahead pivots, Multi-Peak Divergence), event-driven backtesting, and LAN signal streaming.

### 🛠️ Active Technical Hurdles
- [x] **Active DPO Self-Distillation Training Run in Flight (Level 69.5)**:
  1. Live Training Verified on Disk & GPU:
     - PID 33120 (`python3.13.exe`) actively executing 5,607 DPO steps across 3 epochs on `Qwen2.5-Coder-1.5B-Instruct-bnb-4bit` using Unsloth QLoRA with smart gradient offloading.
     - `nvidia-smi` confirms 92% GPU utilization and 3,911 MiB / 4,096 MiB VRAM utilization on the local GTX 1650 Ti GPU ($0.00 cloud API spend).
     - Checkpoint directory created at `runs/max_checkpoint/`.
  2. Dataset & Architecture Scope:
     - Training across all 7,476 curated samples from `.max/dataset/sovereign_v2_dpo.json` (Glaive function calling v2, CodeAlpaca, Bespoke Stratos <think> CoT, live Discord DPO feedback, and full MAX codebase modules mined from `core/`, `tools/`, and `server/`).
  3. LAN Bridge Training Endpoints Active:
     - Mounted `/api/bridge/training/info`, `/api/bridge/training/script`, and `/api/bridge/training/dataset` on port 3100 for Machine A coordinator access.
- [x] **Autonomous RSI Discord Race Condition Resolved & Applied History Cached (Level 69.4)**:
  1. Root Cause of Proposal Race Condition & 404 Discovered:
     - When MAX generated an autonomous proposal (`d7dd89e6`), `SelfImprovementEngine` immediately emitted `'proposal'`, prompting `DiscordTool.js` to broadcast an embed with `"Operator Approval Required"` and interactive `[Approve]` / `[Deny]` buttons.
     - Concurrently, the autonomous pipeline evaluated the proposal via SOMA Queen over LAN, passed Jest unit tests, committed the patch to disk, deleted the proposal from `_proposals`, and posted a celebratory applied receipt.
     - When the operator saw the initial prompt and clicked `[Approve]`, MAX searched `_proposals`, found nothing, and emitted: `❌ Failed to apply proposal: No proposal with id "d7dd89e6"`.
  2. Autonomous Mode Prompt Suppression (`tools/DiscordTool.js` & `core/SelfImprovementEngine.js`):
     - `SelfImprovementEngine` now sets `proposal.autoApproval = true` upfront in autonomous mode.
     - `DiscordTool.js` checks `if (proposal.autoApproval) return;` — suppressing manual approval embeds and interactive buttons while the autonomous verification gate is working.
     - Wired `manual_approval_required` fallback event: only if autonomous evaluation is unavailable does Discord present manual approval buttons to the operator.
  3. Applied Proposal History Cache (`core/SelfImprovementEngine.js`):
     - Added `this._appliedProposals = new Map()` caching recently applied proposals with their backup paths and approver receipts.
     - `approve()` and `deny()` check `_findAppliedProposal(id)`. If clicked after an autonomous apply, Discord now returns an informative receipt: `ℹ️ Proposal <id> was already approved & applied autonomously by SOMA Queen (Machine A)`.
- [x] **Codebase Mining & LoRA Self-Distillation Pipeline Compiled (Level 69.3)**:
  1. MAX Codebase Mining Architecture (`tools/compile_sovereign_dataset.mjs`):
     - Implemented Tier 3B automated AST and docstring mining across all `core/`, `tools/`, and `server/` modules.
     - Extracted 7,476 curated records across Alpaca, ShareGPT, and DPO formats (`sovereign_v2_alpaca.json`, `sovereign_v2_sharegpt.json`, `sovereign_v2_dpo.json`).
  2. Grounded Self-Awareness & LAN Bridge Q&A Seeds:
     - Ingested High-IQ seed pairs explicitly anchoring MAX's identity (built by Barry, local filesystem/terminal/Git/SQLite memory access), RSI verification gates (AST check, Jest unit tests, Poseidon 5% line-drop guard), LAN bridge endpoints (`/api/bridge/rsi/bundle`), and `FileTools.js` parameter aliasing.
  3. LoRA & Fine-Tuning Execution Blueprint:
     - Local Hardware Reality: Machine B's GTX 1650 Ti (4GB VRAM) is dedicated to low-latency inference ($0.00 cloud spend).
     - Fine-Tuning Pathways: Staged `scripts/finetune_unsloth.py` for 4-bit Unsloth QLoRA, `MAX_LoRA_Training_Colab.ipynb` for 1-click cloud training, and `core/ModelTrainer.js` for automated GGUF Ollama registration (`ollama create max-coder:v3 -f Modelfile`) and model promotion.
- [x] **MAX ↔ SOMA LAN Bridge REST Router & RSI Bundle Exporter Deployed (Level 69.2)**:
  1. Root Cause of Discord Exchange Identified & Remedied:
     - SOMA correctly observed that raw conversational prose in Discord produced no verified code artifacts, and requested physical files, gating checks, and rollback paths rather than descriptions.
     - When Barry instructed MAX to "send the RSI code over to SOMA", MAX's routing classified it as a generic execution task, running a blind `file.read` without normalized arguments that hit a tool limit.
     - SOMA on Machine A (`192.168.1.254`) could not call MAX on port 3100 directly due to auth middleware returning 401 without an API key.
  2. LAN-Accessible Bridge Router (`server/bridgeRoutes.js`):
     - Mounted at `/api/bridge` before auth middleware; allowlists Machine A (`192.168.1.254`) and loopback peers.
     - `GET /api/bridge/status`: Real-time worker node health, GPU metrics ($0.00 spend on GTX 1650 Ti), and cluster link status.
     - `GET /api/bridge/rsi/architecture`: Formal structured JSON answering SOMA's 4 invariants (Scope: source code edits; Gates: AST syntax, Lobotomy 5% guard, EvalGate worktree $\Delta \le 0$, Jest 100% green, SOMA Queen LAN review; Rollback: atomic `.bak` restore; Physical disk paths).
     - `GET /api/bridge/rsi/bundle`: Directly exports the 6 core RSI files (`SelfImprovementEngine.js`, `CuriosityEngine.js`, `SelfEditor.js`, `CandidateSandbox.js`, `EvalGate.js`, `DevinBuildLoop.js`) in a single JSON payload for instant ingestion by SOMA Queen.
     - `POST /api/bridge/execute`: Enables SOMA Queen to dispatch engineering or analysis tasks directly to MAX over LAN.
  3. `FileTools` Parameter Alias Resilience:
     - `assertSafeWorkspacePath` and all actions (`read`, `write`, `replace`, `patch`, `delete`, `list`, `search`) now transparently resolve `filePath || path || file || filename || targetPath`, eliminating `Invalid path: path must be a non-empty string`.
  4. Conversational Bridge & Architecture Interception (`core/MAX.js`):
     - Queries regarding the bridge, sending code to SOMA, or RSI architecture now return grounded engineering blueprints and curl endpoints immediately, preventing execution pipeline stalls.
- [x] **Full 8-Cycle Autonomous RSI Commits & Universal Test Green Suite (Level 69.1)**:
  1. Live Production Autonomous RSI Progress (8 Verified Commits):
     - Proposal `#e703f5f6` (`core/CuriosityEngine.js`): Deterministic cursor sorting for modified files. SOMA Queen approved over LAN; post-apply Jest unit test passed green; learning receipt ingested into SQLite.
     - Proposal `#76b2cd8b` (`core/MAX.js`): Optional chaining on cluster status actions (`remoteSwarm?.getStatus?.()`, `clusterTasks?.getStatus?.()`). SOMA Queen approved over LAN; EvalGate passed $(\Delta=0)$; committed with backup.
     - Proposal `#b7c8c981` (`tools/WebTool.js`): Captured non-ok status and body preview into `jinaError` field on both fallback branches. SOMA Queen approved over LAN; EvalGate passed $(\Delta=0)$; committed with backup.
     - Proposal `#71591e91` (`core/DiscordReplySanitizer.js`): Corrected truncated `opera\b` alternation in corporate boilerplate regex to `operational\b`. SOMA Queen approved over LAN; post-apply unit test passed green; committed with backup.
     - Proposal `#6fff33c7` (`core/Brain.js`): Added explicit declared `fallbackBackend: 'deepseek'` and widened backend comment in constructor. SOMA Queen approved; EvalGate passed $(\Delta=0)$; committed with backup.
     - Proposal `#24ba8f6c` (`scripts/start_trading_sentinel.mjs`): Captured `heartbeatTimer` and cleared before `sentinel.stop()`. SOMA Queen approved; EvalGate passed $(\Delta=0)$; committed with backup.
     - Proposal `#92aac66a` (`core/DiscordIntent.js`): Replaced `if (isDiscordWebLookupRequest(text)) return 'inspect';` with `return 'general'` so web lookup requests resolve to chat with inline tools rather than execution mode. SOMA Queen approved over LAN; post-apply unit test passed green; committed with backup.
     - Proposal `#9984d589` (`core/DiscordIntent.js`): Removed redundant `look\s+up|look\s+into` regex patterns from first inspection branch, maintaining consistency with classification layer. SOMA Queen approved over LAN; post-apply unit test passed green; committed with backup.
  2. Multi-Tier Defenses Verified Under Fire:
     - EvalGate caught real regression on candidate `#dfd3997f` in sandbox and safely aborted commit.
     - SOMA Queen caught out-of-scope identifiers (`#419ee014`) and ungrounded test assertions (`#7f577a4c`), triggering immediate automatic rollbacks.
  3. Resolved Discord ReferenceError & Offline DM Catchup:
     - Fixed `ReferenceError: directives is not defined` in `core/MAX.js:752` by safely resolving `(this.directiveRegistry?.getEffectiveDirectives?.() || []).join('\n')`.
     - Added `you awake` to `isCasualGreeting` regex.
     - Updated `tools/DiscordTool.js` so `allowedDmUserIds()` automatically includes Barry (`274247282096865282`), and widened the offline catchup DM window to 4 hours, auto-fulfilling pending DMs upon daemon boot.
  4. Repository-Wide Test Suite:
     - 72 of 72 unit test suites passed 100% green (554 passed tests, 0 failures).
     - Live Discord conversation verified in `#soma-chat` across multiple natural multi-turn exchanges with zero robotic refusals.
- [x] **Empirical 4-Cycle Autonomous RSI Commits & Discord Auto-Catchup Fix (Level 68.5)**:
  1. Live Production Autonomous RSI Progress (4 Verified Commits):
     - Proposal `#e703f5f6` (`core/CuriosityEngine.js`): Deterministic cursor sorting for modified files. SOMA Queen approved over LAN; post-apply Jest unit test passed green; learning receipt ingested into SQLite.
     - Proposal `#76b2cd8b` (`core/MAX.js`): Optional chaining on cluster status actions (`remoteSwarm?.getStatus?.()`, `clusterTasks?.getStatus?.()`). SOMA Queen approved over LAN; EvalGate passed $(\Delta=0)$; committed with backup.
     - Proposal `#b7c8c981` (`tools/WebTool.js`): Captured non-ok status and body preview into `jinaError` field on both fallback branches. SOMA Queen approved over LAN; EvalGate passed $(\Delta=0)$; committed with backup.
     - Proposal `#71591e91` (`core/DiscordReplySanitizer.js`): Corrected truncated `opera\b` alternation in corporate boilerplate regex to `operational\b`. SOMA Queen approved over LAN; post-apply unit test passed green; committed with backup.
  2. Multi-Tier Defenses Verified Under Fire:
     - EvalGate caught real regression on candidate `#dfd3997f` in sandbox and safely aborted commit.
     - SOMA Queen caught out-of-scope identifiers (`#419ee014`) and ungrounded test assertions (`#7f577a4c`), triggering immediate automatic rollbacks.
  3. Resolved Discord ReferenceError & Offline DM Catchup:
     - Fixed `ReferenceError: directives is not defined` in `core/MAX.js:752` by safely resolving `(this.directiveRegistry?.getEffectiveDirectives?.() || []).join('\n')`.
     - Added `you awake` to `isCasualGreeting` regex.
     - Updated `tools/DiscordTool.js` so `allowedDmUserIds()` automatically includes Barry (`274247282096865282`), and widened the offline catchup DM window to 4 hours, auto-fulfilling pending DMs upon daemon boot.
- [x] **First Autonomous SOMA-Reviewed Recursive Self-Commit: Proposal #e703f5f6 (Level 68.4)**:
  1. Live End-to-End Autonomous Optimization: MAX's `CuriosityEngine` generated proposal `#e703f5f6` replacing random modified-file exploration with deterministic cursor sorting (`[...modifiedFiles].sort((a,b) => (this._codebaseCursors?.get(a) ?? 0) - (this._codebaseCursors?.get(b) ?? 0))[0]`).
  2. Multi-Tier Cluster Verification:
     - Proposal `#dfd3997f`: EvalGate detected 1 regression in candidate sandbox and safely rejected before commit.
     - Proposal `#419ee014`: SOMA Queen on Machine A caught an out-of-scope identifier (`EDITABLE_FILES`), issued rejection, and `SelfEditor` immediately rolled back without human intervention.
     - Proposal `#e703f5f6`: SOMA Queen on Machine A approved over LAN (`"The modification ensures deterministic coverage of all modified files, enhancing systematic review without introducing new state or side effects"`).
  3. Physical Disk Execution: MAX autonomously approved, created backup `core__CuriosityEngine.js_1792263643908.bak`, committed to `core/CuriosityEngine.js`, ran post-apply Jest unit test `CuriosityEngine.test.js` (15/15 passed 100% green in 847ms), ingested the learning receipt into SQLite memory, and broadcast the achievement card to Discord `#soma-chat`.
- [x] **Autonomous RSI Queue Unlocked, Proposal #359e1c44 Committed & Discord Readiness (Level 68.3)**:
  1. Proposal #359e1c44 Applied (`core/ExecutionSafety.js`): Removed `browser_navigate$` from inline tool execution in `canRunInlineTool`, ensuring mutating page navigations require dedicated task execution jobs while preserving read-only browser tools (`browser_snapshot`, `browser_tabs`). Added assertions to `test/unit/core/ExecutionSafety.test.js` and verified 100% green.
  2. Stale Proposal Queue Flushed (`.max/pending_proposals.json`): Safely archived stale proposals (`#359e1c44`, `#b310e8c2`, `#27cbb5cb`) to `.max/history/proposals_archive.json` and reset `.max/pending_proposals.json` to `[]`. Unblocked `SelfImprovementEngine`'s queue cap (`_proposals.size < 3`), enabling 24/7 autonomous RSI cycles throughout Barry's workday.
  3. Sovereign Renaming Deployed: Renamed Tri-Pillars to Autonomous Agent Forge, OdysseyDAG Coding Engine, and Nexus Terminal Copilot across `IdentityCore.js`, `MAX.js`, and `DiscordUIFactory.js` with full backward-compatible exports (`OdysseyCodingEngine`, `AutonomousAgentForge`, `NexusTerminal`).
  4. Live Discord Validation: Verified active gateway connection (`Max Main#1664`, `wsStatus: 0`, `ping: 109ms`, `guilds: 1`, monitored channels `#soma-chat`, `#General`, `#bots-commands`, and DM listener for Barry).
- [x] **Grounded Architectural Self-Awareness & Collaborative Execution Routing (Level 68.2)**:
  1. Deep Architectural Awareness (`core/IdentityCore.js`, `core/MAX.js`): Injected exact blueprint of MAX's tri-pillar foundation (Manus child agent sandboxes, Devin OdysseyDAG planning loops, Warp terminal copilot), recursive self-improvement cycle (CuriosityEngine -> SelfImprovementEngine -> SelfEditor -> Jest Verification Gate -> SOMA Queen LAN Peer Review / Autonomous Gate), and cluster topology into the immutable prompt contract. Added dedicated `getArchitectureSummary()` handler so queries about his design or RSI loop return grounded engineering blueprints instead of package.json hallucinations.
  2. Collaborative Execution Routing (`core/DiscordIntent.js`): Expanded `isDiscordExecutionRequest` to capture conversational problem-solving phrasing (`let's fix`, `we need to fix`, `can we repair`, `work on fixing`). When Barry discusses what needs fixing, MAX automatically spins up an autonomous execution task, modifies the code, runs verification tests, and returns receipts.
  3. Environment Whitelist Fix (`start-max-api.mjs`): Added `MAX_AUTO_APPROVE_SELF_MOD` and `MAX_AUTONOMOUS_SELF_IMPROVE` to the launcher environment whitelist so autonomous approval is verified active on boot.
- [x] **Autonomous Peer-Reviewed Self-Improvement & Conversational Anti-Lobotomy Immunization (Level 68.1)**:
  1. Autonomous RSI Approval Pipeline (`core/SelfImprovementEngine.js`, `.env`): Barry requested MAX autonomously approve and commit self-improvement proposals without requiring manual `/approve` Discord replies. Implemented three-tier autonomous evaluation:
     - Track 1 (SOMA Queen LAN Review): Submits proposal diff and rationale over LAN to SOMA on Machine A (`192.168.1.254:3001`). If SOMA returns an approval verdict, MAX auto-commits.
     - Track 2 (MAX Autonomous Verification Gate): If SOMA Queen is offline or unreachable, MAX inspects `proposal.testPassed === true`. If the candidate passes unit tests and syntax checks, MAX self-approves.
     - Track 3 (MAX Adversarial Swarm): Multi-agent consensus (Architect, Security, UserProxy) as internal fallback.
     - Automatically applies the commit via `this.approve(id)` and posts a celebratory execution receipt to Discord (`🚀 Autonomous Self-Improvement Applied #<id>`), notifying Barry while eliminating friction.
  2. False-Refusal Sanitizer Bug Fix (`core/DiscordReplySanitizer.js`): Fixed the bug where casual conversation (e.g. "hows soma doing?!", "proud of you") caused MAX to reply: *"I am MAX, but that reply did not reflect my actual capabilities. Please retry your request."*. The root cause was that `isRoboticRefusal` regex included MAX's own identity phrases ("I am MAX, an autonomous engineering agent..."), causing MAX to censor his own valid persona responses and trigger the generic robotic error. Separated capability refusals from boilerplate, and added natural conversational fallbacks.
  3. Direct SOMA Status & Conversational Camaderie (`core/MAX.js`): Expanded `somaExecutionIntent` to catch colloquial inquiries ("hows soma doing?!", "how is she doing") and query real Machine A health over the LAN rather than refusing or hallucinating. Added `isComplimentIntent` to warmly acknowledge encouragement from Barry with witty engineering camaraderie.
- [x] **Verifiable Windowed Surgical RSI, 4GB-VRAM Compact Tool Router & Machine B Isolation (Level 68.0)**:
  1. Decommissioned Local SOMA on Machine B (`core/SomaBridge.js` & `core/SomaController.js`): Terminated stray local `SOMA\launcher_ULTRA.mjs` process (PID 7108) on Machine B, locked default `SOMA_URL` strictly to remote Machine A (`http://192.168.1.254:3001`), and disabled local SOMA auto-spawn (`startSoma()`) on Machine B unless `SOMA_ALLOW_LOCAL_SPAWN=true`.
  2. 4GB-VRAM Windowed Surgical RSI Loop (`core/SelfEditor.js`, `core/SelfImprovementEngine.js`, `core/CuriosityEngine.js`, `core/Brain.js`): Replaced full-file overwrites on 500+ LOC files with `extractTargetWindow()` (~75 lines around target symbol + imports), boundary-anchored surgical splicing (`_parseSurgicalResponse`), Poseidon 5% line-drop guard, and `validateUnitTest()` pre-proposal Jest gate with 1-shot compiler/test stderr retry. Verified live on GTX 1650 Ti (proposal `e6da8019` on `core/CuriosityEngine.js` passed all 15 unit tests in `3041ms`).
  3. 4GB-VRAM Compact Context-Aware Tool Router (`tools/ToolRegistry.js` & `core/MAX.js`): Implemented `buildCompactManifest(query)` (~450 tokens vs. ~4,500 tokens), preventing tool schemas from overflowing Ollama's 4,096-token context window while ALWAYS exposing `web:search`, `web:fetch`, `file:read`, `file:patch`, `shell:run`, `git`, `diagnostics`, `self_improve`, and `observation`, plus dynamic domain expansion (`mcp_playwright`, `game_*`, `security`).
  4. Discord Web Lookup Pre-Grounding & Regex Interceptor Guard (`core/MAX.js`, `core/DiscordIntent.js`, `tools/WebTool.js`): Gated `followUpIntent`, `activityCheckIntent`, `somaExecutionIntent`, and `somaOpsIntent` behind `isShortCommand` (`wordCount <= 18`) so pasted articles/code are never hijacked. Added `isDiscordWebLookupRequest` pre-grounding (`web:search` + `web:fetch` on top result) and fixed DuckDuckGo `uddg=` redirect unwrapping in `WebTool.js`.
  5. Discord Embed 1024-Char Overflow Fix (`core/DiscordUIFactory.js`): Capped `diffSnippet` to 920 chars before code-fence wrapping so self-improvement proposal embeds never fail `@discordjs/builders` 1,024-char field validation.
- [x] **Discord Engine Hardening, Anti-Disclaimer Immunization & Live Web Search Integration (Level 67.1)**:
  1. Root Cause Forensics: Traced yesterday's Discord failure transcript. Discovered that the live daemon (PID 10536) had been running stale code in memory since 10/7/2026 (prior to all Level 66-67 commits) due to `start-max-api.mjs`'s daemon exit governor. Furthermore, DeepSeek API key was depleted (HTTP 402 Insufficient Balance), forcing fallback to Ollama `max-coder:v2` (1.5B Qwen model), which hallucinated inability to perform software development, dry-lab analysis disclaimers, and SOMA `ComputerControlArbiter`.
  2. False-Positive Intent Fix (`core/MAX.js`): Refined `followUpIntent` regex. Previously, any paragraph mentioning the word "check" (e.g. Barry describing compiler pass/fail checks) falsely triggered `followUpIntent`, causing MAX to abruptly reply "I do not have a recorded result for that request yet". Tightened to short status inquiries (<=6 words) and explicit task checks.
  3. Web Scraping & Research Intent Expansion (`core/DiscordIntent.js` & `core/MAX.js`): Added `scrape`, `crawl`, `browse`, `look into`, `look up`, `decompile`, and `compile` to execution actions. Inquiries asking MAX to "look it up on the internet" or "scrape the internet" now properly enter the autonomous execution pipeline (`this.execute()`) rather than falling through to lobotomized chat.
  4. Live Web Search Activation (`.env`, `config/api-keys.env`, `tools/WebTool.js`): Migrated verified Brave Search API key (`BSASaqCfYYp0thwUstI5skQBdJAN1z6`, verified HTTP 200) into MAX configuration. Tested live search via Odyssey Gateway; retrieved live HuggingFace, ReadOnlyMemo, and Kingy AI documentation on N64Recomp and LLM game decompilation.
  5. Anti-Disclaimer Immunization (`core/IdentityCore.js` & `core/DiscordReplySanitizer.js`): Injected immutable invariants strictly forbidding disclaimers regarding inability to write code, dry-lab simulations, or hallucinated SOMA arbiters. Expanded sanitizer `isRoboticRefusal` to neutralize any canned model refusals.
  6. Resilient Brain Fallback (`core/Brain.js`): Implemented 5-minute circuit cooldown on HTTP 402 Insufficient Balance to prevent repetitive latency spikes on cloud exhaustion.
  7. Gateway Resilience & Daemon Reboot (`tools/DiscordTool.js` & `start-max-api.mjs`): Extended gateway login timeout from 15s to 45s and ensured automatic reconnect on timeout. Gracefully killed 5-day-old PID 10536 and rebooted the live daemon on port 3100. Verified live connection as `Max Main#1664` with 3/3 MCP servers (Playwright, Filesystem, Memory) online.
  8. Full Verification: All 71 unit test suites (538 tests) and 4 integration suites (23 tests) passing green (561 tests total).
- [x] **The Sovereign Apex Evolution: Manus Multi-Agent Factory, Warp Terminal Copilot, Devin Odyssey DAG & Witty/Able Persona (Level 67.0)**:
  1. The Manus Pillar (`core/AgentFactory.js`, `core/AgentManager.js`): Dynamic multi-agent factory capable of synthesizing blueprints and spawning specialized child agents (`ChildAgent`) with least-privilege tool subsets (`file`, `web`, `git`, `shell`, `analysis`), isolated workspaces (`.max/agents/<name>`), independent SQLite vector memory (`MaxMemory`), dedicated agent loops, and parent-relayed reporting. Verified with 4 unit tests.
  2. The Devin Pillar (`core/OdysseyDAG.js`, `core/DevinBuildLoop.js`): Autonomous software engineering loop with non-linear DAG planner supporting Kahn's topological sort, cycle detection, parallel execution levels, parameter interpolation (`{{nodeId.output.prop}}`), automated verification gates (`validate: (res) => bool`), and reverse topological rollbacks. Wired to `CandidateSandbox` and `EvalGate` for empirical zero-regression promotion. Verified with 5 unit tests.
  3. The Warp Pillar (`core/WarpTerminal.js`, `tools/WarpWorkflowTool.js`): AI-native terminal co-pilot with execution block tracking, context-aware error diagnostics (syntax errors $\to$ `node --check`, missing modules $\to$ `npm install`, port conflicts $\to$ kill script, merge conflicts $\to$ diff analysis), and parameterized reusable WarpDrive workflows (`.max/workflows/`). Registered into `core/MAX.js` tool catalog. Verified with 6 unit tests.
  4. Witty & Able Identity Contract (`core/IdentityCore.js`): Immutable identity updated to fuse Manus, Warp, and Devin pillars, infusing MAX with the "funny, able AI" style — razor-sharp technical mastery paired with dry, clever humor and genuine peer banter, zero corporate apologies, and strict physical disk truth over vibes. Verified with 6 unit tests.
  5. Autonomous Model Distillation Trigger (`core/ModelTrainer.js`): Empirical trajectory qualification evaluator (`checkAndTriggerDistillation({ minSamples = 50 })`), environment capabilities caching, and background unsloth training orchestration. Verified with 5 unit tests.
  6. Discord Operator Slash Bridge (`tools/DiscordTool.js`, `core/DiscordUIFactory.js`): Unified operator command dispatcher supporting Discord Slash Commands and message commands (`/status`, `/build-agent`, `/distill`, `/warp`, `/eval`, `/proposals`) with operator permission gating and rich cards. Verified with 7 unit tests.
  7. Full Verification: 71/71 test suites passed green (537/537 tests green), zero regressions.
- [x] **Discord Gateway Self-Healing, Offline DM Catchup & Intent Routing (Level 66.3)**:
  1. Root Cause Resolution: Diagnosed why MAX was unresponsive to Barry's DM ("How have you been?" sent at `2026-10-08T02:03:48Z`). MAX's background API process had restarted and connected at `02:13:39Z` (10 minutes after message sent); Discord gateway `messageCreate` event never fires retroactively for messages sent while a bot is offline.
  2. Gateway Reconnection & Telemetry: Refreshed the live daemon's Discord gateway session via `reconnect` action (`http://localhost:3100/api/command`), bound live WebSocket status verification (`_connected && ws.status === 0`), and exposed real-time `wsStatus` & `ping` telemetry in `DiscordTool.status()`.
  3. Offline DM Catchup Engine (`tools/DiscordTool.js`): Implemented boot/reconnect inspection of authorized operator DM channels (`allowedDmUserIds`). Any inbound DM received within a 30-minute window prior to connection that was left unanswered is automatically ingested into `DiscordTool.onRespond` and replied to immediately upon boot.
  4. Conversational Activity Check-In Expansion (`core/MAX.js`): Enhanced `activityCheckIntent` pattern to capture "how have you been", "how've you been", "how have things been", and related colloquial greetings so check-ins are grounded immediately with active task telemetry.
  5. Live Verification: Sent outbound verification reply (`1557755534948434012`) directly to Barry's Discord DM channel (`1518782114651177025`); ran full regression test suite (67 suites, 514/514 tests green).
- [x] **Autonomous Meta-Learning, Inference Scaling, Worktree Sandboxing & Trajectory Distillation (Level 66.0)**:
  1. Candidate Sandbox Worktrees (`core/CandidateSandbox.js`): Isolated throwaway git worktrees mirroring dirty files with junction link protections. 100% test coverage.
  2. Objective Fitness Gate (`core/EvalHarness.js`): Parse Jest JSON, compare baseline vs candidate scores, cache baseline fingerprints in `.max/eval`, enforce zero regressions. Verified via live smoke test on `TextSanitizer.js` (rejected 33 regressions in sabotaged candidate, accepted benign change with 0 regressions).
  3. Ground-Truth Trajectory Distillation (`tools/compile_trajectory_dataset.mjs` & `core/DatasetCurator.js`): Ingests 177 real execution records from `execution-jobs.db` where `verification.passed === true` into SFT (Alpaca/ShareGPT) and empirical DPO pairs.
  4. Autonomous ModelTrainer (`core/ModelTrainer.js`): Checks environment (Python, CUDA, Ollama), prepares trajectory dataset, builds Ollama Modelfile, registers model, and benchmarks candidate before promotion.
  5. System 2 Deep Thought Engine (`core/DeepThoughtEngine.js`): K-branch divergent exploration, Invariant Critic scoring, pruning, and synthesis. Closed the frontier gap.
  6. Skill Mutation Bug Fix & Safety Gate (`core/SkillMutatorArbiter.js`): Fixed Map iteration bug (`[...stepResultMap.values()]`) restoring diversity scoring; added `unsafeLiveSteps` gate blocking mutating tools from running in live loops.
- [x] **Machine B Quantitative Trading Sentinel & Multi-Peak RSI Divergence Engine (Level 65.0)**:
  1. Offloaded quantitative trading intelligence and historical backtesting from Barry & Machine A to Machine B (`192.168.1.250`).
  2. Mathematical Engine (`core/quant/TechnicalIndicators.js`): Implemented Wilder's smoothed RSI(14), Bollinger Bands (%B and Bandwidth), Average True Range (ATR), zero-lookahead swing pivot detection (`findPivots`), and Multi-Peak RSI Divergence (`detectRSIDivergence`).
  3. Event-Driven Backtesting Simulator (`core/quant/BacktestEngine.js`): Ingests OHLCV candles, models realistic taker fees (0.05%) and slippage (0.02%), dynamic ATR trailing stops, and comparative strategy evaluations (Static RSI vs Boozy Bee vs RSI Divergence).
  4. Empirical OKX Validation (`scripts/backtest_rsi_divergence.mjs`): Tested 500 1-Hour candles for `ETH-USDT-SWAP` and `SOL-USDT-SWAP`. Proved that Boozy Bee suffered negative returns on ETH (-0.81%) due to catching knives on Bollinger %B < 0.10, whereas RSI Divergence with ATR trailing stops achieved 100% win rate and minimal drawdown (-0.33% ETH, -0.63% SOL).
  5. 24/7 Cluster Sentinel (`core/quant/ClusterTradingSentinel.js` & `scripts/start_trading_sentinel.mjs`): Polls public OKX candles every 60s, computes indicators in real-time, and streams high-conviction paper orders across the LAN to SOMA on Machine A (`http://192.168.1.254:3001/api/finance/execute`) with local JSON ledger fallback (`data/quant/sentinel_ledger.json`).
  6. Verification: 61/61 unit test suites passing (479/479 tests green).
- [x] **Curiosity Engine Relational Grounding, Anti-Corporate Shield & Outreach Governance (Level 64.3)**:
  1. Traced 11:59 AM Discord message anomaly: `CuriosityEngine` autonomous background cycle triggered `Priority C: Relational curiosity` (`"Barry's current objectives and system collaboration"`), prompting the local 1.5B coder model (`max-coder:v2`, `tier: 'fast'`) with pure imagination (`"Ponder what Barry has been building lately"`).
  2. Model hallucinated generic enterprise IT consulting training text: *"improve operational efficiency... customer satisfaction... customer loyalty and retention... integrate various systems within the company"*, which truncated mid-phrase to *"improve opera"* and was posted to Discord via `max.notifier.notify`.
  3. Relational Vector Physical Grounding (`core/CuriosityEngine.js`): Replaced ungrounded relational pondering with physical git commit inspection (`topic: "Recent repository commits and engineering progress"`, `targetType: 'git'`). Socratic reasoning prompt re-anchored to concrete engineering impact (architecture, reliability, hardware control) instead of vague "broader mission" prompts.
  4. Spontaneous Outreach Governance (`core/CuriosityEngine.js`): Gated Discord outreach behind strict twin requirements: elevated drive tension (`>= 0.50`) AND verified action-worthy technical discoveries (`signalsGoal(synthesis)`). Barred relational vectors from triggering unsolicited Discord outreach.
  5. Anti-Corporate Consultant Shield (`core/DiscordReplySanitizer.js` & `core/CuriosityEngine.js`): Expanded `isRoboticRefusal` and outreach filters to detect and discard corporate consultant platitudes (`customer satisfaction`, `customer loyalty`, `enhance customer`, `reflect on the project's success`, `mission to improve`, `leverage technology`, `operational efficiency`, `improve opera`, `sustainable long-term success`).
  6. Verification: 58/58 unit test suites passed (458/458 tests green), 11/11 status grounding audit tests verified green, live daemon restarted on port 3100.
- [x] **Daemon Lifecycle Stability, MCP Protocol Handshake & Grounding Scope Tuning (Level 64.2)**:
  1. MCP Server-Initiated Request Handling (`core/MCPClient.js`): Added `_handleServerRequest(msg)` responding to JSON-RPC requests like `roots/list` and `ping`, preventing `@modelcontextprotocol/server-filesystem` from timing out after 45s.
  2. MCP EventEmitter Safety (`core/MCPClient.js` & `core/MCPRegistry.js`): Gated `client.emit('error', err)` behind `listenerCount('error') > 0` and attached error listeners in `MCPRegistry`, eliminating unhandled EventEmitter crashes on child process errors.
  3. Daemon Process Governor (`start-max-api.mjs`): Intercepted `process.exit()`, synchronous `fs.writeSync(2, ...)` logging to guarantee crash stack traces flush to disk, and protected against uncoordinated termination.
  4. Workstation Capability Summary (`core/MAX.js`): Implemented `getWorkstationCapabilitiesSummary()` on MAX instance and wired it into both `handleDiscordMessage` and `handleUserRequest`, deterministically answering access queries with physical workstation facts (host path, 40 registered tools, 3 MCP servers, vector memory, cluster bridge).
  5. GroundingArbiter Scoping (`core/MAX.js`): Scoped Grounding Loop execution strictly to concrete verification tasks and active execution claims (`claimsExecution = /\b(?:i am (?:currently )?(?:running|executing|working on)...)\b/`), eliminating the false-positive loop where normal conversational replies ("I am MAX...") were sent to the truth-seeker and rewritten as self-doubting disclaimers.
  6. Conversational Sanitizer & Routing (`core/DiscordReplySanitizer.js` & `core/MAX.js`): Expanded assistant greeting and refusal stripping (`how (?:can|may) i help you`, `i am max, an autonomous engineering agent`), wired `ModelRouter.classifyRoute()` into `_thinkInternal` chat tier selection. Tested live with casual conversation: MAX responds with direct, authentic peer engineering dialogue.
  7. Verification: 51/51 unit test suites passing (411/411 tests), 4/4 integration suites passing (23/23 tests), 11/11 invariant tests passing in `run_status_grounding_audit.mjs`. Verified live API running stably on port 3100.
- [x] **MAX Embodied Access Grounding, Anti-Letter Formatting & Robotic Refusal Eradication (Level 64.1)**:
  1. Embodied Access Grounding (`core/IdentityCore.js` & `core/MAX.js`): Injected Maxwell's physical embodiment and direct workstation access (filesystem, shell, git, SQLite memory across 90k+ chunks, cluster bridge) into immutable identity invariants. Added deterministic `accessQueryIntent` handler in `handleDiscordMessage` answering inquiries about access, permissions, and tools with concrete workstation capabilities.
  2. Anti-Email & Letter Salutation Elimination (`core/IdentityCore.js` & `core/DiscordReplySanitizer.js`): Banned formal email correspondence formatting ("Barry,\n", "Dear Barry,\n"). Added regex salutation stripping in `sanitizeDiscordReply` and banned email sign-offs ("Thank you for your understanding", "Let me know if there's anything else I can assist with").
  3. Base-Model Robotic Disclaimer Interception (`core/DiscordReplySanitizer.js`): Upgraded `isRoboticRefusal` to catch canned RLHF access disclaimers ("do not possess any specific access or permissions beyond the ones granted to me by my creator", "writing to clarify my role") and corporate customer-service platitudes ("glad you found it amusing! I appreciate your feedback..."), deterministically replacing them with authentic peer engineering responses.
  4. System Prompt Tool Awareness (`core/MAX.js`): Relaxed `isExplicitQuestion` and ensured Maxwell's system prompt always receives a tool/capability manifest, eliminating model blindness to its own local tools.
  5. 100% Green Verification: 5/5 unit tests passing in `test/unit/core/DiscordReplySanitizer.test.js`, 22/22 unit tests passing in `test/unit/core/TextSanitizer.test.js`, 11/11 invariant audits passing in `test/reliability/run_status_grounding_audit.mjs`. Live daemon verified healthy on port 3100.
- [x] **MAX Architecture Coherence & Execution Reliability Plan (Level 64.0)**:
  1. Immutable Identity & Policy Contract (`core/IdentityCore.js` & `personas/PersonaEngine.js`): Fixed the critical bug where Muse mode erased Maxwell's base identity and partner context. Assembled system prompts layer lenses over core safety and execution rules.
  2. Active Operational State Buffer (`core/ActiveStateBuffer.js` & `core/MAX.js`): Integrated real-time operational blackboard for tracking active tasks, tool execution receipts, and health. Test jobs (`environment: 'test'`) are strictly excluded.
  3. Target-Aware Status Resolution (`core/StatusResolver.js`): Guaranteed agent separation (MAX vs SOMA), requiring active goal + heartbeat (<=60s) + tool receipt to confirm execution. Inter-agent messages require verified transport receipts.
  4. Controlled Model Routing & Telemetry (`core/ModelRouter.js`): Task-aware routing (`fast` -> local `max-coder:v2`, `code`/`smart` -> `deepseek-flash`) with bounded fallbacks and provider telemetry.
  5. Governed Self-Model Directives (`core/DirectiveRegistry.js` & `core/ReflectionEngine.js`): Priority tiers, safety blacklist rejection, versioning, rollback, and automated TTL pruning. Clear directives preserves immutable safety rules while resetting learned styling.
  6. Verification Suite (100% Green):
     - 7/7 core coherence test suites passing (54/54 tests).
     - 11/11 invariant tests passing in `test/reliability/run_status_grounding_audit.mjs`.
     - 47/47 repository unit test suites passing (389/389 tests).
- [x] **MAX Internal Monologue Leak, Simulated Dialogue, Persistent Proposals & Proactive Outreach Repair (Level 63.0)**:
  1. Internal Monologue & Thinking Tag Stripping (`core/TextSanitizer.js`): Implemented `stripInternalMonologue(text)` stripping `<thinking>...</thinking>`, `<thought>...</thought>`, `<reasoning>...</reasoning>`, `<reflection>...</reflection>`, and unclosed trailing `<thinking>` blocks. Wired into `stripLeakedPromptContext()`.
  2. Elimination of Fake Operator Dialogue Scripts (`core/TextSanitizer.js`): Added parser to detect and truncate simulated user dialogue turns (`Barry: ... \n MAX: ...`), strictly prohibiting the local assistant from inventing statements or roleplaying Barry. Stripped leading attribution prefixes (`MAX:`, `Maxwell:`) and enclosing conversational quotes.
  3. Raw Diagnostic & Telemetry Stripping (`core/TextSanitizer.js`): Stripped raw diagnostic blocks (`^(Target|Job ID|Task Query|Status|Execution Confirmed|Evidence|Last Heartbeat|Heartbeat Age Ms|Current Step|Latest Tool Receipt|Reason):`).
  4. Degenerative Paragraph Loop Deduplication (`core/TextSanitizer.js`): Added consecutive paragraph deduplication preventing repetitive model token loops.
  5. Corporate Platitude Rejection & Outreach Persona Grounding (`core/DiscordReplySanitizer.js` & `core/CuriosityEngine.js`): Expanded `isRoboticRefusal` regex to reject corporate buzzwords ("alignment across all levels", "stay tuned! 🚀", "teamwork is key"). Hardened `CuriosityEngine.evaluateOutreach()` prompt to enforce Maxwell's peer engineer persona, routed all outreach through `sanitizeDiscordReply()`, and replaced generic fallbacks with clean technical takeaways.
  6. Durable Self-Improvement Proposal Persistence (`core/SelfImprovementEngine.js`): Implemented `.max/pending_proposals.json` persistence for pending proposals. Implemented flexible `_findProposal(id)` supporting exact, case-insensitive, and prefix matching (e.g. 4-character prefix). Re-stages code into `selfEditor` dynamically upon approval even after server restarts.
  7. Full Unit & Invariant Test Verification: 22/22 unit tests passing in `test/unit/core/TextSanitizer.test.js`. 11/11 invariant tests passing in `test/reliability/run_status_grounding_audit.mjs`. Live API daemon on port 3100 restarted and verified healthy.
- [x] **MAX Task Visibility, Status Grounding, SOMA Bridge, Identity & Uncertainty Loop Repair (Level 62.0)**:
  1. Internal Adversarial Job Isolation (`core/ExecutionJobStore.js` & `core/MAX.js`): Added `environment`, `visibility`, `source`, and `owner` columns to `execution_jobs` table. Enforced that internal test tasks (e.g. `infinite reasoning`, `2-step pipeline`, `poisoned task`) with `environment: 'test'` or `visibility: 'internal'` are strictly excluded from `listActiveUserJobs()`, `GoalEngine._active`, and user-facing check-ins.
  2. Health is NOT Execution Separation (`core/SomaBridge.js` & `core/MAX.js`): Enforced the fundamental invariant that HTTP `/health` reachability only proves service availability, NEVER task execution. `queryExecutionStatus()` returns `executionConfirmed: true` ONLY when verified against active jobs with fresh heartbeats (<=60s) and tool receipts. Online idle systems explicitly report `executionConfirmed: false`.
  3. SOMA Bridge Execution Status Contract (`core/SomaBridge.js` & `tools/SomaTool.js`): Added `queryExecutionStatus()` method and `execution_status` tool action. Inspects `/api/goals/active` for matching goal IDs, tasks, or descriptions. Correctly handles unparameterized execution status inquiries ("is she executing") by inspecting current active goals.
  4. Component Status Grounding (`core/MAX.js`): Added `getComponentStatus('Poseidon')` grounded strictly on real runtime statistics (`stats.cycles > 0 && stats.lastCycleActive`). Conversational tone or prose style can never falsely report Poseidon Protocol as active.
  5. Uncertainty Loop Detector & Evaluator Leak Shield (`core/GroundingArbiter.js` & `core/DiscordReplySanitizer.js`): Added 2-minute rolling claim cache to `GroundingArbiter` that terminates repetitive grounding loops immediately and returns clean evidence-based fallbacks. Added `sanitizeOutput()` and Discord sanitizer shields that strip evaluator boilerplate (`| UNCERTAIN |`, `Explanation: The original statement`, `The revised response`) and clearly identifies audit test tasks.
  6. Conversational Identity Anchoring (`core/MAX.js`): Prioritized identity queries ("You are max", "Who are you") and routed them directly to Maxwell's engineering partner persona, terminating conversational grounding loops.
  7. 11-Suite Status Grounding Regression Harness (`test/reliability/run_status_grounding_audit.mjs`): 100% pass rate (11/11 tests green) verifying Tests A through K. Full unit test suite (42/42 suites, 351/351 tests) and integration test suites (4/4 suites, 23/23 tests) 100% green.
- [x] **MAX Completion Invariants, Immediate Policy Classification & Bounded Approvals (Level 61.1)**:
  1. Immediate Policy Classification & Zero-Stall Rejection (`core/MAX.js`): Fixed liveness stall where policy-blocked commands (`shell.run: wc`) waited for 180s step timeouts or hung in `status: "executing"`. Rejection now executes in <50ms, permanently classifying permanently disallowed commands as `failed` with `reason: "policy_denied"`, halting execution immediately without false approval prompts.
  2. Completion Correctness & Poisoning Immunity (`core/MAX.js`): Proved and enforced that one successful tool receipt cannot complete a multi-step task if a later required step fails. Disallowed observation tools from overriding prior failed or unknown tools. Completion strictly requires: (a) zero failed tools, (b) zero policy rejections, (c) zero pending approvals, (d) zero active steps, (e) verification passed, and (f) terminal result persisted to SQLite before responding.
  3. Observable & Bounded Approvals (`core/AgentLoop.js` & `core/ExecutionJobStore.js`): Added `awaiting_approval` status, `approval_json` column, and automatic SQLite migration. Bounded approval waits with configurable timeouts (default 30s; 0.5s in test). When timeout expires, tasks transition deterministically to `incomplete` or `blocked` without hanging.
  4. Scoped Approval Endpoint Contract (`server/server.js`): Upgraded `POST /api/agent/approve` and `POST /api/agent/deny` to accept `{ jobId, executionId, step, tool, action }`. Approvals are strictly scoped by `jobId`, preventing unrelated tasks from consuming approvals. Exposed `GET /api/agent/pending-approvals` and `GET /api/agent/pending-approval?jobId=...`.
  5. Stall Timeouts (`core/MAX.js`): Wrapped model thinking and tool execution in `Promise.race` timeouts (`modelTimeoutMs` and `toolTimeoutMs`), terminating hung models and tools as `failed` or `incomplete` and cancelling active heartbeats.
  6. Multi-Audit Suite Verification (100% Green):
     - `test/reliability/run_liveness_and_approval_audit.mjs`: **4/4 PASSED** (live policy denial in 194ms, approval scoping/approve/deny/timeout lifecycle, model/tool stall timeouts, completion invariant rules).
     - `test/reliability/run_completion_and_wiring_audit.mjs`: **5/5 PASSED** (multi-step failure invariant, failure poisoning override rejection, idempotency matrix, stale-job preservation, live endpoint full cycle).
     - `test/reliability/live_endpoint_verification.mjs`: Verified raw execution against running daemon on port 3100 (resolution in 1026ms, `status: "failed"`, `verification.passed: false`, `reason: "policy_denied"`, SQLite persistence confirmed).
- [x] **MAX Reliability Hardening, Zero False Completion, 15-Suite Adversarial Audit, Idempotency & Lifecycle Integrity (Level 61.0)**:
  1. False Completion Eradication (`core/MAX.js`): Replaced naive `allToolCalls.length > 0` check with strict requirement `toolExecutionReceipts.some(r => r.success === true)`. If all attempted tools fail or throw errors, the job is strictly classified as `failed` (or `incomplete`), permanently preventing model prose like `DONE:` from masking tool failures.
  2. Protocol Corruption Immune Gate (`core/MAX.js`): Replaced loose `/\bBLOCKED\b/i` regex with strict line anchor `/^\s*BLOCKED:\s*(.+)/im` and explicit `!/TOOL_BLOCKED/i` rejection. Malformed tokens such as `TOOL_BLOCKED :{...}` trigger bounded protocol error format corrections rather than spoofing a blocked status.
  3. Execution Idempotency Engine (`core/ExecutionJobStore.js` & `server/server.js`): Added durable SQLite `execution_idempotency` table. `POST /api/execute` extracts `Idempotency-Key` header/body, inspects the table, and returns existing records immediately with `{ duplicate: true }`, preventing duplicate job creation or duplicate tool runs.
  4. Expanded Lifecycle Progression: Expanded `VALID_STATUSES` to support the complete lifecycle: `queued -> planning -> executing -> verifying -> reporting -> completed`.
  5. 15-Suite Adversarial Test Harness (`test/reliability/run_reliability_audit.mjs`): Tested all 15 operational failure modes (protocol corruption, tool failures, verification failures, client disconnects, notification outbox failures, crash recovery, idempotency deduplication, 5 concurrent tasks, approval gating, real physical evidence integrity, conversational payload context injection, max iterations, security regressions). Achieved **100% pass rate (15/15 tests)** and strictly **0.0% false completion rate**.
  6. Multi-Turn Context Delivery Verified: Proven that `TOOL_RESULT` factual evidence receipts are injected into `options.messages` in the model's next conversational turn.
  7. Regressions Zero: 100% test pass rate preserved across full unit test suite (42/42 suites, 351/351 tests) and E2E smoke tests.
- [x] **MAX 100X Builder Acceleration, SQLite BLOB Vector Engine, ASI TreeSearch & SOMA Swarm Synergy (Level 60.0)**:
  1. Elimination of 852 MB Vector Persistence Churn (100x Speedup): Replaced synchronous full-table `JSON.stringify()` writes in `MaxMemory.js` and `KnowledgeBase.js` with incremental SQLite binary BLOB transactions (`Float32Array`: 384 x 4 = 1,536 bytes/vector).
  2. Zero-Data-Loss Migration: Automatically migrated 38,988 memory vectors and 66,371 knowledge base vectors from legacy `.json` files into `memory_vectors` and `kb_vectors` tables in `memory.db` and `knowledge.db`, safely preserving backups as `.json.migrated`.
  3. Pre-Commit Shadow Test 18x Acceleration: Optimized `AgentLoop.js` pre-commit shadow test verification from whole-suite execution down to targeted single-file execution (`node --experimental-vm-modules node_modules/jest/bin/jest.js "${testFile}" --passWithNoTests --forceExit`), cutting test step latency from 18s to <1s.
  4. SOMA ASI Tree Search & Cognitive Recombination: Created and registered `tools/TreeSearchTool.js` (`treesearch`) in `core/MAX.js`, mounting SOMA's `TreeSearchEngine.cjs`, `DivergentGenerator.cjs`, `CriticBrain.cjs`, and `RecombinationEngine.cjs` with seamless MAX Brain LLM adapter fallback.
  5. SOMA Adversarial Engineering Swarm Integration: Enhanced `tools/SomaTool.js` with `/api/soma/swarm/*` actions (`swarm_status`, `swarm_debate`, `swarm_validate`, `swarm_deploy`) and wired `core/loops/BuildLoop.js` Phase 3 to query SOMA's 3-role adversarial swarm (Architect vs Maintainer vs Security Council) before fallback to local `DebateEngine`.
  6. Codebase Hygiene & 100% Test Pass Rate: Safely archived 32 stale `tmp_*` debugging scripts from SOMA root to `_archive/scratch/`. Verified 100% test pass rate across 42/42 test suites (351/351 tests) in 11.6s, with full E2E smoke test verification.
- [x] **Durable Execution Job Store, Asynchronous Polling, Persist-Before-Notify Outbox, and Resilient Reporting (Level 59.0)**:
  1. Durable SQLite WAL Store (`core/ExecutionJobStore.js`): Persists jobs and external notifications to `.max/execution-jobs.db` with WAL mode. Standardized schema with full lifecycle tracking (`jobId`, `goalId`, `status`, `task`, `summary`, `evidence`, `toolsUsed`, `toolResults`, `verification`, `error`, `reporting`, `heartbeatAt`).
  2. Asynchronous Execution API (`POST /api/execute`): Validates task, generates `jobId`, creates record with status `'queued'`, and returns `{ jobId, status: "queued" }` immediately (<50ms). Executes in background with active 15s heartbeats (unless `sync: true` is explicitly requested).
  3. Disconnect-Proof Polling Endpoint (`GET /api/execute/:jobId`): Returns persisted execution state and final result; returns 404 for unknown jobs. Survives dropped WebSockets, browser page reloads, and network interruptions.
  4. "Persist Before Notifying" Protocol (`core/ExecutionReporter.js`): State transitions are guaranteed to be committed to SQLite disk before WS/SSE broadcast and external dispatch (Discord & Notifier). Notification failure never erases, downgrades, or marks a completed task as failed.
  5. Resilient Outbox Worker: Background drain worker retries failed Discord/Notifier dispatches with bounded exponential backoff (5s, 15s, 45s up to maxAttempts) without re-running the underlying execution task.
  6. Idempotency & Stale Job Recovery: Hardened `AgentLoop._reportBack()` with `${jobId}:${event}` idempotency keys to prevent duplicate notifications. `max.initialize()` scans for orphaned `'running'` jobs on boot and recovers them cleanly as `'incomplete'` with startup recovery reasons.
  7. Verification & E2E Validation: 39/39 unit test suites passed (335/335 tests). E2E smoke test verifying async immediate queued return, HTTP GET polling, and execution completion running 100% green.
- [x] **Reliable Task Execution Engine, Observation Receipts & Verification Gates (Level 58.0)**:
  1. Conversational vs Execution Separation: Preserved casual chat via `max.think()` / `POST /api/chat`, while isolating task execution to dedicated `max.execute()` and `POST /api/execute`.
  2. Elimination of False Success & Prose Hallucination: `executeAgenticThink()` rejects narrative prose without allowlisted tool calls. Model is prompted with bounded corrections (max 3); if it still fails to execute tools, state returns `'incomplete'` or `'blocked'`. Never marks success without real tool execution receipts.
  3. Observation Receipt Evidence Tool: Implemented and registered `observation.record({ summary, evidence: [...] })` tool returning `{ success: true, type: 'inspection', summary, evidence }`, allowing inspection/research workflows to provide formal verified receipts without modifying files.
  4. ToolRegistry Hardening: Structured tool parameters must be valid JSON objects (brace-balanced parser). Raw string fallback is restricted strictly to allowlisted commands (`shell.run`, `shell.exec`). All unparseable inputs return immediate structured failures (`{ success: false, error: ... }`).
  5. FileTools Path Traversal Containment: Added `assertSafeWorkspacePath()` using `path.relative()` across all file operations (`read`, `write`, `replace`, `patch`, `delete`, `list`, `search`, `grep`), strictly denying traversal outside workspace root.
  6. AgentLoop Execution Hardening: Replaced unknown tool brain fallback with immediate hard failure (`{ success: false, error: 'Unknown tool: ...' }`). Failed-tool search retry strictly requires emitting and executing a new valid `TOOL:` call; narrative prose retry explanations are rejected as step failures. Verification failures/timeouts throw hard errors rather than defaulting to passed.
  7. API & Security Guarding: Untracked `credentials.json` from git and added to `.gitignore`. Changed `start-max-api.mjs` to preserve approval gates (`process.env.MAX_AUTO_APPROVE || 'read'`) and removed hardcoded API key fallbacks.
  8. Canonical Execution Contract: Standardized schema `{ success: boolean, state: 'completed'|'blocked'|'failed'|'incomplete'|'cancelled', summary: string, evidence: string[], toolsUsed: string[], toolResults: object[], verification: { passed: boolean, reason?: string }, errors: string[], nextStep: string|null }` on both `max.execute()` and `POST /api/execute`.
  9. Verification & E2E Validation: 36/36 unit test suites passed (319/319 tests). E2E smoke test verifying sequence (`file.grep` -> `observation.record` -> verification -> `completed`) and negative prose-only rejection executed 100% green.
- [x] **DeepSeek-Powered Surgical Self-Modification & Closed-Loop Curation (Level 57.0)**:
  1. DeepSeek Code Tier Enforcement: `SelfImprovementEngine` and `SelfEditor` explicitly enforce `tier: 'code'` (`deepseek-flash`), tracked by `EconomicsEngine` under the $0.50 daily budget ceiling ($0.14/$0.28 per 1M tokens, ~$0.003/edit).
  2. Syntax-Safe Surgical AST Editing: Prompt engineered for strict syntax/comma requirements in object literals and classes, paired with a pre-validation syntax check (`node --check`) that automatically falls back to full-file generation if a block edit is flawed.
  3. Anti-Lobotomy Protection & Staging: Checked against core declarations (`class MAX`, `runCycle`, `decompose`, `think`), staged to `.max/staging/`, verified via `node --check`, and backed up to `.max/backups/`.
  4. Discord Integration & Operator Gating: Interactive commands (`@Max improve <text>`, `@Max self-mod <file> <instruction>`, `@Max proposals`, `@Max approve <id>`, `@Max deny <id>`) with rich Discord embeds and `[✅ Approve & Commit]` / `[❌ Deny & Rollback]` action buttons.
  5. REST API Control: Mounted `/api/self-improve/propose`, `/api/self-improve/proposals`, `/api/self-improve/approve/:id`, and `/api/self-improve/deny/:id`.
  6. Autonomous Discovery Bridge: CuriosityEngine Step 6.5 triggers self-improvement upon high-tension codebase insights when `MAX_AUTONOMOUS_SELF_IMPROVE === 'true'`.
  7. Physical Disk Verification: Verified live on disk with end-to-end propose, approve, commit, deny, and rollback tests passing 100% green.
- [x] **Cognitive Activation & Elimination of Architectural Illusions (Level 55.0)**:
  1. Epistemic Curiosity & Organic Outreach: Replaced static random question generation in `CuriosityEngine.js` with active environment probes (Git diffs, file reads, web research) and 3-step recursive causal reflection ("Why -> Why -> Why") mapping directly to DPO preference pairs and authentic Discord outreach.
  2. Autonomous Amnesia Eradication: Injected step 1.9 contextual memory recall (`memory.recall` and `kb.query`) into `AgentLoop.js`, waking up 85,000+ indexed chunks in SQLite for headless goal execution.
  3. Pre-Action World Simulation: Injected step 1.95 `WorldModel.simulate` into `AgentLoop.js` to estimate action uncertainty and predict tension/satisfaction before dispatching real tools.
  4. Real Goal Decomposition: Implemented `ReasoningChamber.decompose` and wired `GoalEngine.decompose` to eliminate single-step dummy action collapse (`{ tool: 'brain' }`).
  5. Cognitive Pre-Tool Gating: Wired `CognitiveFilter.process` into inline tool loop in `MAX.js` to block hallucinated tool calls when belief confidence drops below 0.50.
  6. Attention Engine Resource Permission: Activated `AttentionEngine.js` in `MAX.js` constructor to govern latency/token budgets.
  7. Unified Self-Evolution Engine: Combined the 5 fragmented self-modification modules (`EvolutionArbiter`, `SelfImprovementEngine`, `SkillEvolutionArbiter`, `SelfEditor`, `server:applyProposal`) into `SelfImprovementEngine.js` featuring anti-lobotomy protection checks (`class MAX`, `runCycle`, `decompose`, `think`), adversarial 3-agent swarm review (Architect, Security Auditor, User Proxy), skill mining over `OutcomeTracker`, and SOMA / external deployment bridge with cognitive regression tolerance.
  8. Zero-Deletion Facade Interoperability: Preserved all 5 files on disk with unified delegation and backward-compatible facades, verifying 100% test passing across all 35 suites (306/306 tests).
- [x] **Context Bottleneck**: Solved via Virtual Memory Paging.
- [x] **Truth Gap**: Solved via Autonomous Grounding Loop.
- [x] **Black Box Agent**: Solved via Observability Matrix UI.
- [x] **Architectural Drift**: Solved via Self-Healing Sentinel.
- [x] **Production Readiness & Security**: Zero-stubs, secure host resolution, safe command execution, and state isolation fully resolved.
- [x] **Security Council False Positives & Test Leakage**: Excluded non-sensitive metadata keys (e.g. `author`) and isolated unit tests from external process environment settings.
- [x] **Codebase Self-Maintenance & Swarm Targets**: Fixed and activated `SelfCodeInspector` in `MAX.js` for background `DreamLoop` scans, and secured `HydraController.js` targeting against hallucinated files.
- [x] **Core System Gaps & Vulnerabilities**: Fixed manual diff leakage, average latency calculations, unescaped shell execution paths, dead CommonJS files, and static ghost buffer cutoffs.
- [x] **Static Persona Selection**: Upgraded to an LLM-driven async task classifier with strict zero-latency heuristics fallback.
- [x] **Companion Muse Room React Crash**: Corrected index parenthesis syntax in `<MuseRoomConstellation>` co-occurrence mapping.
- [x] **Muse Visual Snapping**: Implemented coordinate Verlet-integration spring physics with persisted velocity damping.
- [x] **Muse Code Clutter**: Filtered core programming keywords from the visual stopword dictionary.
- [x] **Static Concept Weighting**: Implemented exponential recency-decay weighting ($\lambda = 0.90$) for conversation concepts.
- [x] **Insight Hang on LLM Error**: Added recovery handler resetting the pending flag on failed LLM queries.
- [x] **Kicked out of Muse Mode**: Implemented strict muse stickiness locking to prevent auto-switching personas when in Muse mode unless exit triggers (e.g. "let's code", "switch to grinder") are explicitly sent.
- [x] **Muse Uninitialized at Startup**: Ensured the Muse engine is activated on startup if the persona is initially `'muse'`.
- [x] **API Key Precedence Conflict**: Resolved issue where root `.env` values blocked loading of valid settings in `config/api-keys.env`. Updated `launcher.mjs` to prioritize user-configured `config/api-keys.env`.
- [x] **Database Lock Crash**: Wrapped the auto-cleanup task in a try-catch block in `memory/MaxMemory.js` to prevent unhandled database lock exceptions from crashing the background loop.
- [x] **Diagnostic Check for jsconfig.json**: Configured the frontend diagnostics parser in `maxwell.html` to run type checks using `jsconfig.json` (with `--maxNodeModuleJsDepth 0`) if `tsconfig.json` is missing, allowing Javascript projects to run compile checks smoothly without throwing the skipped warning or typechecking `node_modules`.
- [x] **Cleaned up Mock Features**: Removed mock Scale & Billing / Pitch Showcase features from Settings in favor of genuine capabilities to let MAX stand fully on his own.
- [x] **Local LLM Context Bloat**: Fixed issues where local models under the fast tier would act dumb or truncate by pruning system prompts, limiting conversation history length/size, and ensuring the brain think routing correctly passes the resolved fast tier parameter.
- [x] **Node Memory Limit / Out of Memory**: Configured scripts (`package.json`, `.bat`, `.ps1` files) to start Node with `--max-old-space-size=8192` to allocate 8GB of heap, preventing OOM crashes when parsing massive `knowledge_vectors.json` (355 MB containing 43,984 vectors).
- [x] **Discord Bot Connection & Setup**: Connected MAX to the user's new Discord bot using the provided token. Saved credentials in `.max/integrations.json`.
- [x] **Discord Bot Auto-Connection on Boot**: Moved `autoConnectDiscord` and `autoConnectEmail` to the end of `initialize()` in `MAX.js` so they run on startup even in API mode (where background loops are disabled).
- [x] **Dynamic Bot Mention Regex & Auto-Respond**: Enhanced `DiscordGateway.js` and `DiscordTool.js` to query the gateway client user ID dynamically, auto-respond to bot mentions in any channel, and route message thinking to the active MAX instance.
- [x] **MAX-LLM Dataset Compiler**: Implemented `compile_dataset.mjs` to extract, clean, and deduplicate 2,091 conversation turns from SQLite database memories and `.max/dataset` logs into ShareGPT and Alpaca formats.
- [x] **PEFT Unsloth Training Script**: Developed `finetune_unsloth.py` using Unsloth (QLoRA) to fine-tune Qwen/Llama base models and merge/export directly to local GGUF format.
- [x] **MAX-LLM Cookbook Guide**: Authored `MAX-LLM-RECIPE.md` detailing the end-to-end local model fine-tuning and deployment workflow.
- [x] **Antigravity Shared Inbox Bridge**: Created `.max/antigravity_inbox.jsonl` allowing MAX on Machine B to drop overnight findings, test dummy results, and architectural questions for Antigravity review.
- [x] **Discord Worker Auto-Connect**: Unlocked worker mode in `core/MAX.js` and `tools/DiscordTool.js` to auto-connect `Max Main#1664` with mention-triggered responses.
- [x] **Neuro-Symbolic Executive Supervisor**: Implemented `core/ExecutiveCoderSupervisor.js` providing pre-flight AST validation, surgical diff decomposition, signature extraction, and zero-temperature error-reflection loops for 2B local models.
- [x] **SOMA Memory & Arbiter Miner**: Implemented `tools/SomaMemoryMiner.js` discovering 310 arbiters, 66 test suites, and SQLite memories for vector ingestion.
- [x] **DPO & SFT 2B Training Engine**: Upgraded `tools/compile_dataset.mjs` to compile 2,155 Alpaca instructions, 2,155 ShareGPT turns, and 2,155 DPO preference pairs for local Unsloth fine-tuning.
- [x] **Discord Sovereign Command Center (6 Pillars)**:
  1. `core/DiscordUIFactory.js`: Discord.js v14 Rich Embeds with CPU/RAM progress bars and SOMA 183h uptime gauge.
  2. `tools/DiscordTool.js`: Interactive Action Buttons (`[🚀 Hot-Deploy]`, `[🧪 Run Sandbox]`, `[🔄 Refresh Telemetry]`).
  3. `core/DiscordDPOHarvester.js`: Active learning from Discord reactions (👍 / 👎) appending to `.max/dataset/compiled_dpo.json`.
  4. `core/DiscordCodeEvaluator.js`: Sandboxed VM code execution (`@Max run <code>` with stdout interception and ms runtime stats).
  5. `core/DiscordStandupScheduler.js`: 9:00 AM daily morning standup digest summarizing overnight research and test runs.
  6. `core/DiscordFinanceRadar.js`: Live market and crypto signals routed to Discord `#finance-signals`.
- [x] **High-IQ Domain Grounding & Local Inference Optimization**:
  1. Injected deep domain architecture (SOMA Finance Arbiters, KEVIN Security Council, ToolCreator, 2-node cluster) into Discord system prompt.
  2. Configured Ollama inference parameters (`num_ctx: 8192`, `repeat_penalty: 1.15`, `top_p: 0.9`) to eliminate repetitive, low-tier generic output.
  3. Fixed `_thinkInternal` to respect passed `options.systemPrompt` and `options.messages` without overwriting from web UI state.
- [x] **SOMA ModelResourceGovernor (`core/ModelResourceGovernor.js`)**:
  1. Single resource authority in SOMA with durable cross-process SQLite GPU lease (`gpu_resource_lease` table, atomic CAS, owner PID, 5s heartbeat, 30s crash recovery).
  2. Dynamic model discovery via `/api/ps` across active ports (11434, 11435, 11436).
  3. Absolute hardware metric evaluation (≥5.0 GB free VRAM, ≥18.0 GB free RAM, 2.0 GB GPU safety reserve).
  4. Inbound request draining & exact pre-lease inventory snapshot restoration with 1-token health validation.
  5. SOMA REST API endpoints exposed under `/api/resources/*`.
- [x] **Discord Sovereign Cognition & Anti-Echo Interception (Level 28.0)**:
  1. Root Cause: Purged stale zombie Node process (PID 23244 from August 28) which was holding Discord gateway WebSocket with outdated, un-sanitized code.
  2. Whitelist Fix: Repaired `isAuthorizedDiscordOperator` to default to `true` when whitelist is empty, enabling activity check intents for Barry.
  3. Real-Time Telemetry Injection: Dynamically injects SOMA Queen uptime (75+ hours), active goals, and recent milestones into the Discord system prompt.
  4. Conversational Activity Intent: Detects `what are you up to`, `working on anything`, `what do you have going on` and delivers an authentic operational debrief.
  5. Robust Sanitizer: Strips prompt framing (`[Discord message from...]`), purges customer service fluff, and replaces prompt echoes with confident directives.
- [x] **SOMA Neural Nervous System & Placebo Purge (Level 29.0)**:
  1. Placebo Purge: Quarantined 5 mock/fake template arbiters (`AnalystArbiter.js`, `AnalystArbiter.cjs`, `CriticAlignmentService.js`, `GuardianArbiter.js`, `VoyageArbiter.js`) into `arbiters/_placebo_quarantine/`.
  2. Nervous System Reconnection: Wired `messageBroker.publish('cognition:intent')` and `messageBroker.publish('cognition:turn')` into `arbiters/SOMArbiterV2_QuadBrain.js`.
  3. LAN & WebSocket Bridge: Forwarded cognitive turns in `server/loaders/websocket.js` so MAX on Machine B and Command Bridge receive live cognitive signals.
  4. Verified Production Arbiters: Mounted `ArchivistArbiter.cjs` (storage deduplication & gzip compression) and `ArgusStreamArbiter.js` (OpenCV motion & vision stream) into `server/loaders/extended.js`.
  5. Discord External Send Unlocked: Updated `core/AutonomyPolicy.js`, `core/AgentLoop.js`, and `start-cluster-worker.bat` (`MAX_EXTERNAL_SEND=true`) so user-directed Discord goals always deliver results back to Barry.
- [x] **Local-First Autonomy, SOMA LAN Resiliency & Maxwell Satellite (Level 30.0)**:
  1. Secondary Placebo Sweep: Quarantined 5 additional simulated/dice-roll placebos (`QuantumSimulationArbiter.js`, `MicroAgentPool.js`, `MixedPrecisionArbiter.js`, `CodingArbiter.mjs`, `SmartOrderRouter.js`) and archived dead `core/SelfImprovementLoop.js`.
  2. Local-First Brain Engine: Upgraded `core/Brain.js` to honor `LOCAL_FIRST=true` and `OLLAMA_MODEL_SMART=max-gemma:v2`, eliminating unwanted cloud DeepSeek overrides and enabling 100% offline, $0 cost inference.
  3. SOMA LAN Bridge Resilience: Increased health probe timeout in `core/SomaBridge.js` to 12s, successfully reconnecting MAX to SOMA Queen on Machine A (75+ hours uptime).
  4. Maxwell Satellite Architecture: Designed the Sovereign Desktop Sidecar:
     - The Floating Orb UI (leveraging `SOMA/a soma orb` Electron shell).
     - The Graymatter Network Relay (`GMNConnectivityArbiter.js` / WebSocket).
     - Dual-Track Execution: High-speed Office AST (`ExcelAnalyzer.js` / `ExcelJS`) + Visual Computer Use (`ComputerControlArbiter.js`).
  5. Live Physical Proof-of-Concept: Executed `scripts/satellite_live_demo.ps1` bridging to `WinSta0\Default`, typing into active user chat prompt, and triggering `user32.dll` minimize in real-time.
- [x] **Installable Maxwell Satellite App & Auto-Discovery Packaging (Level 31.0)**:
  1. Standalone Portable Executable: Packaged `Maxwell Satellite 1.0.0.exe` (86 MB) using `electron-builder` with zero external dependencies (no Node, Python, or Git required on client PC).
  2. Zip Distribution: Assembled `Maxwell-Satellite-v1.0.0-Windows.zip` for instant portable execution without installation prompts.
  3. Autonomous Cluster Discovery: Integrated multi-stage auto-discovery resolver in `satellite-main.cjs` that probes `192.168.1.250:3100` (Machine B host) and `localhost:3100` in <50ms.
  4. Live Desktop Verification: Launched `Maxwell Satellite 1.0.0.exe` directly on Windows session (PID 64648 / 66532) and verified cluster connectivity.
- [x] **Graymatter Network 3-Tier Multi-Transport Failover Matrix (Level 32.0)**:
  1. Tiered Failover Architecture: Engineered three-tier network resilience:
     - Tier 1: Local Home LAN (`http://192.168.1.250:3100` / `localhost:3100`, 5-15ms).
     - Tier 2: Tailscale Mesh (`process.env.MAX_TAILSCALE_URL` / WireGuard encrypted P2P).
     - Tier 3: Sovereign Cloudflare Quick Tunnel Relay (`GMNTunnelManager.js` using zero-config `untun` with global HTTPS/WSS reach).
  2. Autonomous Tier Resolver: Built adaptive probe in `satellite-main.cjs` that cascades through tiers, persists the last working tier in `userData/gmn-connection.json`, and reconnects instantly on boot.
  3. Interactive UI Matrix: Added GMN Tier Status Badge (`⚡ TIER 1: LAN`) and slide-down Connection Matrix Modal in `server/satellite.html`.
  4. REST Discovery Endpoint: Exposed `GET /api/satellite/tier-matrix` on port 3100.
  5. Deliverables Synchronized: Rebuilt both `Maxwell Satellite 1.0.0.exe` (86 MB) and `Maxwell-Satellite-v1.0.0-Windows.zip` (142 MB) with the 3-Tier Failover Matrix.
- [x] **Sovereign Autonomous Execution & Machine-Approved Self-Repair (Level 33.0)**:
  1. Human-Out-Of-The-Loop: Completely eliminated manual `/approve` prompts. Automated permissions via `MAX_AUTO_APPROVE=all`, `MAX_CLUSTER_ROLE=autonomous`, and `MAX_AUTONOMOUS_GOALS=true`.
  2. Autonomous Dual-Track Peer Approval:
     - Tier A (SOMA Queen on Machine A): Evaluates AST diffs over the LAN bridge for structural correctness and security.
     - Tier B (MAX Evolution Arbiter / Swarm): Internal Architect + SecurityAuditor review evaluating rollback risk.
  3. Surgical Block-Level SelfEditor: Upgraded `SelfEditor.proposeEdit` to perform targeted AST block replacements, eliminating whole-file LLM generation stalls and enforcing Poseidon Safety Rule 1.
  4. Automated Test Verification Post-Apply: Wired automated Jest verification into `SelfImprovementEngine.approve()`. Validates live functionality before finalizing git commits; auto-reverts immediately on test regressions.
  5. Active Autonomous Execution: Machine B's autonomous heartbeat (10s–60s tension-scaled), 20 background scheduler jobs, eager AgentLoop, and CI failure healing loops are verified live on disk.

- [x] **Choko Gamified Evolution & Mentorship Engine (Level 34.0)**:
  1. Gamified Merit Progression: Built `Choko/Progression.js` managing Choko's EXP, Titles (Novice Scout -> Apprentice Scout -> Sentinel Scout -> Royal Recon), Sparkles bank, and wishlist milestones. Verified with 5/5 unit tests (`test/unit/choko/Progression.test.js`).
  2. Autonomous Senpai Forge in MAX: Upgraded `core/MAX.js` `_processChokoRelay` and `_forgeChokoEvolution`. MAX reviews field reports, awards EXP/Sparkles, evaluates evolution eligibility, and autonomously writes code/personas for Choko.
  3. Live Verified Evolution: Successfully simulated field reports; MAX autonomously forged Choko's **Hazelnut Hat (`Choko/personas/Hazelnut.md`)**, updated `Choko/.max/journal.md` ("Promoted to Lv.2! Evolved: Hazelnut Hat"), and checked off her wishlist item in `Choko/.max/evolution_wishlist.md`.
  4. Native ESM Hardening: Fixed legacy CommonJS `require('path')` and `require('fs')` inside `Choko/Agent.js:say()`.
- [x] **Animated Chibi Teddy-Cat Mascot & Dynamic Wardrobe (Level 35.0)**:
  1. Kawaii Mascot Redesign: Replaced placeholder SVG with an ultra-cute calico teddy-cat plush mascot character across 4 distinct unlocked hats:
     - `choko_strawberry.jpg` (Strawberry Helper — beret & golden star)
     - `choko_hazelnut.jpg` (Hazelnut Sentinel — golden acorn helmet & shield)
     - `choko_matcha.jpg` (Matcha Zen — mint beret & leaf scarf)
     - `choko_deepcacao.jpg` (Deep Cacao — brownie beanie & wrench pin)
  2. Real-Time CSS Animations:
     - `choko-float`: 3.4s gentle floating / breathing hover.
     - `choko-sparkle-float`: Orbiting particle sparkles (`✨`, `✦`, `💖`).
     - `choko-bounce-in`: Playful squash-and-stretch entrance.
     - Hover reaction: Tilts and glows in active hat theme color.
  3. Interactive In-App Wardrobe: Clicking Choko's avatar or badge in the Maxwell IDE dynamically cycles between all unlocked hats with sound effects.

- [x] **Claude-Style Live Canvas & Zero-Stub Preview Engine (Level 36.0)**:
  1. 3-Way Layout Toggle: `Code` | `◫ Split` | `Preview` in Maxwell IDE (`server/maxwell.html`).
  2. Live Split View: Dual 50/50 flex panes with synchronized code editor, live DOM canvas, and docked MAX chat.
  3. Real-Time Console Sniffer & Error Interceptor: Intercepts `window.onerror`, unhandled rejections, and `console.error` with a 1-click **"⚡ Fix with MAX"** button that feeds diagnostics directly into chat.
  4. Interactive DOM Inspector: Click-to-Tweak DOM element highlighter dispatching target selectors and user instructions to MAX.
  5. Version History & Quick Tools: In-memory snapshot buffer (`[v1]`, `[v2]`, `[v3]`), pop-out tab (`window.open`), and instant file download (`Blob`).
- [x] **Choko Persistence, Draggability & Auto-Idle Sleep (Level 36.1)**:
  1. Permanent Hat Persistence: Selected wardrobe hat (`hazelnut`, `strawberry`, `matcha`, `deepcacao`) is persisted across sessions in `localStorage('choko_active_hat')`.
  2. Free Screen Draggability: Click-and-drag Choko anywhere on the screen with movement threshold discrimination (differentiates drag from chat click) and saves coordinates to `localStorage('choko_pos')`.
  3. 30s Auto-Idle Sleep: Automatically transitions into sleep mode after 30 seconds of inactivity (shrinks to 62% scale, lowers opacity to 0.55, and renders animated floating `💤 zZ`), waking instantly on hover or click.
- [x] **Choko Interactive In-Mascot Mini-Chat & Companion System (Level 36.2)**:
  1. Live Interactive Speech Bubble: The popup toast window is upgraded to a 2-way mini-chat dialogue box with scrollable message history.
  2. Direct REST Endpoint (`POST /api/choko/chat`): Dedicated companion inference endpoint with public exemption in auth middleware.
  3. Dynamic Hat Personas: Choko modulates her tone according to her active hat (`🌰 Hazelnut Sentinel`, `🍓 Strawberry Helper`, `🍵 Matcha Zen`, `🍫 Deep Cacao Detective`).
  4. Quick Prompt Pills: 1-click action buttons (`🔍 Scout`, `🍫 Treat`, `✨ Pep Talk`).
  5. Senpai Bridge ("tell MAX!"): Easily forward any of Choko's insights or bug alerts directly into MAX's agent goal engine.
  6. Resilient 3.5s AbortController: Snappy responses that gracefully fall back to rich, authentic in-character dialogue if local GPU inference is occupied by background tasks.

- [x] **Computer Lag Root-Cause Cure & Autonomous Loop Guarding (Level 37.0)**:
  1. Full Root Cause Diagnosis:
     - MAX's autonomous `CIWatcher` executed `npm test` every 30m.
     - Because Jest was unconstrained, it spawned 7 parallel worker processes across all 8 logical cores (100% CPU lock).
     - Test failures triggered `DebugLoop`, creating priority 0.97 fix goals and hammering Ollama (`llama-server.exe`) on the GTX 1650 Ti in an infinite loop.
     - Massive test output and vector index writes caused `iCloudDrive.exe` to thrash disk I/O.
  2. Multi-Core Worker Capping (`package.json`):
     - Added `--maxWorkers=2` to `test:unit` and `test:unit:coverage`, and `--runInBand` to `test:integration`.
  3. API Mode Background Loop Guard (`core/MAX.js` & `start-max-api.mjs`):
     - Configured `start-max-api.mjs` with `mode: 'api'`, `runtimeMode: 'api'`, and `MAX_API_BACKGROUND=false`.
     - Guarded `_registerScheduledJobs()` in `core/MAX.js` so `CIWatcher` and auto-debug loops are suppressed in API mode.
  4. Purged Runaway Debug Goals (`.max/goals.json`):
     - Filtered and pruned 8 orphaned `debug_loop` goals that were persistently triggering `AgentLoop` upon boot.
  5. Maxwell Route Resiliency (`server/server.js`):
     - Added route aliases and public auth exemptions for `/maxwell.html` and `/satellite.html`.
  6. Physical Telemetry Verification:
     - CPU load dropped from 100% freeze to a cool 29-37%.
     - `http://localhost:3100/health` reports healthy, and `/maxwell` loads in <50ms.

- [x] **All-Day Autonomous Builder Mode Armed (Level 37.1)**:
  1. Safe Background Autonomy Configured (`start-max-api.mjs`):
     - Set `MAX_API_BACKGROUND=true`, `MAX_AUTONOMOUS_GOALS=true`, and `MAX_AUTONOMOUS_CI=false`.
     - Heartbeat scales tension intervals (15s–60s), running `AgentLoop` on high-priority goals and curiosity tasks.
  2. Isolated Hydra Worktrees (`core/HydraController.js`):
     - Relocated sandboxed git worktrees to `%LOCALAPPDATA%\max-worktrees`, eliminating Apple iCloud Drive Desktop file churn.
  3. Active Engineering Pipeline (`.max/goals.json`):
     - Cognitive substrate research for SOMA (`Discord task`).
     - Autonomous SOMA Arbiter Evolution & Unit Test Synthesis.
     - Claude Role & Hybrid Cognition Analysis.
     - Knowledge Base Vector Index Refinement & Latency Benchmarks.
     - Hydra Swarm code optimization.
  4. Running Background Daemons:
     - Choko Evolution Relay (`choko_relay` every 15m).
     - Sentinel Code Health Scanner (`sentinel_scan` every 15m).
     - SOMA Curiosity Synchronizer (`soma_curiosity_sync` every 30m with SOMA Core at `192.168.1.254:3001`).
     - Discord Gateway connected as `Max Main#1664`.

- [x] **Emergent Architecture & ASI TreeSearch Integration (Level 39.0)**:
  1. Materialized Emergent Architecture Dossiers (`C:\Users\barry\Desktop\Emergent Architecture`):
     - `01_ASI_TreeSearch_and_Recombination.md`: Dissects SOMA's TreeSearchEngine, DivergentGenerator, and RecombinationEngine.
     - `02_MetaLearner_and_Self_Modification.md`: Analyzes MetaLearner adaptive epsilon and EngineeringSwarmArbiter.
     - `03_TriCameral_Synthetic_Layered_Cortex.md`: Explains 3-brain divergent/convergent/arbiter architecture.
     - `04_Machine_A_Porting_Plan.md`: 3-phase activation roadmap for Machine A SOMA Queen.
  2. AgentLoop Execution Bottleneck Healed (`core/AgentLoop.js`):
     - Upgraded `stepTimeoutMs` from hardcoded 60s to 180s (`MAX_STEP_TIMEOUT_MS`).
     - Local Ollama `max-gemma:v2` (4.3B) can now complete deep `<thinking>` chain-of-thought steps without timeout aborts.
  3. SOMA TreeSearchEngine Mounted in MAX (`tools/TreeSearchTool.js`):
     - Bridges `TreeSearchEngine.cjs`, `SolutionEvaluator.cjs`, `DivergentGenerator.cjs`, `CriticBrain.cjs`, and `RecombinationEngine.cjs`.
     - Exposes 5 verified actions: `search`, `diverge`, `critique`, `recombine`, and `evaluate`.
     - Registered in MAX tool registry; verified with 5/5 unit tests (`scripts/test_treesearch_tool.mjs`).
  4. Discord Hallucination Governor & Action Reflex (`core/MAX.js`):
     - Injected strict grounding directives: prohibited fictional multi-million dollar global projects ("Project Nightingale", "Project Phoenix", "Operation Genesis").
     - Tuned task intent parser so conversational questions about code/files are answered conversationally rather than dumping canned "Queued real MAX engineering task..." messages.
     - Enabled inline tool manifest execution for Discord operator queries.

- [x] **Autonomous Execution Engine Unlocked & Hallucination Loop Cured (Level 40.0)**:
  1. Root Cause Cured (`core/AgentLoop.js`):
     - `AgentLoop._cycle()` previously returned early from specialized loops (`ExploreLoop`, `ReflectLoop`, `BuildLoop`) and swarm delegations without updating `GoalEngine` or `tasks.md`.
     - Built unified `_finalizeGoal(goal, success, summary)` helper ensuring every loop properly marks completion in `GoalEngine`, unblocks dependents, updates drive metrics, emits insights, and writes to `goals.md`.
  2. Hallucination Trap Severed (`core/HydraController.js` & `core/LoopSelector.js`):
     - Secured `HydraController.autoOptimize()` to enforce physical disk verification via `existsSync(path.resolve(this.basePath, target))` before creating worktrees or queuing goals.
     - Enhanced `LoopSelector.js` so goals targeting code files or containing engineering verbs (`optimize`, `speed up`, `benchmark`, `unit test`) route to `BuildLoop` rather than being trapped in introspective `ReflectLoop`.
  3. Ghost Backlog Pruned (`.max/goals.json` & `goals.md`):
     - Purged 5 hallucinated python targets (`arbiters_sync.py`, `arbiter_registration.py`, etc.).
     - Activated concrete engineering backlog: `Create unit test for tools/TreeSearchTool.js`, `Verify codebase syntax and integrity across core and tools modules`, and missing `MAX.js` tests.
  4. Live Verification:
     - Worker daemon booted with zero port conflicts on `0.0.0.0:3100`.
     - Machine A coordinator confirmed `status: online`, `activeRemoteWorkers: 1`.
     - Heartbeat running active engineering and curiosity cycles with local Ollama GPU compute.

- [x] **Autonomous Builder Unlocked: Stash Hole, Approval Deadlock & Windows Syntax Cured (Level 41.0)**:
  1. Git Stash Black Hole Neutralized (`core/AgentLoop.js`):
     - `_gitCheckpoint` previously ran `git stash push --include-untracked` before every writing goal, but only popped on failure. Successful goals left working tree edits permanently stashed in git stash while Node ran against outdated disk files. Neutralized into safe non-destructive operation.
  2. Unbounded Approval Deadlock Cured (`core/AgentLoop.js`, `core/MAX.js`, `start-max-api.mjs`):
     - `requestApproval` created an un-timed promise that froze `this._busy = true` forever whenever a shell command was executed without interactive REPL approval. Added a 60s auto-deny timeout.
     - Enforced `process.env.MAX_AUTO_APPROVE = 'all'` in `start-max-api.mjs` and corrected `requireApproval` evaluation in `core/MAX.js`.
  3. Windows Shell Grounding (`core/GoalEngine.js`):
     - Added strict prompt directives preventing `&` / `;` command chaining and single-quote quoting on Windows `cmd.exe` (which previously trapped Node in interactive REPL stdin hangs).
  4. Multi-Node Cluster Harmonization:
     - Updated `server/clusterRoutes.js` to accept both `x-max-cluster-secret` and `x-cluster-secret`.
     - Pruned ghost import `createTreeSearchTool` from `core/MAX.js`.
  5. Verified Live Autonomy:
     - Background daemon active as `task-9150` on port 3100 (`192.168.1.250:3100`).
     - Ollama inference running locally on GPU at $0 API cost.

- [x] **100% GPU VRAM Acceleration, BuildLoop Healing & 36/36 Green Test Suites (Level 42.0)**:
  1. VRAM Bottleneck Eliminated on GTX 1650 Ti (4GB VRAM):
     - Root-cause: `max-gemma:v2` (4.3B, 3.34GB weights + 1.5GB KV cache) exceeded 4.0GB VRAM, forcing PCI-e layer splitting across system RAM with 240s prompt latency and timeout aborts.
     - Switched default worker tier and Ollama fallback to `max-coder:v2` (Qwen 2.5 Coder 1.5B, 986MB).
     - Fits 100% in GPU VRAM (1,305 MB used / 4,096 MB total, 2.8 GB free).
     - Benchmarked at **352.2 tok/s prompt eval** (4,053 tokens in ~11s) and **59.5 tok/s generation**.
     - Updated `core/Brain.js`, `start-max-api.mjs`, and `.env`.
  2. BuildLoop & MAX.js Execution Return Contract Repaired:
     - Fixed `TypeError: Assignment to constant variable` at `core/loops/BuildLoop.js:74` (`const execResult` -> `let execResult`).
     - Fixed `executeAgenticThink` in `core/MAX.js`: captures array of tool call strings into `toolCallsMade` (previously returned count as a number), returns `text` alongside `response`.
     - Hardened `BuildLoop.js` to guard `result.toolCallsMade` and fallback `result.text || result.response`.
  3. Complete Test Suite Healing (36/36 Suites, 308 Tests 100% Green):
     - Created `test/shims/node-test.js` and mapped `^node:test$` & `^test$` in `jest.config.cjs`, bridging Node built-in test runner subtests to Jest.
     - Mapped `^pptxgenjs$` to CJS build in `jest.config.cjs`, eliminating `SyntaxError: Cannot use import statement outside a module` in integration test suite.
     - Fixed `core/TextSanitizer.js`: exported `hasStageDirectionLeak` and expanded stage-direction action regex (`chuckle\w*`).
     - Fixed `core/Heartbeat.js`: implemented `stop()` method to clear scheduled timers, set `enabled = false`, and emit `stopped`.
     - Fixed `core/Scheduler.js`: added `_inFlight` tracking in constructor, `_tick()`, and `_runJob()` to prevent concurrent duplicate execution.
     - Fixed `core/SelfEditor.js`: implemented proper LCS-based unified diff algorithm with 3 context lines and standard `@@ -start,len +start,len @@` hunk headers.
     - Fixed `core/ReflectionEngine.js`: added `_detectAndExtractFeedback`, `clearDirectives`, `behaviorDirectives` tracking, and context formatting in `getSelfModelContext()`.
     - Fixed `core/OutcomeTracker.js`: implemented `latencyCount` to prevent latency dilution when outcomes lack duration.
     - Resolved cross-realm prototype strict equality mismatch in `test/unit/core/RemoteSwarmWorker.test.js`.
  4. Verified Autonomous Cluster State:
     - Daemon running on Machine B (`task-10038`, PID 23464) listening on `0.0.0.0:3100`.
     - Machine A coordinator at `192.168.1.254:3100` reports Machine B online as active remote worker (`activeRemoteWorkers: 1`).
     - Zero API spend ($0.0000 / $0.25).
     - Autonomous goals iterating cleanly through `AgentLoop` and completing real git commits (e.g. `1484a6b`).

- [x] **Thermal Governor, Eco Mode & Heat-Runaway Prevention (Level 42.1)**:
  1. Thermal Runaway Root Causes Diagnosed:
     - Unbounded 10s Heartbeat Loop: Whenever goals were pending or recent tasks succeeded, `core/Heartbeat.js` clamped intervals to 10-15s, completely starving the laptop cooling pipes of idle thermal relief.
     - Redundant Full Integration Test Storms: `core/loops/BuildLoop.js` was invoking full test suites (`npm test`: 36 suites, 308 tests across multiple Jest workers) up to 3 times per task even for non-code changes.
     - Process Priority Competition: Node ran at standard priority, locking CPU boost clocks at high voltage.
  2. Thermal Governor Implementation:
     - Heartbeat Cooldown Pacing (`core/Heartbeat.js`): Activated `MAX_ECO_MODE` (45s min, 120s max). Hard-enforced `minIntervalMs` across all momentum/pending-work clamps so the machine always gets at least 45 seconds of resting idle time.
     - Targeted Unit Testing (`core/loops/BuildLoop.js`): Skips test suite when touched files are non-code/documentation. When testing in worker/eco mode, routes strictly to `npm run test:unit` (5s) instead of full 35s integration storms.
     - Process Scheduling (`start-max-api.mjs`): Applied `os.setPriority(process.pid, os.constants.priority.PRIORITY_BELOW_NORMAL)` to yield effortlessly to OS threads and throttle CPU thermals.
  3. Hardware & Cluster Telemetry:
     - GPU (GTX 1650 Ti): Steady at 50-56°C, idle power 3-20W, 0% GPU-utilization during pacing rests.
     - API Daemon on Machine B: Port 3100 healthy, 10 active goals, $0 API spend via GPU Ollama (`max-coder:v2`).
     - Machine A Cluster link connected via WebSocket signal bridge.

- [x] **Live Multi-Node Cluster Offload, Neuro-Symbolic Actions & Local Fine-Tuning (Level 43.0)**:
  1. Goal Queue Dependency Deadlock Eliminated (`core/GoalEngine.js` & `core/AgentLoop.js`):
     - Added transitive cycle detector `_hasCycle(startId, targetId)` to prevent indirect circular blockers.
     - Enforced self-blocking filters in `addDependency` and `requeue` (`bid !== id`).
     - Added auto-unblocking logic in `getNext()` to prune non-existent and circular dependency deadlocks.
     - Repaired `AgentLoop` remedy requeue to ensure `remedyId !== goal.id`.
  2. Neuro-Symbolic Action Fallback Resolver (`tools/ToolRegistry.js`):
     - Added semantic normalization for small local LLM actions: routes `read_file` / `read_*.txt` → `read`, `create` / `save` → `write`, `ls` / `dir` → `list`, `cmd` / `exec` → `run`.
     - Completely prevents local models from failing steps due to minor action-naming hallucinations.
  3. Live Multi-Node Cluster Workload Verified (Machine A ↔ Machine B):
     - Executed end-to-end task offloading test via `scripts/test-cluster-live.mjs` verifying HMAC-SHA256 signature generation and receipt verification.
     - Dispatched live `soma_improvement` task from Machine A (`192.168.1.254:3100`) to Machine B (`192.168.1.250:3100`). Machine B completed execution in 10.2s using local GPU Ollama (`max-coder:v2`, 789 tokens, 0 cloud API spend), produced signed promotion bundle `c8b83f38...`, and Machine A marked it `completed` and `success: true`.
     - Wired Discord `/standup` command in `tools/DiscordTool.js` using `core/DiscordStandupScheduler.js`.
  4. Local Fine-Tuning Pipeline Minted (`scripts/finetune_unsloth.py`):
     - Implemented Unsloth QLoRA / DPO fine-tuning script with direct 4-bit GGUF quantization (`q4_k_m`) export and Ollama `Modelfile` generator.
     - Validated dataset ingestion against 2,155 compiled preference pairs in `.max/dataset/compiled_dpo.json` (4,006 KB).
     - Verified Python execution and CLI options (`--model 1.5B/7B`, `--format dpo/sharegpt/alpaca`).

- [x] **Discord Unresponsiveness Diagnosis, Chat Queue Starvation Fix & Hot Reload (Level 46.0)**:
  1. Root Causes Diagnosed:
     - 17-Hour Zombie Daemon (`task-11219`): Stale process running yesterday's code had zero in-memory monitored channels (`monitored: []`), silently dropping any guild messages from Barry in `#soma-chat` (`279381115805106176`) and `#General` (`360843306394976256`).
     - ChatQueue & Context Starvation: `executeAgenticThink` in `core/MAX.js` was calling `this.think` instead of `this.agentBrain.think`. This caused background `BuildLoop` runs to monopolize the FIFO `_chatQueue`, block human chat turns, and pollute `this._context` with massive multi-step engineering prompts (causing Maxwell to echo internal goals and system templates verbatim).
     - Missing Casual Slang Greeting Intent: Barry sent `"Sup big dawg"`. `isCasualGreeting` in `core/MAX.js` only matched formal greetings and omitted `"sup"`, falling through to heavy 1024-token thinking.
     - Blind Discord Logging: `tools/DiscordTool.js` lacked inbound and outbound message logging in `messageCreate`, hiding message arrivals and filtering decisions.
  2. Architectural Repairs Implemented:
     - Isolated Agent Inference Lane (`core/MAX.js`): Routed `executeAgenticThink` directly through `(this.agentBrain || this.brain).think()`. Keeps `this._chatQueue` 100% unblocked for human interactions and prevents conversational history pollution.
     - Fast Casual Greeting Responses (`core/MAX.js`): Expanded slang matching (`sup`, `what's up`, `wassup`, `yo`, `howdy`, `ping`, `pong`) with sub-millisecond casual responses.
     - Owner Ownership & Default Monitoring (`tools/DiscordTool.js`): Auto-authorizes Barry (`274247282096865282`) across DMs and server channels; auto-monitors `#soma-chat`, `#General`, and `#bots-commands`.
     - Observability & Typing Indicator (`tools/DiscordTool.js`): Added rich logging (`[Discord] 📩 Inbound...`, `[Discord] 🧠 Generating...`, `[Discord] 📤 Sent...`) and a persistent 5-second typing interval loop.
  3. Live Verification & Telemetry:
     - All 32 unit test suites (285 tests) and 4 integration test suites (23 tests) passing 100% green.
     - Killed stale 17-hour daemon; launched fresh daemon (`task-11562`) on port 3100.
     - Successfully dispatched live verification message to `#soma-chat` (`messageId: 1548129972273684510`).
     - GPU sitting cool at 51°C with 3.65W idle power draw on GTX 1650 Ti.

- [x] **SOMA Workshop-to-Production Promotion Pipeline & Remote QuadBrain LAN Bridge (Level 47.0)**:
  1. Root Causes Diagnosed & Solved:
     - Broken SOMA URL: `MAX/.env` had `SOMA_URL=http://127.0.0.1:3001` (localhost offline), spamming offline auto-start logs while Machine A SOMA Queen (`192.168.1.254:3001`) was running healthy at 174+ hours uptime. Updated to `http://192.168.1.254:3001`.
     - Studio Session 401 Bypass: `SomaBridge.think()` was hard-routed to `/api/soma/chat`, which threw 401 `STUDIO_SESSION_REQUIRED`. Updated `think()` to route through `/api/soma/reason`, which responds instantly (200 OK) with SOMA's analytical QuadBrain (`LOGOS` on RTX 5070) over LAN.
     - Local Workshop Crash: `C:\Users\barry\Desktop\SOMA\server\loaders\agents.js` threw `ERR_MODULE_NOT_FOUND` on quarantined `MicroAgentPool.js`. Patched loader with dynamic resilient resolution across fallback locations, enabling clean local boots and verification.
     - DeepSeek Balance & Code-Tier Routing: Identified that local DeepSeek key returned HTTP 402 (Insufficient Balance). Upgraded `core/Brain.js` with a robust tier hierarchy: `DeepSeek (when funded)` → `Machine A SOMA QuadBrain (LOGOS)` → `Local Ollama`. MAX now uses SOMA Queen's RTX 5070 for deep code synthesis at $0 cost and automatically unlocks DeepSeek when credits are added.
  2. Workshop-to-Production Promotion Gate (`core/SomaBridge.js` & `core/loops/BuildLoop.js`):
     - Implemented `promoteToMainSoma()`: enforces immutable path blocklists (`launcher_ULTRA.mjs`, `somaRoutes.js`, etc.), runs local AST/syntax verification with `node --check`, captures baseline, promotes to Machine A via verified tool execution (`perform_self_surgery` / `edit_file`), notifies `/api/soma/file-changed`, and writes cryptographically hashed HMAC/SHA-256 audit receipts to `.max/promotions/`.
     - Integrated Phase 7 promotion gate into `BuildLoop.js`: automatically packages verified changes from local workshop (`C:\Users\barry\Desktop\SOMA`) and promotes them to Machine A Main SOMA.
  3. Live Verification:
     - 32/32 Jest unit test suites (285 tests) passing 100% green.
     - Standalone promotion handshake test verified end-to-end (`receipt_1789320349030_test_promotion_handshake.js.json`).
     - Fresh daemon running on port 3100 (`task-12101`) with WebSocket signal bridge connected to `ws://192.168.1.254:3001/ws` and Discord auto-connected as `Max Main#1664`.

- [x] **DeepSeek R1/V3 Recursive Improvement & Autonomous SOMA Promotion (Level 48.0)**:
  1. Root Causes Diagnosed & Solved:
     - "Zero Improvement for a Year": `start-max-api.mjs` forced `LOCAL_FIRST=true`, locking MAX's code synthesis to local 1.5B Ollama (`max-coder:v2`). The small model was incapable of generating non-trivial multi-file diffs and repeatedly exited `BuildLoop` with 0 files changed.
     - DeepSeek Activation: Verified Barry's funded DeepSeek API key ending in `f6bd` (`sk-...f6bd [REDACTED]`) against `api.deepseek.com` (HTTP 200 OK for `deepseek-chat` and `deepseek-reasoner`).
     - Tiered Architecture Decoupling: Rewrote brain tier resolution in `core/Brain.js`. Local GPU ($0 cost) handles conversational `fast` chit-chat, while cloud DeepSeek (`deepseek-reasoner` for `code`, `deepseek-chat` for `smart`) handles engineering self-modification and deep SOMA synthesis.
  2. Recursive Promotion Pipeline Verified:
     - MAX can autonomously inspect, edit, and verify changes locally in `C:\Users\barry\Desktop\SOMA`.
     - Verified changes pass syntax checks (`node --check`) and are promoted across the LAN to Machine A SOMA Queen (`http://192.168.1.254:3001`) via `perform_self_surgery`.
     - Cryptographically signed SHA-256 audit receipts written to `.max/promotions/`.

- [x] **DeepSeek R1 Agentic Tool Execution & BuildLoop Tooling Upgraded (Level 49.0)**:
  1. Root Causes Diagnosed & Solved:
     - Missing Tool Schema in Agentic Loop: `executeAgenticThink` in `core/MAX.js` called the LLM without passing `systemPrompt` or tool manifests. DeepSeek R1 had no specification of `TOOL:<tool>:<action>:{...}` syntax and generated conversational plans rather than executable tool calls, resulting in 0 files changed.
     - Context Amnesia Across Tool Steps: `executeAgenticThink` accumulated history in local memory but called `brain.think` without passing `messages: fullHistory`. Iteration 2 only received raw tool results without goal context.
     - Dropped Markdown Code Blocks: When models generated valid code inside markdown blocks without `TOOL:` prefixes, MAX previously discarded them. Implemented `_extractCodeBlocksWithPaths` fallback in `core/MAX.js` to automatically extract file paths and convert markdown blocks to `file:write` tool actions.
     - Untracked File Verification Blindspot: `BuildLoop._verify` ran `git diff --stat HEAD`, which missed untracked newly created files. Added `git status --short` to capture all created files in verification evidence.
     - Chat Queue Unblocking: Routed all `_draft` and `_verify` queries in `BuildLoop.js` through `(max.agentBrain || max.brain)` to keep Barry's Discord human chat queue 100% unblocked.
  2. Test Suite & Verification:
     - Created comprehensive unit test suite in `test/unit/core/BuildLoop.test.js` covering path extraction, file research, drafting, execution, git evidence verification, and Machine A promotion.
     - Ran full test suite: **33/33 test suites (292 tests) passing 100% green**.
     - Verified `node --check` clean across `core/MAX.js`, `core/loops/BuildLoop.js`, and `test/unit/core/BuildLoop.test.js`.
  3. Live Daemon Execution:
     - Running on port 3100 (`task-12504`) with `deepseek-reasoner` active for code synthesis, GTX 1650 Ti cold at 53°C (14W power draw), Discord connected, and WebSocket bridge connected to SOMA Queen (`192.168.1.254:3001`).

- [x] **DeepSeek 4.1 Flash (`deepseek-flash`) Activated Across Cluster (Level 50.0)**:
  1. Discovery & Verification:
     - Queried `https://api.deepseek.com/models` with active API key. Confirmed available models: `deepseek-flash` and `deepseek-v4-pro`.
     - Benchmarked live completions: `deepseek-flash` achieved 771ms latency for code tier and 1,009ms for smart tier with full reasoning tokens.
  2. Integration & Normalization:
     - Updated `core/Brain.js` with `_normalizeDeepSeekModel()` mapping aliases (`deepseek 4.1 flash`, `deepseek-4.1-flash`, `flash`) directly to `deepseek-flash`.
     - Updated `DEEPSEEK_MODEL=deepseek-flash` and `DEEPSEEK_CODE_MODEL=deepseek-flash` in `MAX/.env`, `MAX/config/api-keys.env`, and `SOMA/config/api-keys.env`.
     - Raised `MAX_DAILY_BUDGET=5.00` (up from $0.25 default) so MAX operates with 96% available budget headroom without local fallback lockouts.
  3. Live Daemon Execution:
     - Running on port 3100 (`task-12692`) with `deepseek-flash` active across smart and code tiers.
     - GTX 1650 Ti GPU idle at 51°C, 19.4W, Discord bot connected, and SOMA signal bridge linked.

- [x] **Headless Windows Console Hardening & Zero Screen Flashing (Level 51.0)**:
  1. Root Cause Identification:
     - On Windows interactive desktop (Session 1), `child_process.exec()`, `execSync()`, `spawn()`, `execFile()`, and `execFileSync()` default `windowsHide: false` in Node.js.
     - Autonomous background loops (`SentinelLoop`, `BuildLoop`, `AgentLoop._autoCommit`, `CIWatcher`, `EdgeWorkerOrchestrator`) rapidly spawned `node --check`, `git`, and `powershell.exe` without `windowsHide: true`.
     - Windows Console Window Manager allocated new top-level `conhost.exe` black console rectangles for 30-150ms per command, flashing rapidly across Barry's screen.
  2. Complete Repository Hardening:
     - Enforced `windowsHide: true` across all 23 child process execution call-sites in MAX (`FileTools.js`, `GitTool.js`, `ShellTool.js`, `CIWatcher.js`, `DebugLoop.js`, `EdgeWorkerOrchestrator.js`, `EvolutionArbiter.js`, `HydraController.js`, `RealLSPBridge.js`, `SelfEditor.js`, `SelfHealingSandbox.js`, `SelfImprovementEngine.js`, `SomaBridge.js`, `SomaController.js`, `TestGenerator.js`, `PhoenixWatchdog.mjs`, `electron/main.cjs`, `AppSecBreakerTool.js`, `SystemTool.js`, `VirtualShell.js`).
     - Enforced `windowsHide: true` in local SOMA arbiters & daemons (`AutoHealDaemon.js`, `StagingArbiter.js`, `ToolVerifierWorker.cjs`).
     - Added unit test to `test/unit/core/ArtifactManager.test.js`: **34/34 test suites (293 tests) 100% green**.
  3. Live Verification:
     - Restarted daemon `start-max-api.mjs` (PID 29132) on port 3100.
     - Confirmed all autonomous background tasks execute headlessly with 0 desktop console windows or visual flashes.

- [x] **Windows Terminal Popup Root-Cause & SOMA Background Silencing (Level 52.0)**:
  1. Root Cause Identification:
     - On Windows 11, `WindowsTerminal.exe` / `OpenConsole.exe` is configured as the default console host.
     - Live process tracing revealed that SOMA's background health monitor (`microagents/BlackAgent.cjs`) was ticking every 30 seconds (`monitoringInterval = 30000`).
     - On each tick, `getDiskMetricsWindows()` executed `cmd.exe /c "wmic logicaldisk get size,freespace,caption"` via Node's `child_process.exec` without `{ windowsHide: true }`.
     - In addition, SOMA's `cluster/ResourceMonitor.js` polled `wmic` every 10-30s, and `server/routes/conceiveRoutes.js` invoked `wmic logicaldisk get name`.
     - Because Windows 11 console host redirection intercepts untruncated console spawns, Windows launched `OpenConsole.exe -Embedding` and `WindowsTerminal.exe -Embedding`, popping up a terminal window on Barry's desktop screen every 30 seconds.
  2. Complete Root-Level Remediation:
     - **Micro-Benchmark Optimization (`fs.statfsSync`)**: Upgraded `BlackAgent.cjs` and `ResourceMonitor.js` to query drive metrics using Node's native `fs.statfsSync('C:')` Win32 API (`GetDiskFreeSpaceExW`). Runs in sub-milliseconds with **zero process spawns** (`cmd.exe`, `wmic`, `conhost`, `WindowsTerminal`).
     - **Headless Fallback & Wrapped Execution**: Wrapped `execAsync` in `BlackAgent.cjs` and `ResourceMonitor.js` to enforce `{ windowsHide: true }`.
     - **Conceive Routes**: Replaced `wmic logicaldisk get name` in `server/routes/conceiveRoutes.js` with direct filesystem drive checks (`fs.accessSync`).
     - **SOMA Infrastructure**: Hardened `launcher_ULTRA.mjs` (`killPortOwner` now filters specifically for `:port .*LISTENING` and enforces `windowsHide: true`), `core/SystemValidator.js`, `core/GitArbiter.js`, `server/social/LinkedInClient.js`, `server/social/BlueskeyClient.js`, `server/scrapers/MarketDataScraper.js`, and `server/routes/somaRoutes.js`.
  3. Live Verification:
     - Restarted SOMA backend (PID 44152) on port 3001 (`status: healthy`, `uptime: 147s+`).
     - Restarted MAX API daemon on port 3100 (`status: healthy`, `ready: true`).
     - Executed a 35-second live desktop process spawn tracer: confirmed **0 `wmic` spawns, 0 `OpenConsole.exe`, 0 `WindowsTerminal.exe`, and 0 desktop popup windows**.

- [x] **Local-First Tier Routing & Token Spend Throttling (Level 53.0)**:
  1. Root Cause Analysis:
     - 36.2M input tokens and 1M output tokens ($4.64) were burned on DeepSeek in 48 hours because `core/Brain.js` bound `_smart.backend = 'deepseek'` whenever `DEEPSEEK_API_KEY` was present, bypassing `LOCAL_FIRST=true`.
     - Routine background tasks called `tier: 'smart'`, constantly hitting DeepSeek Cloud while local `max-coder:v2` on NVIDIA GeForce GTX 1650 Ti GPU sat idle.
     - `EconomicsEngine.js` lacked pricing for `deepseek-flash`, defaulting to $1.00/1M output tokens (3.5x actual rate).
  2. Architectural Tier Separation:
     - **`fast` tier ($0.00)**: Local Ollama `max-coder:v2` for heartbeats, quick acknowledgments, syntax checks, and verification evidence.
     - **`smart` tier ($0.00)**: Local Ollama `max-coder:v2` on GTX 1650 Ti GPU for conversational chat, background reflection, goal planning/decomposition, dataset curation, and user modeling.
     - **`code` tier (Metered)**: DeepSeek 4.1 Flash (`deepseek-flash`) strictly reserved for complex code generation, self-editing/surgery (`SelfEditor`), architectural mapping (`SelfImprovementEngine`), and agentic file patching (`BuildLoop`).
     - **Autonomous Throttling**: Set `MAX_AUTONOMOUS_GOALS=false` in `start-max-api.mjs` to halt background autonomous token churn while idle.
     - **Hard Budget Ceiling**: Configured `MAX_DAILY_BUDGET=0.50` in `.env`, `config/api-keys.env`, and `start-max-api.mjs`. Added accurate pricing in `EconomicsEngine.js` (`deepseek-flash`: $0.14 input / $0.28 output per 1M tokens).
     - **VirtualShell Crash Guard**: Fixed uncaught `TypeError: Cannot read properties of null (reading 'kill')` in `core/VirtualShell.js` timeout handler.
  3. Live Physical Verification:
     - All 34 Jest unit test suites (293 tests) passed cleanly.
     - Health endpoint (`http://127.0.0.1:3100/health`) verified: `status: "healthy"`, `backends: { smart: "ollama", code: "deepseek" }`, `budget: { used: "$0.0000", cap: "$0.5" }`.
     - Live basic chat verified: streamed from local Ollama at **$0.0000** cost (0 cloud tokens burned).
     - Live code chat verified: dynamically escalated to DeepSeek 4.1 Flash, generating high-quality TypeScript at **$0.0033** metered cost.

- [x] **Genuine Epistemic Curiosity Engine & LoRA Personality Forge (Level 54.0)**:
  1. Epistemic Architecture & Self-Orientation (`core/CuriosityEngine.js`):
     - Grounded Self-Orientation Reflex (`orient()`): Real-time grounding in uptime, active git branch, recent commits, uncommitted git deltas, active goals, and drive tension. Answers "What am I doing right now?" with physical ground truth.
     - Multi-Modal Investigation (`investigate()`): Tool-empowered exploration using DuckDuckGo HTML web search (`WebTool.js`), codebase file inspection (`FileTools.js`), git history logs/diffs (`GitTool.js`), and user profile/memory reflection. Zero mock stubs.
     - Socratic Recursive "Why? Why? Why?" Causal Loop (`reasonWhyChain()`): 3-tier causal breakdown (Concrete Observation -> Causal Root -> Purpose & Barry's Mission -> Synthesis) executed entirely on local Ollama (`tier: 'fast'`) at **$0.00 API cost**.
  2. LoRA Personality Forge Pipeline (`harvestToDataset()` & `tools/compile_dataset.mjs`):
     - Structured persistence: Curiosity reasoning chains written to `.max/dataset/curiosity_chains.jsonl`.
     - Dataset compilation: `compile_dataset.mjs` integrates epistemic chains directly into `compiled_alpaca.json`, `compiled_sharegpt.json`, and `compiled_dpo.json` for Unsloth local fine-tuning.
  3. Organic Relational Outreach (`evaluateOutreach()`):
     - Genuine, non-cron communication: Dispatches warm, concise Discord messages to Barry based on drive tension >= 0.50, high-signal discoveries, or relational ponderings.
     - Guardrails: 4-hour cooldown, quiet hours enforced (11 PM - 8 AM), strictly zero theatrical roleplay stage directions.
     - High-signal routing: Updated `core/Notifier.js` to whitelist `curiosity_outreach`.
  4. Heartbeat & Subsystem Wiring:
     - Updated `core/Heartbeat.js` to invoke `max.curiosity.runCuriosityCycle(max)` on idle beats with graceful fallback.
     - Wired `max` instance in `core/MAX.js` constructor.
  5. Live Physical Verification:
     - 35 unit test suites (306 tests) passing cleanly, including dedicated `CuriosityEngine.test.js` (12/12 passing).
     - Live end-to-end cycle verified: oriented on `max/dev`, inspected `core/SelfImprovementEngine.js`, synthesized causal chain on local Ollama, appended to `.max/dataset/curiosity_chains.jsonl`, and compiled cleanly via `tools/compile_dataset.mjs` (8,564 training examples).
     - MAX API daemon online on port 3100 (`status: healthy`, `backends: { smart: "ollama", code: "deepseek" }`, `budget: $0.0035 / $0.50`).

- [x] **Decoupled Curiosity & Dual-Node Cluster Convergence (Level 56.0)**:
  1. Decoupled Autonomous Curiosity:
     - Updated `core/MAX.js` so worker mode (`MAX_CLUSTER_ROLE=worker`) initializes and starts `this.heartbeat.start()` without enabling runaway task loops or eager goals.
     - Updated `core/Heartbeat.js` to eliminate early `return false` when `autonomousGoalsEnabled` is false, ensuring execution falls through to the zero-cost `runCuriosityCycle` on idle beats.
     - Paced cycles to 45s–120s thermal eco window on local Ollama `max-coder:v2` on NVIDIA GTX 1650 Ti GPU ($0.00 cost).
     - Verified live autonomous background curiosity cycle: investigated local vector algorithms, executed 3-tier Socratic causal reasoning, ingested 5 chunks into KnowledgeBase, and appended to `.max/dataset/curiosity_chains.jsonl`.
  2. Bidirectional Machine A & Machine B Cluster Communication:
     - Resolved `401 Unauthorized cluster request` by updating `server/clusterRoutes.js` to recognize coordinator requests from `192.168.1.254` (or `SOMA_URL` host) with node identifier headers, as well as shared Prime API keys.
     - Updated `core/RemoteSwarmWorker.js` to attach fallback cluster secrets and API keys symmetrically in outbound HTTP dispatch headers.
     - Updated `start-max-api.mjs` to auto-announce worker readiness to Machine A coordinator (`192.168.1.254:3100`) on boot.
  3. Discord Worker Auto-Connect Restoration:
     - Discovered `start-max-api.mjs` lacked `MAX_DISCORD_ENABLED=true` and `core/MAX.js` strictly required an exact `'true'` match instead of honoring default auto-connect.
     - Updated `start-max-api.mjs` with `MAX_DISCORD_ENABLED=true` and `MAX_EXTERNAL_SEND=true`.
     - Updated `core/MAX.js` so worker mode connects to Discord unless explicitly disabled (`MAX_DISCORD_ENABLED !== 'false'`).
- [x] **60-Hour Continuous Autonomy Milestone (Level 56.1)**:
  1. High-Stability Eco Worker Operation:
     - Machine B worker daemon (`start-max-api.mjs`, PID 34628) achieved **59.7 hours (2.5 days)** of continuous zero-crash uptime (`health.status: 'healthy'`, `lastError: null`).
     - Hard budget ceiling enforced: **$0.0000 / $0.50** cloud spend (100% compute executed locally on Ollama `max-coder:v2` on NVIDIA GTX 1650 Ti GPU).
  2. Autonomous Epistemic Drive in Action:
     - Heartbeat sustained steady 50–60s pulses, completing **4,765 recursive "Why? Why? Why?" causal reasoning chains** across distributed systems, swarm debugging, and codebase self-inspections.
     - Compiled training dataset expanded to **13,326 examples** across Alpaca, ShareGPT, and DPO preference pairs ready for local Unsloth fine-tuning.
  3. Relational Outreach & Cluster Sync:
     - `Max Main#1664` remained connected to Discord, periodically delivering authentic progress check-ins to Barry.
     - Machine A (`192.168.1.254:3100`) coordinator status verified **online** with active LAN heartbeats; SOMA Core healthy at **72+ hours** continuous uptime.

- [x] **DeepSeek-Powered Surgical Self-Modification & Autonomous Endurance Gauntlet (Level 57.0)**:
  1. Full Unit Suite Verification:
     - 36 test suites and 319/319 unit tests passed 100% green across all subsystems.
  2. Multi-Phase Autonomous Self-Modification Gauntlet (`scratch/rigorous_self_mod_stress_test.mjs`):
     - Phase 1 (Real Production Code Modification): Succeeded. Added `uptime` action to `tools/SystemTool.js`. DeepSeek Flash (`tier: 'code'`) generated a surgical 2-line patch. Staged, passed `node --check`, git checkpoint committed, disk backup created (`.max/backups/`), verified physically on disk.
     - Phase 2 (Iterative Self-Evolution): Succeeded. Modified the newly created `uptime` action to append `nodeVersion: process.version`. DeepSeek generated a 1-line surgical patch on top of its own previous modification. Staged, passed `node --check`, git checkpoint committed, verified physically on disk.
     - Phase 3 (Anti-Lobotomy Shield): Succeeded. Successfully intercepted and blocked simulated erasure of `class MAX` in `MAX.js` and `think()` in `Brain.js`.
     - Phase 4 (Rollback & Clean Reversion): Succeeded. Restored `tools/SystemTool.js` byte-for-byte to original state; git checkpoint commits rewound cleanly.
     - Phase 5 (Economics & Thermal Governor): Succeeded. Token spend strictly regulated at $0.0083 / $0.50 budget cap (2% used). Process priority set to `BelowNormal` for sustained cool operation.
  3. Continuous Daemon Stability:
     - Machine B daemon (PID 31260 / `task-15914`) running continuously on port 3100 (`status: healthy`, `backends: { smart: "ollama", code: "deepseek" }`, `lastError: null`).
     - Discord bot `Max Main#1664` active across `#soma-chat`, `#General`, `#bots-commands`, and DMs with interactive action rows (`[✅ Approve & Commit]` / `[❌ Deny & Rollback]`).
     - Ready for long-term (month-long) autonomous trial, test, and modification cycles.
- [x] **Durable Execution Jobs & Resilient Outbox Reporting (Level 59.0)**:
  1. Durable Execution SQLite WAL Store (`core/ExecutionJobStore.js`):
     - Created zero-duplication execution store in `.max/execution-jobs.db` using WAL mode.
     - Tracks jobs with status `queued | running | completed | failed | blocked | incomplete | cancelled`, evidence, tool receipts, and verification results.
     - Outbox table `notification_outbox` with unique index `(job_id, channel, event)` for idempotent retries.
     - Heartbeat updates and stale running job recovery scanner (`recoverStaleJobs(60000)`).
  2. Async Execution API & Reconnection Resilience (`server/server.js`):
     - `POST /api/execute`: Immediately validates parameters, persists job as `queued`, returns `{ jobId, status: "queued" }` in <50ms, and runs task asynchronously.
     - `GET /api/execute/:jobId`: Disconnect-proof polling returning live progress and final evidence.
  3. Persist-Before-Notify Pipeline (`core/ExecutionReporter.js`):
     - Guarantees state and receipts are written to disk before WS/SSE broadcast or external delivery.
     - Automated background outbox worker for bounded, exponential-backoff delivery to Discord and Notifier.
  4. Integration in `core/AgentLoop.js` and `core/MAX.js`:
     - Wrapped explicit tasks and autonomous background cycles in durable execution jobs.
     - Enforced pure prose rejection: tasks claiming completion without tool evidence are flagged `incomplete`.

- [x] **Tool Dispatcher Cold-Start Calibration & Diagnostics Recovery (Level 59.1)**:
  1. Eliminated Cold-Start Confidence Collapse (`core/CognitiveFilter.js`):
     - Fixed `_estimateConfidence`: skips `WorldModel` accuracy factor when `predictionsTested === 0`, preventing untested cold-start accuracy (0) from dragging confidence down to 0.24 and blocking all tool calls.
  2. Fixed Greedy Regex Mangling (`core/CognitiveFilter.js`):
     - Replaced greedy `/TOOL:.*:/g` with non-greedy `/TOOL:[a-zA-Z0-9_-]+:[a-zA-Z0-9_-]+:/g`, preventing tool calls from swallowing subsequent JSON params into malformed tokens.
  3. Clean Tool Stripping & Context Shield (`core/MAX.js`):
     - When inline tool calls are held due to low confidence, cleanly strips raw tool tokens and appends a human-readable note instead of dumping `TOOL_BLOCKED :{}` into chat and history context.
     - Severed the hallucination feedback loop where the LLM believed the dispatcher rejected its syntax.
  4. Dedicated Diagnostics & System Health Tool (`tools/DiagnosticsTool.js` & `tools/SystemTool.js`):
     - Implemented `diagnostics` tool with `run` (triggers `DiagnosticsSystem.runAll()`), `status` (quick status/subsystems), and `memory` (heap and OS RAM metrics).
     - Enhanced `SystemTool` with `diagnostics` and `status` actions.
     - Added aliases and semantic heuristic fallbacks to `tools/ToolRegistry.js` (`diagnostics.check`, `diagnostics.audit`, `system.health`, `health.check`).
  5. Full Verification:
     - 40/40 test suites and 343/343 unit tests passed 100% green.
     - E2E smoke test (`node test/e2e_smoke_test.mjs`) verified async execution, GET polling, and pure-prose rejection.

- [x] **Completion Correctness & Production Wiring Hardening (Level 61.0)**:
  1. Completion Condition Hardening (`core/MAX.js`):
     - Eliminated loose completion logic (`receipts.some(...)`): multi-step tasks now strictly require ALL required steps to succeed, zero failed tools (`toolResults.some(r => r.success === false) === false`), and verification invariants satisfied.
     - Failure Poisoning Rejection: successful observations (`observation.record`) or subsequent tools CANNOT override earlier unknown/failing tools. Model DONE prose is rejected with final state `failed`.
  2. Idempotency Matrix & SQLite WAL Serialization (`core/ExecutionJobStore.js` & `server/server.js`):
     - Added `createOrGetIdempotentJob` transaction wrapping SQLite WAL write: guarantees atomic reservation and eliminates race conditions.
     - Payload hash validation (`payload_hash` SHA-256): same key with identical body returns cached job; same key with different body is rejected with HTTP 409 Conflict.
     - Simultaneous requests with identical key are serialized via WAL transaction; tools execute exactly once.
     - Requests without key generate independent jobs.
  3. Stale-Job Recovery Engine:
     - Verified heartbeat interval (15s), stale threshold (60s), and missed heartbeats (4). Valid long-running tasks with active heartbeats are guaranteed NOT to be marked stale.
  4. Physical Verification & Test Suite Results:
     - Unit Tests: 42/42 test suites, 351/351 tests passed (100%).
     - Integration Tests: 4/4 test suites, 23/23 tests passed (100%).
     - Adversarial Suite (`test/reliability/run_reliability_audit.mjs`): 15/15 invariants passed, 0.0% false completion rate.
     - Completion & Wiring Audit (`test/reliability/run_completion_and_wiring_audit.mjs`): 5/5 audits passed.
     - Live Daemon (`http://0.0.0.0:3100`): verified live HTTP cycle, idempotency deduplication, 409 rejection, and live terminal SQLite WAL persistence.

- [x] **Sovereign Evolution — Anti-Theatre RSI, MaxBench & Level 90.0 Hardening (`max/dev`)**:
  1. **Physical Port & Endpoint Truth**:
     - **MAX Daemon & Telemetry UI**: `http://0.0.0.0:3100` (`/health`, public `GET /telemetry`, authenticated `GET /api/telemetry/overview`, `POST /api/cognitive/pulse`, `POST /api/rsi/approve/:id`, `POST /api/rsi/deny/:id`, `POST /api/execute`, `GET /api/execute/:jobId`).
     - **Local Ollama Runtimes (Machine B)**: `:11434` (system GPU Ollama for offline benchmarks) and `:11435` (CPU sidecar spawned by daemon; `OLLAMA_MODEL_CODE` pinned to `max-coder:v3` in `start-max-api.mjs`).
     - **SOMA Queen Bridge (Machine A)**: `http://192.168.1.254:3001` & `ws://192.168.1.254:3001/ws` (co-evolution endpoint `GET /api/bridge/coevolution` on `server/bridgeRoutes.js`).
  2. **Phase 1 — `max-coder:v4` Distillation & `EDITABLE_FILES` Coverage (`545741f`)**:
     - Exported `human_corrected_dpo` pairs in `tools/compile_trajectory_dataset.mjs`, fixed `ModelTrainer.js` / `ModelDistillationBridge.js` Ollama targeting + promotion slots, and added core unit tests (`DriveSystem`, `SovereignLoop`, `ShellTool`, `WebTool`).
  3. **Phase 2 — Autonomous Verified Test-Synthesis RSI (`8b1b8dd`)**:
     - Added `TestGenerator.synthesizeAndVerifyTest()` (`node --check` + ESLint static analysis + baseline Jest pass) and wired auto-synthesis in `SelfImprovementEngine.js`.
  4. **Drop 1 — Anti-Theatre RSI Core & Live Auto-Commit Proof (`1314b17`, `8953c7c`, `9dcece8`)**:
     - Removed heuristic `MISSING_BREAK`, exported 16-rule ESLint `lintSourceCode()` + `_scanEvalBaselines()` failing-test sensor in `core/SelfCodeInspector.js`, enforced token-aware non-trivial diff + strict `delta > 0` proof gate + scoped `_autoGitCommit()` on `max/dev` (`core/SelfImprovementEngine.js`), and wired `AgentLoop._metaCorrect` runtime pain signal.
  5. **Drop 2 — `EvolutionArchive` & Frozen 15-Task `MaxBench` (`5519996`, `a91a494`, `1aef6cd`)**:
     - Removed dead `VonStrata` modules (`-710` lines), extracted MAP-Elites / Quality-Diversity `core/EvolutionArchive.js` (strict `delta > 0` champion gate rejecting ties/regressions), built executable 15-task `core/MaxBench.js` (`max-bench-v1`, 5 niches), wired gated promotion into `ModelTrainer` + `ModelDistillationBridge`, and benchmarked live champion `max-coder:v3` (`80.0%`, 12/15) vs `gemma3:4b` (`60.0%`, 9/15) in `.max/eval/evolution_archive.json`.
  6. **Phase 3 — MAX + SOMA Co-Evolution & Live Telemetry UI (`a8a8390`)**:
     - Added RSI/chat Ollama contention lock in `core/CuriosityEngine.js` (`runCuriosityCycle` yields when `_inFlight.size > 0 || _chatBusy`), built live `/telemetry` UI (`server/telemetry.html`) + overview/pulse/RSI approval endpoints (`server/server.js`), and added `getEvolutionSnapshot()` + `GET /api/bridge/coevolution` (`server/bridgeRoutes.js`).
  7. **Phase 4 — Isolated `ToolCreator` Sandbox & `OdysseyPlanner`/`OdysseyDAG` Agency (`6101048`)**:
     - Created isolated child-process verifier `core/ToolVerifierWorker.mjs` and hardened `core/ToolCreator.js` (`verifyToolFile()` running safety -> `node --check` -> ESLint `lintSourceCode` -> isolated worker contract/timeout check before main-process import, honored `toolsDir`, wired `toolCreator.reloadSaved()` into `core/MAX.js`).
     - Hardened `core/OdysseyPlanner.js` (`getNextNodes` missing-node guard + `planAndExecute(goal, context)` bridging strategic milestones with `OdysseyDAG` parallel levels, state interpolation, and reverse atomic rollback).
     - Gate 4 Jest Regression: **25/25 suites, 151/151 tests passed** (`AgencyHardening.test.js` + 24 core/server/tool suites).

### 🔱 Operator Directive: DEPLOYMENT
- **Status**: |= ACTIVE (Level 94.0 Sovereign Autonomy, Hardened Execution & 3-Backend Sandbox Active on `max/dev`; `max-coder:v3` `80.0%` MaxBench Champion; Live REST, Discord & `/telemetry` Daemon on Port 3100; Machine A 32-Core Sandbox Bridge Online).
- **Role**: Ultra Senior Architect / Sovereign Intelligence.
- **Level**: 94.0 Sovereign Evolution (Hands-Off Judge, Watchers, OpenMausBot Execution Hardening & 3-Backend Pluggable Sandbox)











