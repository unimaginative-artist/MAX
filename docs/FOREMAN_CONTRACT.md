# FOREMAN shared accountability contract

**Candidate 0.2 for joint review · December 12, 2026**  
B owns the specification, compatibility fixtures and executor. A owns the adapter. This revision incorporates all six acceptance groups in Machine A's FOREMAN_MACHINE_A_AUDIT.md, sections 1–4. The audit covers working copies of SOMA 30b51240 and A MAX f833765. B's working copy is based on 92069b5. No new runtime contract is active. Both machines must agree before enabling the extension.

## Authority

| Component | Owns | Limit |
|---|---|---|
| Marionette on A | Independent Python supervisor, local service restart, deployment recovery and receipts | Stay on loopback port 9000. Recovery pause never pauses missions. Health does not prove execution. |
| Command Bridge on A | Marionette and FOREMAN view beside the existing Cluster panel, via an authenticated same-origin adapter | Redacted reads only initially. No browser access to cluster credentials or supervisor controls. |
| SOMA on A | Goal, scope, priorities, acceptance criteria, evidence decision, memory and changes to SOMA | Record intent durably before delegation. A flag, a generated answer or a policy verdict alone cannot complete a goal. |
| MAX coordinator on A | Only remote dispatcher and lease issuer. Reuse ClusterControlPlane, core/RemoteSwarmWorker.js and existing dispatch history | Stop assignment on stale discovery, uncertain leadership or lost authority. Independent SQLite databases cannot elect a global leader. |
| MAX on B | ClusterTaskRuntime, durable execution records, checkpoints, admission, isolation, cancellation, tests and recovery | No direct writes to A. No remote leadership takeover. Separate local work uses a distinct namespace. |
| BridgeTaskLedger | Existing bridge identity, delivery, TTL, attempt and hop tracking | Correlate applicable records. Never enqueue a second copy or infer execution from bridge completion. |

Do not introduce a parallel scheduler, transport or authoritative queue. Exclude DistributedTaskOrchestrator's simulated fallback, generic command endpoints and inference-only calls from execution evidence. A owns final acceptance even after a valid worker completion.

## Machine B handoff

Authenticated local GET /api/swarm/status on December 12 reported machine_b, worker, ready, protocol 2, one slot, zero running and cloudAllowed=true. This is historical evidence only. Refresh at admission. B advertises reason, verify, swarm and soma_improvement. A's audit listed reason, verify and soma_improvement in its cached registration. Only use the fresh intersection.

B persists task JSON and reloads keys at startup. Interrupted queued and running tasks become failed in memory without step recovery. Current v2 normalizes a fixed payload, deduplicates by key alone and can return a completed check without a test count. The existing signature covers taskId, workerId, kind, resultHash, verifiedAt and promotionBundle. Full request binding, restart fencing, descendant termination and local-only enforcement remain open.

## Protocol and pilot

Use existing authenticated MAX Cluster Protocol v2 on port 3100. Authenticate node identity independently of X-Max-Node-Id. Keep keys out of URLs, receipts, logs and the UI. Rotate per-node credentials. Require authenticated encrypted transport for sensitive work. The initial fixture is public, synthetic and read-only.

| Relative to /api/swarm | Required behavior |
|---|---|
| GET /status | Refresh identity, role, readiness, protocol, registered capabilities, policy, free capacity and observation age. Never trust a cached online flag. |
| POST /tasks | A persists intent and key before sending. Use Idempotency-Key, matching owner and a 10–900 second lease. Keep within 512 KiB. Bind 202 new or 200 duplicate to task.id, worker and endpoint. A role conflict stops dispatch. |
| GET /tasks/:id | Reopen durable status and receipt. Preserve queued, running, completed, failed, cancelled or expired. |
| POST /tasks/:id/lease | A renews as matching owner near one third of the lease. No renewal after cancellation or loss of leadership. |
| POST /tasks/:id/cancel | Request cancellation and poll. Do not assert termination before descendants stop and effects are reconciled. |
| POST /control/:action | Coordinator pause, resume, refresh and cancellation remain distinct from supervisor recovery. Keep controls out of the initial view. |
| POST /soma-improvement | Later advisory work through A only. Never promote a returned bundle automatically. |

The separate /api/goals lane uses requestId, owning node, requested goal ID and receiptUrl where supported. Never submit one intent down both lanes. Resolve by role and capability, never by reachability alone. No fallback resubmission of writes. The first joint run uses verify only. No deployment or production change.

## Proposed extension and binding rules

FOREMAN schemaVersion 1 is independent of cluster v2, deployment manifest v2 and bounded repair v1. Proposed negotiation uses a foreman capability object in fresh status with schemaVersions, features, policyDigest, observedAt and offerExpiresAt. A requires support for requestBinding, leaseEpoch, localOnly and evidenceV1. Missing or unknown required features, stale policy or version mismatch block FOREMAN dispatch. Existing unextended v2 remains available for its original uses. Never send unrecognized constraints to a legacy worker and assume they survived.

The proposed foreman object travels inside POST /tasks alongside v2 fields. Both peers must preserve and validate it before scheduling. All fields below are required unless explicitly nullable. Use nonempty opaque IDs, UTC ISO timestamps, integer counts and lower-case SHA-256 hex digests. Collected evidence is immutable.

| Record | Required data |
|---|---|
| Identity | schemaVersion, missionId, somaGoalId, stepId, attemptId, coordinatorId, workerId, leaseEpoch (positive monotonic integer per step), idempotencyKey, parentId (nullable), requestHash |
| Scope | repositoryId, baseCommit, inputs as logical path and SHA-256 pairs, allowedReads, allowedWrites, permittedTools, testPlan, acceptanceChecks, deadline, retryBudget, resourceCeilings, requiredFeatures |
| Policy | policyVersion, localOnly=true, allowedPeers, allowedModels with pinned digests, policyDigest |
| Recorded after submission | owningEndpoint, taskId, dispatchId, optional bridgeId, leaseOwner, leaseExpiresAt, acknowledgement time |
| Event | missionId, attemptId, leaseEpoch, sequence, sourceNode, state, observedAt, reason, nextStep, receiptHash when available |
| Evidence | requestHash, taskId, workerId, leaseEpoch, policyVersion, policyDigest, baseCommit, input and artifact hashes, scoped diff or explicit no-change result, environment, model use, checks, failures, startedAt, finishedAt, resources and independent verifier identity |

Use the v2 stable JSON convention for the pilot. Recursively sort object keys, preserve array order, serialize with compact JSON.stringify, hash UTF-8 bytes and reject non-JSON values. policyDigest binds the policy object excluding its digest. requestHash binds the full original v2 task payload with the foreman object, excluding requestHash itself and renewable leaseMs. Set all task defaults explicitly. Persist before normalization and reject truncation or altered meaning. Same key and digest returns one task. Same key with changed digest must conflict on both peers. A new attempt needs reconciled effects, available retry budget, a fresh key and a higher epoch. Renewal never changes the epoch.

Preserve v2 signing. For negotiated work include the FOREMAN evidence inside receipt.result before hashing it. Recompute resultHash from result and verify HMAC-SHA256 over the existing six stable fields. Compare against the saved dispatch, request, node, kind, owner, epoch, policy and deadline. Bind the receipt reference to the hash of the original complete receipt before redaction. A valid signature proves report origin, not engineering success. Reopen artifacts on A, verify revision and hashes, require actual nonzero relevant check counts and explicit successful exit codes. Code changes require an independent reviewer and scope validation.

## Ordering, recovery and decisions

A orders reconciled mission events using a strictly increasing sequence per mission. B persists execution events with source-local sequence numbers while disconnected. Deduplicate inbox and outbox by mission, source, attempt, epoch and source sequence. Store A's assigned sequence on reconciliation. Polling restores truth. Socket updates are hints. Resolve gaps against persisted events, receipt hashes and epochs before advancing.

Normal progression is proposed → admitted → queued → leased → running → result_received → verified → accepted. SOMA tracks proposed, submitted and worker acknowledgement separately from final acceptance. Preserve deferred, blocked, expired, cancelled, failed and outcome_unknown with exact reason and next step. A transport timeout means outcome_unknown. Reopen the original task or repeat the identical submission only to recover identity. Never promote a stale result. During a partition A may plan locally and B may checkpoint. Stop effects when authority expires. Resume repeatable steps only. Reconcile uncertain writes before retry.

Keep deployment separate. SOMA alone may authorize a bounded manifest, scoped snapshots and rollback using its existing local pipeline. Track prepared, accepted, restarting or rolling_back through succeeded, rolled_back, failed or rollback_blocked. Verify health, probation and task behavior separately. Only verified summaries with source IDs, evidence hashes, limitations and correction links may enter SOMA memory. Never replicate personal context, credentials, raw chats or unrestricted paths.

## Resource and cost gate

B admits work using recent CPU utilization, available RAM, free VRAM, resident models, queue depth and disk reserve. A retains authority over its hardware through short-lived offers. A mission lease never grants a hardware lease. Reserve capacity for recovery. Missing or stale observations defer admission.

For FOREMAN, enforce local-only allowlists at dispatch and every provider call, including retries, embeddings, peer review and nested tools. Remove paid credentials from execution contexts, restrict outbound traffic to approved local peers and suppress external notifications in offline mode. Record node, provider, model digest, tokens, elapsed time and cost evidence or explicit no-inference execution. Missing evidence means unknown. Both observed cloud flags were true. No zero-cost guarantee is active.

## Joint acceptance plan

| Audit group | Required outcome | Machine B evidence today |
|---|---|---|
| Fresh discovery | A and B agree on fresh identity, role, v2, features, policy and capacity. Stale entries cannot dispatch. | B status sampled. Joint negotiation pending. |
| Single verification | One SOMA objective, one accepted task, one execution, expected test count, signed result, artifact reopened on A and one dashboard completion. | Local fixture and receipt verified. A and dashboard pending. |
| Lost acknowledgement and retries | Reopen identical submission once. Altered digest conflicts. | Local duplicate after runtime reload passed. Altered payload conflict pending. |
| Restart, partition, expiry, cancellation | Durable interruption or checkpoint, no late effects, stale epoch rejected, descendants stopped, uncertain outcomes visible. | Completed task reload tested. Failure scenarios pending. |
| Missing model, capacity or WAN | Explicit deferral, local work where permitted, paid-provider instrumentation records zero calls with WAN disconnected. | Fixture used no model. Provider enforcement pending. |
| Invalid evidence or private context | Reject invalid signature, changed output, missing tests, wrong revision, missing artifacts and private context. Give precise reasons. | Local harness rejects altered result, wrong task, zero tests, changed file and wrong commit. Joint policy tests pending. |

## Reproduce and exchange

Run from B's MAX root using Node and Git.

~~~powershell
node --test test/unit/core/ForemanContract.test.js test/unit/core/RemoteSwarmWorker.test.js test/unit/core/ClusterControlPlane.test.js
~~~

[Fixture](foreman-fixture.cjs) uses LF and a deterministic temporary Git commit. [Sanitized receipt](FOREMAN_FIXTURE.json) records the expected commit, SHA-256 and one passing test. The local harness uses the actual runtime with a fixed test runner and ephemeral signing key. It reopens persisted state and checks the original signature before redaction. The sample cannot authorize acceptance or be used as a live signature. Generate fresh evidence on the joint run.

A should return a matching goal and scope, negotiation decision, fresh readiness snapshot, independent verifier and dashboard mapping. Display supervisor, planning, coordinator, fresh worker admission, model availability and last verified mission separately, with queue age, expiry, stalled reason, receipt, budget, offline status and retry eligibility. Keep controls disabled until scoped authorization and action receipts exist. Joint failure tests precede proposals. Deployment stays out of this pilot.
