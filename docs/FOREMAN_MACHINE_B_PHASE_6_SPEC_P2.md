# FOREMAN v0.2 · Operational specification proposal 2

**NO-GO · Review only · Phase 6 prohibited.** B accepts A's amendments in FOREMAN_MACHINE_A_PHASE_6_SPEC_REVIEW.md and N45–N52. This is a replacement draft for [proposal 1](FOREMAN_MACHINE_B_PHASE_6_SPEC.md), whose two source hashes match A's review. The [field registry](FOREMAN_MACHINE_B_PHASE_6_REGISTRY_P2.md) and [52-case matrix](FOREMAN_MACHINE_B_PHASE_6_MATRIX_P2.md) form part of this proposal. No freeze, implementation, staging, signing, host checks, execution or deployment is authorized. No scenarios were run.

### Decisions for A

B accepts the term, offer, approval references, witness observation, result core, commit and acknowledgement fields and all A domain labels. Three clarifications require agreement before freeze.

1. A signed commit envelope cannot itself prove its own persistence. Retain A's exact three-field mirror message. Require a separately authenticated read of an existing independent journal persistence record before counting or mirroring. A verifier unable to check it stays pending. No retrospective proof creation.
2. Bind timing and physical measurement records by digest in the independent witness. Use a separate protected launch journal attestation for a denial. An unprovable marker gap cannot be repaired by a worker assertion.
3. Permit a distinct later audit of an orphan, prefix or shutdown. Forbid a second terminal candidate after uncertain signing. A complete terminal failure cannot be relabeled as a prefix. Proposed additional labels, reason codes, limits and storage assumptions are open for review.

MAX Prime on A alone coordinates, including through partitions. SOMA alone decides. B supervises, records and mirrors. Marionette cannot restart a mission. Command Bridge shows only authenticated redacted status. BridgeTaskLedger tracks delivery. Preserve all wire 1 bytes, disabled defaults and legacy refusals. No alternate lane, failover, renewal, general runner, scripted inspection for pilot evidence, model access, notification, promotion or operational retry.

## A. Authority and admission

Require approved staged binaries, dependencies, exact policy, extension and trust manifests, rollback, independent reviewers and stop operator. Require encrypted mutual authentication, current principal permissions and independent role custody. Verify revocation and validity both now and at authenticated historical signing time. A retired key may verify a proven historical signature. Unknown chronology, compromise covering the interval or revoked authority blocks reliance. A role label, shared secret or a term signature alone cannot establish custody or exclusive leadership. Require independent control-plane continuity evidence and protected external high-water marks.

Fresh registration and live capability intersection must include verify and exactly the five feature names in the registry. Discovery order is immaterial after duplicate and set checks. Issuance uses the fixed order. Never reorder signed inputs. Use a fresh approved scope, identifiers, keys and deadline. Reserve all old examples permanently except the agreed fixture constants. The staged trust bundle and signed approval, term and offer must already be retrievable by digest before submission.

Precheck byte limits, remaining budget, real capacity, time, retries disabled in all intermediaries and one-use authorization. Freeze intent. Prime atomically spends the authorization and stores the sole signed grant before the one network submission. Ambiguous send or lookup miss never restores it. B authenticates and validates independently. Before acknowledging, atomically bind task ID, epoch, request, grant, offer, cutoff, first event and unique reservation. Matching duplicate returns the original identity only. Conflicts quarantine. Recheck before launch. Persist and flush a unique irreversible launch marker before child creation. A marker with unknown child state cannot be replayed. Slot remains held until independent no-launch or tree-stop proof. No pre-reservation refusal creates a fictitious task.

## B. Timing and measurement

Use Prime UTC milliseconds as the common coordinate. Intervals are half-open. Map each monotonic origin to a signed UTC sample and bound elapsed time with conservative rounding. Preserve origin ID, sample ages, drift, interval and raw measurements. Never restart elapsed time after reboot. Establish U from both host bounds including measurement age and drift, summed conservatively unless a tighter pairwise bound is independently proved. U ≤ 1000 ms. Sample age ≤ 5000 ms. Use U once to move the deadline inward. Compare mapped time to that cutoff without another subtraction. Local monotonic timers enforce the earlier stop. Fence on discontinuity, rollback, growing error beyond the fixed bound or unsupported mapping.

B's 60000 ms local upper bound starts at first authenticated receipt of the grant before queuing or claim. A duplicate cannot reset it. Use the earliest defensible mapped receipt time. Journal it even if claim is delayed. A independently reconstructs C from signed inputs and journal measurements.

**C = min(term expiry, grant authority expiry, signed worker expiry, first receipt + 60000, scope deadline) − U.** Require scope deadline within approval, grant bounded by the exclusive 30000 ms term, no extension. Require C − start > 18000 + R at issue, durable claim and launch. For C = T+29000 latest integer start is T+10999−R. R ≥ 11000 makes this window infeasible. Enforce runtime ≤ 15000, shutdown ≤ 3000 and stop strictly before C. Recheck clocks, term, continuity and reserved bounds before claim, launch, sealing and release. A short-lived admission offer need only remain valid through launch.

Offer lifetime ≤ 5000 ms, strictly unexpired. Observation age ≤ 2000 ms. Require independent physical remeasurement of the same slot and offer at claim and launch. Revalidate the original signed offer and observation too. No relabeling, slot double charge or offer replacement. Require ≥ 2000 basis points available against eligible CPU over 1000 ms, ≥ 536870912 available RAM bytes and ≥ 268435456 disk bytes after approved reserves, one owned slot and no GPU.

R is a positive integer approved for the exact staged workload envelope, sample count, storage and topology. No default. Use rounded-up worst complete elapsed trial plus positive documented margin covering scheduling and storage jitter. Include all work after tree stop through preserved proof, including capture, signing, B flush and publication, transfer, independent verification, SOMA signing, transaction flush and protected post-flush evidence. Reject incomplete samples, expired evidence and changed conditions. Any actual closeout over R, deadline equality or unknown duration withholds acceptance. Mirror delivery may occur later.

## C. Journal and disposition

Sequence starts at 1 per task and epoch, elapsedMs at 0. Preserve the exact binding, contiguous positions, nondecreasing UTC and elapsed values consistent with measured bounds. A alone assigns mission sequence separately. No unlisted transition. Terminal states have no outgoing edges.

| From | To | Allowed reason |
|---|---|---|
| none | reserved | RESERVED |
| reserved | preflight | PREFLIGHT_OK |
| preflight | launch_marked | LAUNCH_MARKED |
| launch_marked | launched | START_OBSERVED |
| launched | exited | EXIT_OBSERVED or latched adverse cause |
| exited | tree_stopped | TREE_STOPPED or latched adverse cause |
| tree_stopped | completed | CHECK_PASSED only after all six normal predecessors |
| reserved or preflight | denied | ADMISSION_DENIED or CANCELLED with authenticated marker absence |
| tree_stopped | failed | TIMEOUT, CHECK_FAILED or POLICY_VIOLATION |
| tree_stopped | cancelled | CANCELLED |
| any nonterminal | interrupted | AUTHORITY_LOST, CLOCK_UNCERTAIN, STORAGE_ERROR, RESTART_UNKNOWN, WITNESS_LOST or STOP_UNPROVEN when append is provable |

Latch the first adverse cause at detection. TIMEOUT, CHECK_FAILED, POLICY_VIOLATION or CANCELLED replaces a normal exit or stop reason from that point onward and must match the adverse terminal reason. Never erase it on exit zero. A subsequent uncertainty forces interruption or prefix, retaining earlier cause in the audit. Without a reliable next timestamp, preserve the last proved nonterminal prefix and record recovery externally. Never append by guessing. Seal count and last position equal the proved prefix length. A prefix has null terminalStatus and a distinct interruption reason. A terminal interruption has interrupted status. Both mean outcome_unknown. Terminal denials, failures and cancellations use matching disposition and reason. Before allocation only an authenticated refusal audit exists. No receipt-less outcome supports a verdict or completion.

## D. Independent capture and atomic publication

1. Outside worker and child custody, the B supervisor directly measures the input, streams, isolation, scope, execution, counters, resources and actual descendant exit. Require a pinned service principal, build, key and measurement sources with independently reviewable readback. Child access to journal, signing, network, inherited credentials, Node settings and model tools is forbidden. The worker cannot request arbitrary signatures. State stays outside the read-only fixture. Refuse unmeasured success.
2. Freeze the exact terminal candidate, durable signing intent, identity and trusted prefix. Compute historyHash and observationHash as specified in the registry. The supervisor signs both plus measured fields. The worker verifies and hashes that envelope. Construct resultCore with witnessHash. Sign a success seal covering resultCoreHash. Insert only workerSeal, hash result and apply the six-field MAC. No receipt hash appears upstream.
3. Flush immutable objects first when external. Atomically publish the terminal event, position, bundle digests, original receipt, witness, seal and visibility marker together. Journal high-water checks apply on every read. A crash before publication leaves only the proved prefix visible. Retain orphan evidence and quarantine an uncertain signing intent. No second version, reconstructed receipt or competing failure signature. A completed row missing any required object is inconsistent. Preserve it without exposing success.
4. For adverse publication use the separate failure domain and explicit nulls. Require independently signed continuity and absence of the launch marker for denial. Reject regressed high-water marks, substituted prefixes or inconsistent seals. Later stop evidence belongs to a linked audit. It cannot convert an unresolved attempt into success.
5. SOMA reopens all original bytes. Reconstruct the observation from decoded artifacts, verify witness and worker signatures, remove only workerSeal to reproduce the core, recompute all digests and MAC, compare all duplicated fields and verify transitions and bounds. Independently check pinned arithmetic, full TAP, one named pass, plan 1..1, no contradictions, bailout, skips, failures, cancellations, todo, stderr, truncation, signal, timeout or scope change. Require explicit zero provider calls, tokens and spend. Signed observations do not establish semantic correctness. A MAC alone never authenticates output origin.

## E. Verdict, durability and visibility

SOMA reserves exactly one immutable payload and signing intent per mission, step and epoch. Atomically commit the signed verdict, unique decision event and publication intent in one transaction. Keep it invisible. Require a storage stack independently demonstrated to honor durable flush across the agreed fault model. A successful SQL return, in-transaction timestamp or signed decidedAt is insufficient.

The independent A journal observes durable transaction acknowledgement, matches the unique transaction and exact contents and signs commit proof. Require decidedAtMs ≤ observedMs ≤ durableByMs < C. durableByMs conservatively bounds the post-flush observation. Persist exact proof bytes via a protected append-only stable-storage service with atomic sequence allocation, synchronous durability barrier and independently retained monotonic high-water mark. Require a verifiable service acknowledgement of proof persistence bound to the same transaction, proof hash, sequence and durable upper time strictly before C. Read back against the independent high-water mark. The service's durable acknowledgement is the trust boundary. It must survive loss of the caller and be independently retrievable. No trusted primitive demonstrated means NO-GO. A signature cannot substitute for this evidence.

Only a timely proved immutable acceptance counts once. Rejection counts zero. Missing, late, ambiguous or rolled-back proof quarantines. No retrospective stamping or second verdict. After expiry recover only a verdict with an already preserved pre-C proof and service acknowledgement. No new acceptance. Late reads use current authenticated no-store lookup and detail on the original worker with X-Max-Node-Id, X-Foreman-Worker-Id, Idempotency-Key, X-Foreman-Request-Hash and X-Foreman-Lease-Epoch, no query credentials or execution grant. No support for new work.

## F. Mirror and acknowledgement

Use a distinct current read/mirror permission restricted to the original pair. Verify the three-field delivery against the reopened sealed original, historical trust and independent persistence record. Uniqueness is binding plus decisionEnvelopeHash plus commitProofHash. Atomically persist mirror and unique acknowledgement intent with frozen payload, ackId, logical mirroredMs and pinned key ID. Persist exact signed acknowledgement bytes before replying. Never reconstruct a missing signature after uncertainty. Recover retained bytes only under valid historical trust, or leave acknowledgement pending. Quarantine mismatched identity, proof or key substitution. A verifies every field, original pair and explicit worker purpose before marking acknowledged. No new execution event, count or decision. Pending mirror does not remove an already proved count.

Expose only authorized redacted freshness, dispatch, worker, SOMA and mirror states, reason, next action and count. No controls. Preserve disabled-state evidence. All [readiness gates](FOREMAN_MACHINE_B_PHASE_6_READINESS.md) remain open. Both owners must separately review trust anchors, storage semantics, limits, measurement envelope and cross-host recovery before freeze. Working vectors, implementation, staging, fault injection and pilot authorization remain separate.

## G. Deterministic paper examples

Illustrative offsets in ms from T, never measurements or operational identities. Distinct stores per example. Assume U=1000, C=T+29000, illustrative R=4000, fresh measurements and unchanged authority. These values cannot authorize admission.

| Example | Ordered facts | Required outcome |
|---|---|---|
| Positive | Normal events 1–7 at 100, 200, 300, 400, 1400, 1500, 1600. B publishes at 1800. SOMA decides 2200. Flush observed 2300, bounded 2350. Proof durable 2450. | One visible acceptance after 2450, seven events. No count from mirror. |
| Denial | Reserved 100, denied 200 with ADMISSION_DENIED. Protected journal proves continuous absence through position 2. | Failure seal count 2, no receipt or launch, slot released, zero count. |
| Prefix | First three normal events, crash at 350, child unknown. Prefix ends LAUNCH_MARKED, interruption reason RESTART_UNKNOWN. | Count 3, terminalStatus null, outcome_unknown, slot retained, no relaunch. |
| Crash after flush | Positive through 2300. Crash 2310 before proof persistence. Reopen 30000. | Quarantine durable row, zero visible count. No late proof. |
| Lost acknowledgement | Positive, mirror at 2600, exact acknowledgement durable 2700, reply lost. Authorized replay 31000. | Same bytes and ackId, one count throughout, no new worker event. |
