# FOREMAN wire 2 · Proposal 2 field registry

**Review only. Phase 6 prohibited.** Companion to [proposal 2](FOREMAN_MACHINE_B_PHASE_6_SPEC_P2.md). Closed named records below are paper notation. Every field is required exactly once. Plus merges disjoint maps. Parentheses name a type. List preserves order. Nullable means explicit null permitted only as specified. No additional keys, hidden defaults, type coercion or arbitrary algorithm negotiation.

## Encoding and role pins

Canonical UTF-8 JSON without BOM or whitespace, sorted ASCII property names, shortest standard JSON escapes per existing canonical encoder, no duplicate keys, unpaired surrogates, fractions, negative zero or unsafe integers. H is lowercase SHA-256 of the complete canonical value. D(label,x) hashes UTF-8 label, one LF byte and canonical x. Raw hashes use exact bytes. Envelope(X) has exactly keyId (ID), payload (X), signature (canonical unpadded base64url of 64 bytes). Ed25519 signs UTF-8 label, one LF and canonical {keyId,payload}. Never sign the hex digest in place of these bytes. Pin domain and purpose externally.

| Exact signature label | Payload | Exclusive signer |
|---|---|---|
| FOREMAN-term-v1 | Term | Prime term authority |
| FOREMAN-authority-v2 | Grant | Prime grant authority |
| FOREMAN-offer-v1 | Offer | B offer authority |
| FOREMAN-witness-v1 | Witness | B independent supervisor |
| FOREMAN-worker-seal-v1 | Seal, success | B worker |
| FOREMAN-worker-failure-v1 | Seal, failure | B worker |
| FOREMAN-decision-v2 | Decision | SOMA |
| FOREMAN-commit-v1 | Commit | Independent A journal |
| FOREMAN-mirror-ack-v1 | Ack | B worker with explicit mirror purpose |
| FOREMAN-approval-v1 | Approval | Barry's separately authenticated approval authority |
| FOREMAN-measurement-v1 | Measurement | Pinned measuring authority of named host |
| FOREMAN-no-launch-v1 | NoLaunch | Protected B launch journal |
| FOREMAN-persistence-v1 | Persistence | Independent protected A storage service |
| FOREMAN-refusal-v1 | Refusal | B worker |
| FOREMAN-recovery-v1 | Recovery | Protected B launch journal |

The last six labels are B additions for review. No implicit trust from identifiers. Trust, version and manifest hashes must be approved and pinned independently on both sides. Independent storage, launch journal and supervisor principals must enforce custody outside worker, child, Prime and SOMA control as applicable. Never include private keys.

**Field type rules.** ID is 1–128 ASCII characters from letters, digits, underscore, period, colon and hyphen. All names ending Id plus idempotencyKey are ID unless explicitly null. Hash, Digest and sha256 fields are 64 lower-case hex. N is an integer from 0 through 9007199254740991. P is N greater than zero. All fields ending Ms are N, UTC Unix milliseconds for instants and milliseconds for durations. Counts, quantities, positions and versions are N, with sequences, epochs, counts of sealed events and version numbers positive. Flags are JSON booleans. Enums and constants use exact indicated strings or literal types. Bounded text is valid UTF-8. All inherited ISO fields are strings YYYY-MM-DDTHH:mm:ss.sssZ with exact UTC round-trip, namely scope.deadline, Grant.issuedAt, Grant.authorityExpiresAt, Grant.workerExpiresAt, Evidence.startedAt, Evidence.finishedAt, Evidence.treeStoppedAt, Evidence.effectiveExpiry, Receipt.verifiedAt and Decision.decidedAt. Convert exactly once to milliseconds for comparison. decidedAtMs is derived only. All other new instants use Ms.

## Admission and trust records

Each row names all fields. Named subrecords take the named type. Digest fields refer to H of the named complete object unless a different rule is explicit.

| Record | Exact members and restrictions |
|---|---|
| Trust | version=1, stagedPairHash, validFromMs, expiresMs, maxOverlapMs (≤300000), entries (ordered list of Pin), revocationSnapshotHash |
| Pin | keyId, principalId, role (ID), purpose (one listed label or receiptMac or transport), algorithm (Ed25519, hmac-sha256 or transport profile ID as applicable), keyReferenceHash, rootHash, buildHash, sourcesHash, validFromMs, expiresMs, revokedFromMs (nullable only if unrevoked) |
| Pair | version=1, primeBuildHash, somaBuildHash, workerBuildHash, supervisorBuildHash, journalBuildHash, storageBuildHash, configurationHash, dependencyHash |
| Profile | version=1, cpuWindowMs=1000, minCpuBasisPoints=2000, minRamBytes=536870912, minDiskBytes=268435456, ramReserveBytes (P), diskReserveBytes (P), maxClockAgeMs=5000, maxUncertaintyMs=1000, maxObservationAgeMs=2000, maxOfferMs=5000, termMs=30000, runtimeMs=15000, shutdownMs=3000, reserveMs (R, P), worstMs (P), marginMs (P), sampleCount (P), loadEnvelopeHash, measurementReportHash, clockRulesHash, expiresMs |
| Approval | authorizationId, stagedPairHash, operatorId, scopeHash, expiresMs, uses=1 |
| Term | coordinatorId, termId, leaseEpoch, startsMs, expiresMs, stagedPairHash |
| Capacity | cpuWindowMs, availableCpuBasisPoints (0–10000), availableRamBytes, diskHeadroomBytes, freeSlots, gpuRequired=0 |
| Offer | workerId, coordinatorId, offerId, issuedMs, expiresMs, observedMs, capacity (Capacity), profileHash, policyDigest, runnerManifestHash, stagedPairHash |
| Pins | extensionHash, stagedPairHash, profileHash, policyDigest, runnerManifestHash, scopeHash, expectedVerifierId, termId, termHash, offerId, offerHash, requiredFeatures (Features), authorizationId, authorizationHash |
| Identity | coordinatorId=max-prime, workerId=machine_b, missionId, somaGoalId, stepId, attemptId, idempotencyKey, leaseEpoch |
| Foreman | Identity + Pins + schemaVersion=2, parentId=null, scope (Scope), policy (Policy), requestHash |
| Request | kind, title, prompt, command, cwd, files, context, task, tier, maxTokens, coordinatorId, leaseOwner, leaseMs=60000, idempotencyKey, foreman (Foreman) |
| Grant | Identity + Pins + schemaVersion=2, taskId=null, grantSequence=1, requestHash, issuedAt, authorityExpiresAt, workerExpiresAt |
| Binding | Identity + schemaVersion=2, extensionHash, stagedPairHash, taskId, requestHash, grantHash, policyDigest, runnerManifestHash, termId, offerId, cutoffMs |

**Exact inherited constants.** Use the [frozen request](foreman/request.vector.json) as a literal type map for all outer fields except foreman and the fresh idempotencyKey. Scope is exactly its foreman.scope including all descendants and types, replacing only deadline with fresh ISO and requiredFeatures with Features. Policy is exactly its foreman.policy. Its policyDigest excludes that member. No test identity or signature is allowed. Keep revision 17680fd2a49cad800ca937bedde73481b3c8b5fc, input SHA-256 60efeb1c489e9762e7d6b11af882bd353509d4612b4b616b8db6280de3146524, exact 146 LF bytes and argv ["--test","--test-reporter=tap","foreman-fixture.cjs"]. The pinned Node executable is used without a shell. Features is exactly [requestBinding,leaseEpoch,localOnly,evidenceV1,historyV1] in that order for bound lists. Recompute every duplicate. requestHash excludes only top-level leaseMs and foreman.requestHash. GrantHash is absent from Request. termHash, offerHash, authorizationHash and grantHash cover complete signed envelopes. scopeHash covers Scope. stagedPairHash covers Pair. extensionHash covers the separately agreed schema and limits manifest. All pinned manifest bytes must be exchanged before freeze.

## Timing and source history

| Record | Exact members and restrictions |
|---|---|
| Clock | sourceId, originId, sampledMs, monotonicMs, mappedMs, ageMs, errorMs, driftMs, reliable (boolean) |
| Measurement | hostId, requestHash, termId, offerId, stage (issue, claim, launch or seal), observedMs, clock (Clock), capacity (Capacity or null for Prime or seal), slotOwned (boolean), continuityHash |
| Timing | firstReceiptMs, localTimeoutMs, termExpiresMs, authorityExpiresMs, workerExpiresMs, deadlineMs, uncertaintyMs, cutoffMs, measurementHashes (ordered list of complete signed measurement hashes) |
| Event | sourceSequence, utcMs, elapsedMs, state and reason (exact edge table in proposal 2) |
| History | binding (Binding), events (ordered nonempty list of Event) |
| NoLaunch | journalId, bindingHash, historyHash, lastSequence, journalSequence, originId, continuityHash, markerAbsent=true, observedMs |
| Refusal | requestHash, grantHash, workerId, observedMs, reason=ADMISSION_DENIED |
| Recovery | bindingHash, priorSealHash (nullable if never signed), historyHash, journalSequence, observedMs, originId, reason (interruption code or TREE_STOPPED), proofHash (nullable if unresolved) |

historyHash = D(FOREMAN-history-v1,History). Include the terminal event when published. No receipt, seal, verdict or later audit in History. Timing hashes link exact original measurement envelopes ordered by stage then host ID. Require both clocks through the reached stages, B headroom at claim and launch, Prime's original B offer at issue and independent term continuity. A recomputes localTimeoutMs = firstReceiptMs + 60000 and C. The signature-bound Timing digest binds cutoff inputs separately. journalSequence is protected independently of sourceSequence. Any lost origin prevents an invented elapsedMs.

## Observation and evidence

| Record | Exact members and restrictions |
|---|---|
| Environment | platform (ID), nodeVersion (ID), executableHash |
| Isolation | isolated, readOnly, externalState, fixedRunner, networkDenied, noCredentials, modelToolsAbsent, providerCounters, treeControl (all boolean, all true on success) |
| Resources | cpuMicros (N), peakRamBytes (P), elapsedMs (P). Match observed duration and independently pinned hardware and runtime bounds |
| ByteRef | byteCount (N), sha256 |
| Artifact | ByteRef + encoding=base64, data (canonical standard padded base64 string, no whitespace) |
| Refs / Artifacts | input, stdout, stderr, all ByteRef for Refs or all Artifact for Artifacts |
| Process | environment (Environment), cwd=fixture-root, runner=node, argv (fixed list above), baseCommit (fixed 40 hex), beforeHash, afterHash, scopeClean, noChange (booleans), executions (N), exitCode (signed safe integer), signal (ID or null), timedOut, stdoutTruncated, stderrTruncated (booleans) |
| Observation | Process + bindingHash, artifacts (Refs) |
| Counters | providerCalls, tokens, paidCostMicrousd (N each) |
| Witness | Counters + bindingHash, historyHash, observationHash, timingHash, witnessId, supervisorBuildHash, executableHash, isolation (Isolation), resources (Resources), startedMs, exitedMs, stoppedMs, remainingDescendants (N), observedMs |
| Seal | version=1, bindingHash, historyHash, count, firstSequence=1, lastSequence, terminalStatus, disposition, reason, witnessHash, resultCoreHash, timingHash, noLaunchHash, sealedMs |
| Checks | tests=1, passed=1, failed=0, skipped=0, cancelled=0, todo=0 |
| Evidence | Identity minus somaGoalId, plus Process, Counters, taskId, requestHash, grantHash, sourceSequence, policyDigest, policyVersion (fixed policy), runnerManifestHash, executionWitnessId, startedAt, finishedAt, treeStoppedAt, effectiveExpiry, artifacts (Artifacts), isolation (Isolation), resources (Resources), failures (empty array), checks (Checks), witnessHash, workerSeal (Envelope of Seal) |
| Result | command (fixed request), cwd=fixture-root, code=0, stdout, stderr (raw matching UTF-8 text), foremanEvidence (Evidence) |
| Receipt | protocolVersion=2, taskId, workerId, kind=verify, resultHash, verifiedAt, promotionBundle=null, idempotencyKey, coordinatorId, result (Result), governance=null, signatureAlgorithm=hmac-sha256, signature (64 lower-case hex) |
| Detail | history (History), timing (Timing), measurements (list of signed Measurement), witness (signed Witness), receipt (Receipt) |
| FailureDetail | history, timing, measurements as in Detail, witness (signed Witness or null), noLaunch (signed NoLaunch or null), failureSeal (signed Seal) |

**Digest chain.** bindingHash = H(Binding). observationHash = D(FOREMAN-observation-v1,Observation). Compute ByteRef from independently decoded exact bytes. The supervisor captures them independently before signing. timingHash = H(Timing). witnessHash = H(signed Witness). Use the complete Result with only foremanEvidence.workerSeal omitted for resultCoreHash = D(FOREMAN-result-core-v1,resultCore). Insert signed success Seal, then resultHash = H(Result). Apply HMAC-SHA256 to canonical {taskId,workerId,kind,resultHash,verifiedAt,promotionBundle}. receiptHash and evidenceHash cover the complete Receipt and Evidence. No later object occurs in an earlier hash. Require exact duplicated environment, IDs, argv, hashes, measurements, events, timestamps and counters. startedMs matches launched, exitedMs matches exited and stoppedMs matches tree_stopped.

**Nullability.** Success requires completed status and disposition, CHECK_PASSED, noLaunchHash null, full witness, no null measurements, signal null, exitCode 0, executions 1, clean unchanged scope, no timeout or truncation, all counters and remainingDescendants zero. Failure always has null resultCoreHash. A denied terminal needs signed NoLaunch with noLaunchHash = H(full envelope), no witness and no process. Only denied may have non-null noLaunchHash. Failed or cancelled terminal requires independently proved stop and matching signed witness. Interrupted or partial uses outcome_unknown. Only a nonterminal prefix has null terminalStatus. Adverse witness may be absent on unresolved paths. If present, only observationHash, executableHash, isolation, resources, individual counters, startedMs, exitedMs, stoppedMs and remainingDescendants may be explicitly null when unknown. A proved stop requires non-null stoppedMs and zero descendants. Absent witness means null witnessHash. Timing and history must remain provable or no seal is possible. Preserve the last authenticated record instead. No adverse value may be normalized to success.

## Verdict and recovery

| Record | Exact members and restrictions |
|---|---|
| Decision | missionId, stepId, attemptId, leaseEpoch, requestHash, taskId, receiptHash, evidenceHash, sourceSequence, verifierId, verifierBuild (ID), decidedAt, verdict (accepted or rejected), reason (EVIDENCE_VERIFIED or EVIDENCE_REJECTED respectively), nextStep (keep_disabled or review_violation respectively) |
| Commit | decisionEnvelopeHash, missionId, stepId, leaseEpoch, transactionId, durableByMs, cutoffMs, journalId, journalSequence, bindingHash, observedMs |
| Persistence | journalId, journalSequence, transactionId, bindingHash, commitProofHash, durableUpperMs, storageId, highWaterSequence |
| Delivery | binding (Binding), decisionEnvelope (signed Decision), commitProofEnvelope (signed Commit) |
| Ack | workerId, taskId, leaseEpoch, decisionEnvelopeHash, commitProofHash, mirroredMs, bindingHash, ackId |

Envelope hashes cover exact complete signed objects. commitProofHash = H(signed Commit). The signed Persistence record is read separately by digest, never inserted into Delivery. Require observedMs ≤ durableByMs ≤ durableUpperMs < cutoffMs and independent anti-rollback evidence. Compare historical sequence with the retained record at that position and reject any regression in the current high-water mark. The logical mirror time cannot prove flush. No decision on absent receipt or unverifiable origin. A valid authenticated but semantically rejected original may receive only rejection. A structurally invalid bundle is quarantined. Rejection can cover an authenticated original whose independent TAP interpretation fails even if worker claims pass.

## Size contract

| Object | Proposed hard cap |
|---|---|
| Request, Delivery, authenticated dependency bundle | 65536 bytes each |
| Detail or FailureDetail with all attachments | 524288 bytes each |
| History | 65536 bytes, 1–32 events |
| Each signed envelope including proof and acknowledgement | 16384 bytes |
| Authority header | 8192 ASCII bytes after canonical unpadded base64url, at most 6144 raw bytes |
| Raw artifacts | Input exactly 146, stdout ≤ 40000, stderr ≤ 8000 bytes |

Apply the smaller transport limit, reject duplicate binding or authority headers, cap received and decoded bytes before allocation, reject compression for this pilot and reject oversize at every nesting level. Precheck encoded request and header before consuming authority. Raw response limits include escaped JSON and duplicate legacy streams.

**Paper size boundary.** A 6144-byte authority envelope encodes to 8192 characters. 6145 encodes to 8194. Padded artifact strings at byte ceilings occupy 196 + 53336 + 10668 = 64200 characters. Worst-case JSON escaping of 48000 legacy stream bytes adds up to 288000 characters before delimiters, leaving 172088 bytes for every remaining detail byte. This is an upper-bound calculation, not a valid passing TAP sample. Paper maximum TAP grammar example using A's strict 16-line layout, CRLF including final terminator, durations 000001.123456789012 and 000120.123456789012, one fixed test, empty stderr. This gives 276 stdout bytes, 368 base64 characters, 310 JSON bytes including quotes for legacy stdout and 2 bytes for legacy stderr. The unchanged input consumes 196 base64 characters. Use maximum IDs and longest approved labels, one complete success chain and all eight signed measurement envelopes. At 16384 bytes per measurement, history 65536, witness and embedded seal 16384 each, the attachment budget consumes at most 229376 bytes before enclosing punctuation and remaining fields. Verify the entire encoded detail against its own cap independently. These paper bounds still require joint canonical byte vectors before operational use.
