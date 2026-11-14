# MAX API responsiveness repair

Applied November 2, 2026. The API is responding on port 3100, and a real disposable-file deletion completed through its normal approval flow.

## Changes

- Excluded generated GGUF weights and runtime logs from Git snapshots. A 4,683,073,536-byte model export was previously unignored. Read-only snapshot hashing helpers were observed consuming multiple GiB while the machine had about 0.86 GiB free. One verified read-only hashing helper using about 2.78 GiB was stopped; no model weights or user source files were deleted by that cleanup.
- Changed the API process from BelowNormal to Normal scheduling priority. Eco pacing remains enabled for background work.
- Added an authenticated, lightweight liveness endpoint and startup verification. A successful bind alone no longer completes API startup. Explicit bind-host options and ephemeral port selection are now honored.
- Added bounded listener recovery: two failed probes, 3-second checks, 2-second probe deadlines, and a 10-second recovery cooldown. It rebinds the existing HTTP server without replaying execution jobs or rebuilding MAX. Recovery disconnects HTTP/WebSocket clients; clients must reconnect. Its state is available at `/api/health/transport` with normal API authentication.
- Installed and checksum-verified project-local Node v24.22.2. Native SQLite compatibility and the test suite passed with the same module ABI (137). System-wide Node and SOMA's runtime were not changed by this repair.
- Added a launcher that selects the pinned Windows runtime when present: `npm run api:daemon`, or `start-max-api.cmd`. The existing `api` command remains available.

## Final validation

| Check | Result |
|---|---|
| Targeted tests | 32 passed across listener recovery, server integration, and Brain routing |
| Localhost health | 60/60 successful; median 3 ms, p95 11 ms, maximum 2,334 ms |
| LAN health | 60/60 successful; median 3 ms, p95 12 ms, maximum 2,335 ms |
| Real file task | Completed; exact file selected, normal approval observed and granted, target deleted |
| Control file | Preserved; original hash unchanged |
| Chat API | HTTP 200, token/done/end events, no error event; 72.165 seconds end to end |
| Temporary debugger | Closed |
| Final transport state | Healthy, zero consecutive failures |

The real file test used MAX's model and tools through `http://127.0.0.1:3100`; the test harness did not delete its target itself. It needed one polling retry during the earlier transition. The final 120-request health run had zero timeouts and overlapped the chat check. Transport recovery count stayed at one during that final run; repeated hidden restarts did not produce the successful samples.

The confirmed resource pressure and scheduling configuration were concrete problems addressed here. The exact low-level cause of every earlier socket stall was not established. Rebinding and the runtime update alone did not eliminate the earlier failures; they are not presented as a proven sole cause or cure. The successful final run is finite evidence of restored operation, not a guarantee against every future stall.

End-to-end Gemma chat latency remains slow. This repair establishes API availability and the file-action approval workflow; it does not claim to have optimized retrieval, prompt processing, or model generation speed.

## Receipts and reproduction

- Final verification: `logs/api-repair-verification.json`
- Health measurements: `logs/api-check-2026-11-02T21-12-30-590Z/results.json`
- File task: `logs/file-access-smoke-2026-11-02T21-07-18-100Z/receipt.json`
- Chat check: `logs/api-chat-smoke.json`
- Deployment: `logs/api-repair-deployment.json`
- Runtime provenance/checksum: `.max/runtime/node-v24.22.2-download.json`

```powershell
npm run api:daemon
node scripts/check-max-api-responsiveness.mjs http://127.0.0.1:3100 --samples=60
node scripts/test-max-file-access.mjs
```

The deletion test creates a uniquely named disposable target and a control file under `logs/`, approves only that exact target, and independently checks disk state. Do not interpret a model's prose as the test result; inspect the receipt.

No Git commit was made. Existing unrelated working-tree changes were preserved.
