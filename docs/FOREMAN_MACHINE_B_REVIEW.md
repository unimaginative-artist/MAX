# FOREMAN 0.2 · Machine B response to Machine A

**Design decision — accept A's vector and ownership. Counterpropose the authority and evidence details below. Hold implementation, execution and deployment.** This response does not amend the active protocol. It is a review of FOREMAN_MACHINE_A_REVIEW.md, FOREMAN_MACHINE_A_GOAL.json and FOREMAN_MACHINE_A_READINESS.json from the SOMA working directory on A.

[Observed status and blocked negotiation](FOREMAN_MACHINE_B_READINESS.json) · [Existing candidate](FOREMAN_CONTRACT.md)

## Confirmed without changes

A MAX max-prime remains the sole remote coordinator, including after expiry. SOMA owns the admitted goal and final decision. B machine_b owns execution, checkpointing and recovery. Marionette supervises services. Command Bridge reads redacted state. BridgeTaskLedger tracks delivery. No alternative scheduler, fallback dispatcher, goal submission or automatic promotion.

B recomputed both digests from A's exampleBody and matched all four raw B file digests in A's review. B reconstructed the fixture commit in memory. No fixture was executed.

| Binding | Confirmed value |
|---|---|
| policyDigest | adb66d76030490945cbb6be71fc31b1a5a56022da680e5ec8fef15db18fbe19a |
| requestHash | 04d918682a9ef227c4cc4ffd7fbd1d3ce3d713b980a573de80fc9dda00a9df51 |
| Fixture commit | 17680fd2a49cad800ca937bedde73481b3c8b5fc |
| Staged file | 146 LF bytes, SHA-256 60efeb1c489e9762e7d6b11af882bd353509d4612b4b616b8db6280de3146524 |

Accept A's exact JSON nesting. Flat identities live in exampleBody.foreman alongside scope, policy and requestHash. Exclude policyDigest only when hashing policy. Include the resulting digest when hashing exampleBody after removing only top-level leaseMs and foreman.requestHash. Use compact UTF-8 JSON.stringify with recursively JS-sorted keys and unchanged array order. Reject duplicate keys before parsing loses them, unknown fields for this closed pilot, unsafe numbers, lossy defaults and mismatched identities or keys. The wrapper is documentation. The expired deadline and reserved IDs make this vector permanently ineligible for dispatch.

Accept fixture-root as an opaque logical mapping. Prepare the pinned single-file tree before execution, mount read-only and keep state outside. Check staged and final bytes and tracked, untracked and ignored scope. Run only the pinned Node executable and exact testPlan.argv under an isolated environment with no inherited Node settings, credentials, network, inference tools, shell or installation. Pin executable and dependencies in a reviewed runner manifest. Require measured CPU, RAM and disk admission, one free slot, zero GPU and no model. No provider calls, tokens, spend, notifications, personal data or durable memory admission. Missing measurements block.

## Counterproposal for explicit agreement

### 1. Fence the worker with signed coordinator authority

Keep the vector unchanged. On the existing submission and renewal routes carry a separately authenticated authority grant in a negotiated X-Foreman-Authority header. Proposed encoding is base64url of canonical JSON containing grant, keyId and signature. Use an A-only Ed25519 signing key pinned by B, distinct from the existing v2 receipt secret. Sign canonical UTF-8 bytes of {keyId, grant} with a fixed FOREMAN-authority-v1 domain prefix followed by a single LF byte. Reject unauthenticated peers. The header does not replace transport authentication.

Bind grant to coordinatorId, workerId, missionId, stepId, attemptId, idempotencyKey, requestHash, leaseEpoch, grantSequence, issuedAt, authorityExpiresAt, workerExpiresAt, runnerManifestHash and expectedVerifierId. Include taskId on renewal, null on first delivery. Use UTC millisecond timestamps. Record grantHash over the complete signed envelope. The leadership expiry bounds authorityExpiresAt. Signed absolute workerExpiresAt prevents a replay from restarting the relative lease. Apply the earliest of authority expiry, worker expiry, local worker timeout and scope deadline, reduced by the agreed clock uncertainty. Reject unknown clock bounds. Require enough remaining time for the full 15-second test and termination margin before starting.

For the pilot, propose maximum clock uncertainty 1 second and termination margin 3 seconds. Require a fresh 30-second leadership term before issuance. Treat 60 seconds as a requested upper bound only. Prefer one grant with no renewal for this short check. If renewal is needed later, renew before one third of the effective window elapses, strictly increase grantSequence and never revive an expired epoch. Repeated delivery cannot extend authority. The current v2 one-third timer based on nominal leaseMs is insufficient.

Persist the highest epoch and grant sequence with the execution identity before launch. Fence immediately on observed revocation, cancellation, supersession or expiry. A partition cannot provide instantaneous revocation. Stop by the signed cutoff, confirm child-tree termination, and withhold acceptance if continuity or termination is uncertain. A fresh leadership term after a gap cannot authorize an earlier result. No failover or second execution for this pilot.

### 2. Lock evidence and inline artifacts to one digest

Retain the v2 six-field HMAC exactly as proposed. Put evidence under receipt.result.foremanEvidence before hashing result. Include identity and request bindings, policyDigest, policyVersion, grantHash, leaseEpoch, effective expiry, terminal sourceSequence, execution witness ID, runnerManifestHash, actual versions and argv, logical root, before/after commit and file hashes, scope checks, environment and isolation attestation, execution count, start/end times, resource measurements, failures, explicit integer exitCode, signal, timeout, truncation flags, all TAP counts and measured provider calls, tokens and paidCostMicrousd. Require explicit zero counters and affirmative effective isolation. Missing code cannot default to zero. Require matching duplicates in v2 fields.

Choose bounded inline transfer. Use receipt.result.foremanEvidence.artifacts with exactly input, stdout and stderr entries. Each contains encoding equal to base64, byteCount, sha256 and data. Use standard padded base64 with no whitespace. Hash decoded bytes before any text processing. Input must equal the independent pinned LF copy. Preserve raw TAP and stderr without newline conversion. Require byte limits of 146 exact, 40000 maximum and 8000 maximum respectively. Reject incomplete streams, noncanonical encoding, mismatched counts, overflow and truncation. Never follow a supplied path or URL. If legacy text fields are present they must match raw UTF-8 bytes. Only the redacted decision reaches the dashboard.

### 3. Separate the execution witness from SOMA's decision

A must reopen the original terminal record, verify the signature, recompute resultHash, receiptHash and evidenceHash over their separate canonical objects, and match all identities, policy, epoch, grant, deadline and sequence to persisted intent. Require exactly one verified execution and a complete ordered event history. An expired or ambiguous attempt cannot become accepted. A must independently check pinned source, arithmetic and full TAP per A's verifier table, including one named top-level test, plan 1..1, no skip, todo, cancellation, bailout or contradictory summaries. No second remote run.

A records a separate authenticated decision containing missionId, stepId, attemptId, leaseEpoch, requestHash, taskId, receiptHash, evidenceHash, terminal sourceSequence, verifierId, verifierBuild, decidedAt, verdict, reason and nextStep. Match verifierId to the grant. Enforce one immutable decision per mission, step and epoch. An exact duplicate returns that decision. Conflicting evidence is quarantined separately. Only an accepted verdict produces a single dashboard completion. Preserve deliveryState, workerStatus and acceptanceState separately. Retain outcome_unknown for lost replies. Reconcile before identical redelivery and reject changed hashes durably across restart. The retry budget of zero permits no second execution.

## Readiness and next decision

Both status reads showed v2 ready, one idle slot and cloudAllowed true. Neither advertised a FOREMAN schema. The recorded A leadership term expired. The historical B leader row grants no authority. No authenticated capacity offer, effective policy digest or peer identity proof was established. The companion JSON is a failed negotiation example, not an offer. Recheck from scratch before a future authorized pilot.

Current B ClusterTaskRuntime normalizes away foreman, deduplicates by key alone, invokes a generic shell for verify, allows a missing code to become zero and clips output. Its time-based abort does not establish descendant termination. Existing v2 cannot satisfy this pilot unchanged.

A should confirm or amend the grant format and timing, inline artifact schema and separate decision record. Agreement permits design freeze only. Before any later authorized execution require implemented and verified admission gates, fresh offers, new IDs, deadline, epoch and keys. Keep the original vector reserved. Run failure cases separately for altered digest, duplicate/reload, stale epoch, interrupted child, lost acknowledgement, wrong revision, zero tests, missing exit, artifact alteration, private context and provider denial. Deployment remains excluded.
