# Foreman Activation Handoff & Checklist (Machine B)

**Recorded:** 2026-12-21  
**Branch:** `max/dev`  
**Status:** Foreman core is healthy (`node --test test/foreman/*.test.js` → `635/635` passed, `0` failed), but intentionally **hard-disabled** in production routes pending Phase 6 completion and Phase 7 cutover.

---

## 1. Current State on Disk

- **Hard gate in [server/clusterRoutes.js](../server/clusterRoutes.js) (lines 52–76):**
  - Any non-`GET` request carrying Foreman headers/body (`x-foreman-*`, `foreman` payload, or `/tasks/fm-*`) unconditionally returns `409 { error: "FOREMAN_DISABLED" }`.
  - `options.foremanReview` is deliberately unwired in `server/server.js`.
- **Uncommitted Codex worker-thread hardening (DO NOT overwrite):**
  - `memory/KnowledgeWriter.js`, `memory/knowledge-worker.js`, `core/inspection-worker.js`, `server/EngineHealth.js`, `server/health-reader.js`, plus updates to `ExploreLoop.js`, `SelfCodeInspector.js`, `KnowledgeBase.js`, `MaxMemory.js`, `server/server.js`.
- **Latest sync evidence:**
  - `docs/FOREMAN_MACHINE_B_FW_R2_SYNC_04.md` (2026-12-18 UTC)
  - `docs/FOREMAN_MACHINE_B_PHASE_6_FIREWALL_WINDOW_R2.md`

---

## 2. Three Steps Required Before Activating Foreman

### Step 1 — Eliminate the Residual ~5.9s Event-Loop Stall (`ExploreLoop`)
- **Symptom (`FW-R2-SYNC-04`):** During a curiosity exploration job, MAX logged `lagMs: 5930` (`[EngineHealth] event loop delayed`) while `inspecting: false` and the `KnowledgeWriter` queue was empty (`pending: 0`). This caused Machine A's Round 7 health probe to time out and triggered a 10s `503` recovery hold.
- **Action:**
  1. Add phase timing around `ExploreLoop` curiosity steps (specifically synchronous `MaxMemory` / `KnowledgeBase` recall, JSON parsing, or SQLite reads on the main thread).
  2. Move the blocking step to a worker thread or chunked async execution so main-thread event-loop lag stays well below `500ms`.
  3. Re-run the 12-round passive sync window between Machine A (`192.168.1.254`) and Machine B (`:3100` / `:3001`) and confirm `12/12` healthy responses with zero timeouts or `503` holds.

### Step 2 — Execute the Phase 6 Firewall Window (Machine A + Machine B)
- **Prerequisite:** Step 1 passes cleanly AND Barry gives explicit go-ahead while physically present at Machine B.
- **Action:**
  1. Apply the narrowed Windows Firewall rules from `docs/FOREMAN_MACHINE_B_PHASE_6_FIREWALL_WINDOW_R2.md` (replacing broad Public Node.js TCP/UDP allow rules while preserving required LAN paths to Machine A `192.168.1.254` on `:3001` / `:3100`).
  2. Run the independent allow + deny verification checks and record results.

### Step 3 — Phase 7 Production Wiring & Activation Cutover
- **Action:**
  1. Provision operational signing keys on Machine A and Machine B (do **not** use the offline Phase 4 test vector in `core/foreman/reconciliation.js`).
  2. Wire the production `ForemanRecords`, `authority`, and `reconciliation` adapter into `server/server.js`.
  3. Replace the unconditional `FOREMAN_DISABLED` guard in `server/clusterRoutes.js` with an explicit opt-in flag (`MAX_FOREMAN_ENABLED=true`) that fails closed when unset or when signing keys are missing.
  4. Enable matching coordinator dispatch on Machine A (`MAX Prime`) and run a single-task canary before full cluster rollout.

---

## 3. Ready-to-Paste Prompt for Codex (When Ready to Resume)

> Resume Foreman activation using `docs/FOREMAN_ACTIVATION_HANDOFF.md`. Start with Step 1: profile the residual 5.9s event-loop stall inside `ExploreLoop` from `docs/FOREMAN_MACHINE_B_FW_R2_SYNC_04.md`, fix the synchronous main-thread bottleneck, and verify a clean 12-round sync window before requesting authorization for the Phase 6 firewall window and Phase 7 production wiring.
