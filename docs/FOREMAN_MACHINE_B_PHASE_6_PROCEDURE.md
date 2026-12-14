# FOREMAN v0.2 | Proposed single-attempt pilot procedure

**Review only. Phase 6 remains prohibited.** The [readiness assessment](FOREMAN_MACHINE_B_PHASE_6_READINESS.md) is NO-GO. The following describes a future authorized attempt only. It contains no executable request, grant, keys or live identities. Neither review nor successful simulation authorizes staging or execution.

## Scope and ownership

The only proposed workload is one read-only verification of the public arithmetic fixture on B. One SOMA objective, one step, one attempt, one MAX Prime grant, one worker task and one named test. Zero retries, renewals, failover, deployments, promotions, notifications, inference, personal data or writes to the evaluated tree. No fault injection during the attempt. No alternate scheduler, general command runner or goal lane. BridgeTaskLedger tracks delivery only. Marionette remains independent.

## Preconditions and timing

Before any operational step, both owners would close the [evidence gates](FOREMAN_MACHINE_B_PHASE_6_READINESS.md), record explicit scope and permissions and verify the designated operator can stop admission. Operational thresholds below are proposed from the [offline profile](foreman/admission.v1.json). Both owners must approve real measurement methods, reserve sizes and validity periods before use.

| Condition | Proposed minimum evidence |
|---|---|
| Compatible path | Authenticated max-prime and machine_b, v2 schema 1, verify in fresh registration and live intersection, requestBinding, leaseEpoch, localOnly and evidenceV1, matching runner, policy and agreed history extension. No fallback. |
| Offer | One B-bound offer, lifetime at most 5 seconds, strictly unexpired, observation age at most 2 seconds. One free slot, no GPU, at least 2,000 available CPU basis points over 1 second, 512 MiB available RAM and 256 MiB disk headroom after reserves. |
| Clock and keys | Reliable clock observation at most 5 seconds old, uncertainty from 0 to 1,000 ms, no discontinuity. Role keys currently valid and unrevoked, approved rotation overlap at most 300 seconds. |
| Budget | Single fresh 30-second leadership term. Absolute grant expiry within that term. Requested 60-second lease is only an upper bound. Runtime at most 15 seconds plus 3 seconds for termination. No renewal. |

Compute cutoff as the earliest of grant expiry, signed worker expiry, local worker timeout and scope deadline, less clock uncertainty once. Require at least 18 seconds remaining at launch. For a term beginning at T with all other limits no earlier than T+30 and one second uncertainty, cutoff is T+29 and the last arithmetic start is T+11. A five-second offer issued at T fails at T+5. A stale observation can block even earlier. Recheck all bounds independently. Require confirmed tree shutdown by cutoff, timely sealed evidence and continuous authority. If timing is ambiguous, withhold acceptance.

## Proposed sequence after separate authorization

1. **SOMA on A** would persist a fresh sanitized intent and expected verifier. Use new mission, goal, step, attempt, idempotency key, epoch, deadline and request hash. Reject every reserved test vector. Both owners compare versioned build, manifest, scope and policy pins. Prepare a separate read-only copy of the agreed 146 LF bytes at revision `17680fd2a49cad800ca937bedde73481b3c8b5fc`, SHA-256 `60efeb1c489e9762e7d6b11af882bd353509d4612b4b616b8db6280de3146524`. Reject line-ending drift or extra files. Do not rewrite the source checkout.
2. **MAX Prime on A** would verify current peer identity, authority, capability, clock, isolation attestation and resource offer. Persist the dispatch binding and one signed grant with expected verifier and absolute expiries before sending once through existing cluster v2. No other node may coordinate.
3. **B** would authenticate the sender independently, verify the grant, request and local admission, then atomically persist identity, offer reservation, epoch, sequence and immutable cutoff before acknowledgement. Before launch recheck the same reservation, leadership, freshness, clock, isolation, capacity and cancellation state. A failed check fences this attempt.
4. **B's dedicated worker** would permit only the pinned Node test plan for foreman-fixture.cjs in the isolated root. Enforce the approved argv, resource envelope and tree shutdown. Record actual exit, signal, timeout, resource use, witness, environment, times, counters, and tracked, untracked and ignored changes. Bound stdout to 40,000 bytes and stderr to 8,000 bytes. Truncation fails. Persist ordered events and original evidence outside the root. No shell, installs, user settings or general runner.
5. **B and A** would seal and reopen the original. B includes evidence inside result before hashing and applying the v2 six-field MAC. Preserve original receipt, result, evidence and authenticated event digests. A retrieves only bounded inline input and streams, validates identities, revision, scope, timing, sequence, hashes and authentication, and independently checks 2 + 3 = 5 and the complete TAP output without a second execution. Require one named passing test, plan 1..1, exit 0, empty stderr, no failures, skips, todo, cancellation, bailout, signal or timeout. Require measured zero provider calls, tokens and cost, no changes and no surviving descendant.
6. **SOMA alone** would persist one authenticated decision per mission, step and epoch after independent verification. B mirrors the decision after checking all bindings. Command Bridge displays one redacted completion only on verified acceptance. Distinguish task acknowledgement, worker status and decision delivery. Pending, rejected or uncertain evidence contributes zero. Identical replay preserves the original count.
7. **Both owners** would close admission, preserve the evidence privately and compare original identities, hashes, event continuity, stop proof, decision and redacted count. Record discrepancies and residual uncertainty. Leave controls disabled. No second attempt, deployment or automatic next phase follows success.

## Stop and recovery card

| Trigger | Required disposition |
|---|---|
| Missing permission, mismatched build, stale offer, clock or capacity, unproved isolation | Stop before dispatch or launch. Record the failed gate. Never weaken or bypass it. |
| Lost acknowledgement | A uses authenticated read-only GET /api/swarm/tasks/lookup with the original coordinator, worker, key, request hash and epoch, then GET /api/swarm/tasks/:id for the matching task. No query, renewed authority or repeated POST. Unknown identity stays unresolved. |
| Revocation, cancellation, partition, expiry, supersession, lost leadership or untrusted telemetry | A closes admission. B fences immediately on observation, stops descendants within the safe window and records shutdown proof. If continuity or exit is uncertain, retain outcome_unknown. A new term cannot rescue the attempt. |
| Crash, partial write, gap, reorder or conflict | Preserve original records. Reopen under current read authorization, reconcile the complete authenticated history and deduplicate by mission, source, attempt, epoch and source sequence. Quarantine conflicts. No inferred success, overwrite, worker takeover or resubmission. |
| Bad evidence, nonzero usage, out-of-scope write or missing stop proof | Withhold acceptance and preserve the incident. SOMA records rejection only where supported. Isolate the affected integration under approved change control. No shared checkout reset or unrelated service restart. |

**Future closeout record.** Both owners would report the authorization reference, reviewed builds, fresh intent and grant references, expiry calculations, worker task and terminal sequence, evidence and decision digests, stop proof, measured usage, scope outcome, redacted completion count, unresolved issues and final disabled status. Do not publish credentials or raw operational evidence.