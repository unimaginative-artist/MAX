# FOREMAN wire 2 · Normative amendment P2.1

**Design frozen by agreement on the four corrections. Operational NO-GO.** B accepts Machine A’s FOREMAN_MACHINE_A_PHASE_6_P2_REVIEW.md without counterproposal. MAX Prime alone coordinates, SOMA alone decides and B journals and mirrors. Phase 6 remains prohibited. No implementation or validation authority follows.

Precedence, highest first, is this amendment, [P2 registry](FOREMAN_MACHINE_B_PHASE_6_REGISTRY_P2.md), [P2 specification](FOREMAN_MACHINE_B_PHASE_6_SPEC_P2.md), then [P2 matrix](FOREMAN_MACHINE_B_PHASE_6_MATRIX_P2.md). The [frozen fixture constants](foreman/request.vector.json) remain incorporated as specified. All 15 signature labels, 52 families and 225 variation IDs stand. Freeze covers definitions and acceptance criteria only. Reserve extensionHash for a separate jointly verified checkpoint of exact canonical schema and limits manifest bytes. No placeholder digest is valid. Staged identities, trust pins, clock rules, measured profiles and builds remain unapproved.

## 1. Admission timing

Success requires exactly eight signed Measurements in issue, claim, launch, seal order, machine_b then max-prime at each stage. Match each host to its pinned principal. Require all clocks. Prime capacity and B seal capacity must be null as inapplicable. B issue matches the offer, claim and launch use independent fresh measurements. slotOwned is false for Prime and before reservation, true for B at committed claim and launch, actual at seal. Seal sampling precedes signing. Never invent unreached stages.

Fix U before claim from approved clock rules covering both hosts through release. Combined error plus drift must stay within U. Prime provisionally uses the earliest known signed deadline less U. B fixes C at claim including local timeout. For B claim only, continuityHash binds H({continuityProofHash,firstReceiptMs,originId,receiptMonotonicMs}). Retain those exact inputs and protected continuity proof for A. Match originId to claim Clock, reconstruct first authenticated receipt on that origin and verify Timing and C. No extension or second deduction. Require reserveMs ≥ worstMs + marginMs.

## 2. Publication and failure

Persist one terminal signing intent per binding across restarts. A candidate becomes visible only with its atomic durable bundle. Neither seal nor verifiedAt proves publication. If terminal signing might have occurred, preserve the proved prefix, quarantine and use Recovery only. Never sign a competing failure seal. A prefix may receive a failure seal only before any terminal signing attempt with provable timing.

A non-null adverse observationHash must resolve by authenticated digest lookup to the exact retained canonical Observation. Recompute D(FOREMAN-observation-v1, Observation) and match binding and measurements. Use null if unavailable at creation. Reject dangling references. Recovery.proofHash for TREE_STOPPED is H of the complete independently signed FOREMAN-witness-v1 envelope. Retrieve by authenticated digest, verify pinned supervisor, original binding, frozen prefix historyHash, timingHash, applicable continuity and prior seal link, known stoppedMs ≤ observedMs and zero descendants. Absent proof retains the slot. Valid later proof permits release only, never success.

## 3. Persistence and reserve

Use authenticated no-store lookup by (journalId, journalSequence, transactionId, bindingHash, commitProofHash) from the verified Commit and its complete envelope hash. Require exactly one original signed Persistence, independently pinned storageId and journalId, matching duplicates and exact verdict transaction. No supplied URLs. Require journalSequence ≤ retained highWaterSequence ≤ fresh protected nonregressing head and verify the unchanged entry at its position. Missing, multiple, mismatched or unavailable records withhold reliance. Only the original timely proof can restore visibility.

Require stoppedMs ≤ decidedAtMs ≤ observedMs ≤ durableByMs ≤ durableUpperMs < cutoffMs **and** conservative elapsed upper bound from independent tree stop through protected persistence ≤ reserveMs. Use the approved common mapping with uncertainty counted once. Never backfill missing or late proof.

## 4. Mirror identity

Enforce one immutable mirror per (missionId, stepId, leaseEpoch). Freeze the complete binding, decisionEnvelopeHash and commitProofHash on first insert. That triple identifies exact replay only. Any substitution is a separate quarantined conflict. Preserve the original. Return only retained eight-field signed Ack bytes under current authorization and historical verification. Missing bytes leave acknowledgement pending, including after rotation. No replacement signing, second mirror, extra acknowledgement or count change.

## Matrix interpretations

- N04.06 is B receiving oversized authority. N50.01 is Prime blocking before consumption. N15.02 and N46.05 are controls. M records zero markers proved to A only.
- N45.02 retains the replacement witness. Its changed witnessHash conflicts with the retained seal, so SEAL precedes RESULT_BINDING. N52.03–04 use freshly signed contradictions against retained independent measurements. Tampering fails authentication first.
- For N36/N48, with mapped stop 1500, R 4000 and C 29000, a conservative elapsed bound of 4001 fails RESERVE even if proof persists at 5501. For N39/N48, sequence 7 retained at head 8 remains valid at head 10 if unchanged and independently verified.
- For N40/N49.04, the same decision with changed proof after insertion is CONFLICT. Preserve the first mirror and any original Ack. Profile Q applies before insertion. After insertion retain P or A counts according to the original Ack state.
