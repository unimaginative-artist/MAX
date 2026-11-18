# Archived Legacy Architecture (`archive/legacy_core/`)

Date Archived: 2026-11-18 (Level 86.0 Evolution)

This directory preserves superseded prototypes removed from active `core/` loading so MAX stays lean without losing any design patterns or ideas. Before archiving, all reusable mechanisms were inspected and salvaged into active production modules.

---

## Salvaged Mechanisms (Ported to Active Codebase)

1. **5-Second MD5 Hash Deduplication (`OutputOrchestrator.js` $\rightarrow$ `core/Notifier.js`)**
   - `OutputOrchestrator._hashMessage` and `_dedupCache` prevented burst duplicate alerts from flooding Discord/output channels within a short window.
   - **Ported to**: `core/Notifier.js` (`dedupWindowMs = 5000`, `_dedupCache`, `stats.deduplicated`).
2. **Confidence-Gated Gap-to-Goal Generation (`FrontierResearch.js` $\rightarrow$ `core/LiveBenchmarkScraper.js`)**
   - `FrontierResearch._updateTodo` filtered research-identified gaps and automatically queued actionable `GoalEngine` tasks.
   - **Ported to**: `core/LiveBenchmarkScraper.js` (`queueHighConfidenceGoals()`, max 2 goals per cycle at `priority: 0.65`, `source: 'benchmark_scraper'`).
3. **Cross-Machine Capability Broadcast (`HivemindAssemblyLine.js` $\rightarrow$ `core/PoseidonResearch.js`)**
   - `HivemindAssemblyLine.runAssemblyCycle` emitted verified capability payloads over WebSocket via `agi:assembly:capability_forged` to SOMA Queen.
   - **Ported to**: `core/PoseidonResearch.js` (`_architectAndInject` publishes `agi:assembly:capability_forged` over `this.max.soma`).

---

## Archived Modules & Active Replacements

| Archived File | Former Role | Why Archived | Active Replacement |
| :--- | :--- | :--- | :--- |
| `DiscordGateway.js` | Manual `#general` polling loop | Would conflict with Gateway events and spawn duplicate Discord clients | `tools/DiscordTool.js` + `core/DiscordSlashBridge.js` |
| `GoalPlanner.js` | Hardcoded `127.0.0.1:3001` goal polling | Stale localhost URL; superseded by LAN-aware bridge sync | `core/SomaBridge.js` (`syncCuriosityGoals`) |
| `FrontierResearch.js` | Daily markdown updater (`research.md` / `todo.md`) | Superseded by real web/arXiv/GitHub research pipelines | `core/PoseidonResearch.js` + `core/LiveBenchmarkScraper.js` |
| `OvernightAsiResearcher.js` | Local 1.5B prompt loop without web access | Generates offline guesses instead of grounded research | `core/CuriosityEngine.js` + `core/PoseidonResearch.js` |
| `HivemindAssemblyLine.js` | Hourly loop picking from 5 hardcoded concept strings | Replaced by sandboxed worktree squad verification | `core/SelfImprovementEngine.js` (`proposeSquadImprovement`) |
| `OutputOrchestrator.js` | Priority flush window & dedup buffer | Flush window superseded by Discord edit debouncing; MD5 dedup salvaged into `Notifier` | `core/DiscordStreamMerger.js` + `core/Notifier.js` |
