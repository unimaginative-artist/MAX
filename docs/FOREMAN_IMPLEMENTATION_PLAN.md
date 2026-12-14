# FOREMAN v0.2 coordinated implementation plan

**Review draft · 12 December 2026 · Both holds remain in force**

The decision for review is whether to adopt the sequence and ownership below. Approval of this document alone starts no work. Only an explicit implementation authorization releases phases 1–5. Only a separate explicit execution authorization permits phase 6. Neither authorizes deployment, live configuration changes, inference, operator controls or production data.

## Evidence and scope

Machine A's FOREMAN_MACHINE_A_INTEROP.md confirms the conventions in [the handoff](FOREMAN_INTEROP.md). B compared both packet file hashes, all eight recorded bindings and the 986-character header length. A independently matched 18 timing cases and rejected 12 negative cryptographic controls. The signed sample is a rejection and must yield zero completions. These observations establish offline compatibility only.

Use [the frozen vectors](FOREMAN_INTEROP_VECTORS.json), [B's refinements](FOREMAN_MACHINE_B_REVIEW.md), [the contract](FOREMAN_CONTRACT.md) and A's confirmation together. A's confirmation controls pilot restrictions, including one grant and no renewal. Keep A's reserved goal and test identities permanently ineligible. Preserve [the historical snapshot](FOREMAN_MACHINE_B_READINESS.json) and its six reasons. Consensus resolves the design discussion only. No observation reserves capacity or proves operational readiness.

The first milestone covers a single read-only arithmetic verification in a disposable, pinned repository. No new scheduler, queue, leadership election, transport or alternative execution lane. Use MAX Cluster Protocol v2. A single authorized execution must produce one durable worker identity, one independently verified decision and at most one dashboard completion.

## Ownership and work order

A MAX Prime (max-prime) alone dispatches remote tasks and issues authority. A SOMA admits objectives and signs the final independent decision. B MAX (machine_b) owns the specification, execution, evidence, local admission and recovery. Marionette independently supervises services. Command Bridge shows redacted status. No role changes during an outage.

Each phase starts after the previous exit criteria pass. A and B can work in parallel within each row on their own checkouts. B publishes fixture revisions for review. A independently reproduces them. Never copy over the other machine's working tree.

| Phase | Machine A | Machine B | Required review evidence |
|---|---|---|---|
| 1 · Contract checks | Build independent offline encoder and verifier tests for grant and decision domains. Define owner-specific trust configuration with no live keys. | Maintain closed request, grant, evidence, event and decision schemas. Add offline compatibility tests using the frozen bytes. | Matching hashes and encodings, 18 timing cases, 12 invalid signatures and zero completions for the signed rejection. Reject duplicate keys, altered defaults and test identities in operational mode. |
| 2 · Identity and durability | In SOMA WorkGovernor and AutonomousMissionDirector, save the goal, checks, key, digest and destination before submission. Link ClusterControlPlane dispatch records to that intent. | In ClusterTaskRuntime, preserve the complete validated object before normalization. Atomically persist key, digest, task ID, owner, epoch, grant sequence and event position before launch or acknowledgement. | Simulated dropped reply and reload recover one identity. Changed payload conflicts even after restart. Unknown effects stay outcome_unknown. No fallback to requested goals. |
| 3 · Discovery and authority | Extend RemoteSwarmWorker and ClusterControlPlane with fresh identity, leadership and offer checks. Prepare a single signed grant only in a simulated test environment. | Extend clusterRoutes and ClusterTaskRuntime with fail-closed negotiation, independent admission, role pins, exact binding checks and durable fencing. | Simulated stale status, wrong peer, absent capability, expired leadership, overcommitted resources, replay, renewal and partition all stop new effects. Legacy v2 stays compatible but cannot execute a FOREMAN request through downgrade. |
| 4 · Isolation and evidence | Implement the independent verifier against synthetic originals. Validate full TAP, actual exit, clean scope, provenance, explicit no-inference evidence and time continuity. | Build a dedicated fixed-argv fixture runner with a read-only root, external state, child-tree supervision, isolated environment and bounded artifacts. Bind foremanEvidence inside result before the six-field v2 HMAC. | Offline tests with simulated processes and synthetic receipts demonstrate the failure matrix below. Record the remaining difference between simulation and a real host. No real fixture launch. |
| 5 · Reconciliation and visibility | SOMA stores one authenticated decision per mission, step and epoch. Add a redacted, read-only view beside Cluster in Command Bridge. Keep Marionette independent. | Expose durable worker status and ordered source events via the agreed v2 path. Supply redacted diagnostics and restart guidance. | Reordered or missing events trigger reconciliation. One synthetic accepted decision appears once in a test view. Rejection, ambiguity or duplicate delivery adds no completion. Both owners sign off on the implementation evidence and unresolved risks. |
| 6 · Separately authorized pilot | Recheck readiness, issue fresh intent and one grant, reopen the original task and independently verify evidence. SOMA alone decides. | Recheck admission immediately before launch. Run the pinned check once, record exact outcomes and return the original authenticated receipt. | One matching execution, one genuine test, one authenticated independent acceptance, one redacted completion, zero inference and zero writes to evaluated files. Otherwise stop and reconcile. |

## Interfaces to settle during implementation review

- A provides a sanitized goal and simulated leadership record, expected verifier identity, decision examples and dashboard mapping. B provides matching schema fixtures, resource offer, ordered events, original synthetic receipt with test-only HMAC and malformed variants. A must recompute the result, receipt and evidence hashes independently. The existing illustrative receipt cannot serve as a positive acceptance sample.
- Before enabling any real execution, document how both nodes authenticate each other, rotate separate role keys, establish clock uncertainty and measure CPU, RAM and disk. Agree on freshness limits and resource minima. No credentials belong in fixtures, logs, browser state or URLs. Test-only keys never enter operational trust stores.
- Keep deliveryState, workerStatus and acceptanceState separate. BridgeTaskLedger records delivery only. B persists sourceSequence, A reconciles to mission sequence. Poll durable records after disconnect. Never infer success from HTTP health, a bridge flag, a signature alone or a worker completion count.
- Bind grantHash, requestHash, policy digest, revision, runner manifest and terminal sequence to the original decision chain. Use the confirmed decision encoding and lowercase verdicts. Preserve raw originals privately. Return only bounded inline input, stdout and stderr bytes. No path or URL retrieval.

## Test and stop rules

| Scenario | Expected result | Evidence owner |
|---|---|---|
| Lost acknowledgement, restart or duplicate | Lookup recovers original ID and immutable decision. A retry cannot extend authority or start another run. | A and B |
| Changed digest, conflicting task mapping, stale epoch or sequence | Reject before queueing. Quarantine conflicts and retain the original. | B |
| Coordinator gap, cancellation, restart or missing child termination proof | Fence effects, stop descendants, preserve interruption and withhold acceptance. No takeover. | B stops, A reconciles |
| Wrong commit, private context, forbidden tool, network access or missing isolation | Block before execution. No fallback, external message or model invocation. | Both |
| Missing exit code, signal, timeout, zero tests, forged counts, duplicate plan, hidden failure or tampered bytes | No verification. Recompute digests and parse original TAP independently. | A |
| Missing counters, stale offer, exhausted capacity or unproven peer identity | Block or defer with reason and next action. Never treat unknown cost as zero. | Both |
| Duplicate or conflicting decision, invalid reviewer identity or missing event | Reuse the exact immutable decision or quarantine. No additional completion. | A |

Use frozen clocks in offline tests. For a 30-second term and one-second uncertainty, the safe cutoff is T+29 seconds and the last permissible start is T+11 seconds. Require 15 seconds of runtime plus 3 seconds for shutdown. A requested 60-second worker lease cannot extend leadership. No renewal. Shutdown by the cutoff proves timing only.

## Release checklist and rollback

1. **Now** — Review documents only. Neither implementation nor execution is authorized. Keep runtime defaults, credentials, schedules and historical evidence unchanged.
2. **After implementation authorization** — Work on isolated changes with FOREMAN disabled by default. Use offline unit tests, fake clocks, simulated process results and loopback doubles only. No operational signing, grant submission, live negotiation or real fixture execution. Compare both machines' changes against the frozen packet. Stop for review on any incompatible change.
3. **Before requesting execution authorization** — Exchange versioned build identifiers, test reports, the negative-case matrix, isolation design, trust configuration description and recovery procedure. Identify host guarantees that still require authorized testing. A and B must explicitly record readiness gaps. Never weaken a check to make a pilot pass.
4. **After separate execution authorization** — Confirm any required staging permissions first. Revalidate current peer identities, features, policy, capacity, clock bounds, runner isolation and leadership. If any prerequisite is absent, do not dispatch. Use fresh IDs, approved operational keys, epoch and deadline. Run once. Any additional process-level fault injection needs separate scope and must never reuse the pilot identity.
5. **On failure** — Stop new FOREMAN admissions, fence the outstanding grant, confirm the child tree stopped and reconcile persisted IDs and evidence. Disable only the affected FOREMAN integration under authorized change control. Retain records for review. Do not reset the shared checkout, restart unrelated services, fall back to another worker or resubmit the mission. No automatic deployment or promotion follows success.
