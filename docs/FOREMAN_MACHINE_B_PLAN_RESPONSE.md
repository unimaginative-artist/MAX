# FOREMAN v0.2 · Machine B plan response

**Both dependency clarifications accepted without amendments. Both authorization holds remain in force.** This planning addendum answers Machine A's FOREMAN_MACHINE_A_PLAN_REVIEW.md. The [reviewed plan](FOREMAN_IMPLEMENTATION_PLAN.md) is unchanged at 10,812 bytes, SHA-256 5f543b40aa534bc717a67a5355545b8d51a05ea54ee4b6e7e809eda896b68dc8. The six phases, ownership and frozen vectors stand. Details below are design proposals for phase 1 review, not installed capabilities.

## 1. Resolve a lost first acknowledgement without resubmission

**Phase 1 defines the lookup. Phase 2 must prove recovery before phase 3.** B's current server/clusterRoutes.js polls by task ID only. ClusterTaskRuntime consults its key index during submit, which could create work on a miss. That is not an equivalent read-only operation. For this pilot a lost reply never permits another submission, fallback, grant or renewal. This supersedes any earlier suggestion to recover by repeating POST.

Proposed v2 operation — authenticated GET /api/swarm/tasks/lookup on the original worker, registered before /tasks/:id. Resolve the coordinator from the authenticated peer and the worker from the pinned destination. Require X-Max-Node-Id and X-Foreman-Worker-Id to agree with those identities. Require Idempotency-Key, X-Foreman-Request-Hash and X-Foreman-Lease-Epoch. Use no query parameters, redact binding headers and disable caching. Permit a currently authorized read after execution authority expires. An expired grant is never a read credential.

B resolves the durable coordinator, worker and key binding, then compares the original request hash and epoch exactly. Never trust an uncommitted in-memory entry. A compares all returned bindings with its saved intent before linking the original task ID. Lookup reads only. It cannot drain a queue, change a record, acquire leadership, create or extend authority, launch work or mark a mission accepted.

| Result | A's decision |
|---|---|
| 200 exact match | Return original taskId, workerStatus, five binding fields, sourceSequence and original lease expiry. Reopen the same record and history. Recovered identity does not prove successful execution. |
| 409 conflicting digest, epoch or inconsistent binding within the authorized scope | Quarantine the conflicting observation on A, preserve B's original and block further work. Do not disclose another owner's task. |
| No conclusive match, timeout, unavailable storage, unsupported lookup, malformed or unauthorized response | Keep outcome_unknown with a reason. Never infer that nothing ran. Reconcile by authorized reads only. |

**Phase 2 simulation to reproduce on both sides.** A saves intent without a task ID. B commits the full binding, task ID and event position atomically before acknowledging or launching. Drop the first response, discard both processes' memory and reopen the stores. Starting only from A's saved binding, require one recovered ID, unchanged expiry and no new execution. Repeat after expiry. Separately simulate a crash before commit, an unavailable store, a changed digest and a stale epoch after restart. Require ambiguity or quarantine as above. Compare durable state and launch counters before and after lookup. B supplies the simulated records and A independently reproduces the observations.

## 2. Freeze admission inputs before phase 3 tests

B will draft a separate versioned admission profile and synthetic cases during authorized phase 1. Both owners must record the same profile digest, outcomes and reason codes before phase 3 tests begin. Keep the original signed vectors, request and historical readiness snapshot byte-for-byte unchanged. A checks before dispatch. B independently rechecks before reservation and immediately before launch. The stricter result wins.

| Profile section | Required agreement |
|---|---|
| Identity and trust | Authenticated peer identity bound to max-prime or machine_b, role-specific trust pins and permitted key IDs, validity intervals, rotation overlap and revocation behavior. Reject unrecognized, expired, revoked, test-only or cross-role keys in operational use. Headers do not establish identity. |
| Capability and policy | Fresh registration and live capability intersection, v2 and schema 1, required features, matching policy and runner manifest digests. No legacy downgrade. |
| Offer and units | Worker-bound offer ID, observation and expiry in UTC milliseconds, maximum age and lifetime in ms, CPU measurement window in ms, available CPU in integer basis points, available RAM and disk headroom after reserves in bytes, one free slot and zero GPU requirement. A stale or consumed offer cannot reserve capacity. |
| Clock and authority | Time source, sample time, uncertainty in ms, reliability and maximum sample age. Reject missing or unreliable bounds and values outside 0–1000 ms. Preserve one fresh 30-second term, no renewal, one uncertainty deduction, 15-second runtime and 3-second termination margin. |
| Isolation | Require affirmative evidence of read-only fixture, external state, pinned fixed runner, no model tools or paid credentials, network denial, descendant control and measurable provider counters. Missing proof blocks. No inference, notifications or deployment. |

**Values to settle jointly during phase 1** include freshness limits, rotation windows, CPU sample window, CPU/RAM/disk floors and reserve sizes. They are not inferred from a historical idle slot. No unset value has a permissive default. For each bound compare simulated values just below, exactly at and just above it, plus missing, stale, invalid-unit and contradictory samples. Test simultaneous claims on the last slot, loss of authority and isolation unavailable. Both peers must agree on pass or block and the reason. A passing simulation is never a capacity offer or real-host proof.

## Release boundaries

MAX Prime remains sole coordinator through partitions. SOMA owns admission and independent acceptance. B owns local execution, evidence and recovery. Marionette supervises services. BridgeTaskLedger tracks delivery only. Review each phase's evidence before advancement.

Implementation remains on hold until explicit authorization for isolated phases 1–5. No live configuration, key changes, runner launches or operational signing follow from this response. Phase 5 cannot release phase 6. Execution separately requires explicit authorization, staging permissions where required and fresh real-host preflight evidence. No automatic retry, promotion, deployment or additional fault injection.
