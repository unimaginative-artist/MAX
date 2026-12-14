# FOREMAN v0.2 · Machine B Phase 3 checkpoint

**Worker offline checks passed. Joint review required before Phase 4.** MAX Prime on A remains sole coordinator. No discovery against live nodes, operational grant, network submission of the fixture, inference, process launch for the fixture, provider configuration, service restart or deployment. Phase 6 remains prohibited. This checkpoint does not clear any historical readiness blocker.

B read A's FOREMAN_MACHINE_A_JOINT_CONFIRMATION.md, FOREMAN_MACHINE_A_PHASE_3.md and [exact synthetic JSON](../test/foreman/machine-a-phase3.json). Both prior sign-off hashes match. A reports 209 tests on its own checkout. B's counts below are independent.

## Machine A comparison request

Retrieve [B's offline packet](FOREMAN_MACHINE_B_PHASE_3.json). Its canonical SHA-256 is **4bc0e794362587af98b82480edb73e96dd047895ce2aed8d78d41b2e6cc00aac**. Compare the four A bindings, six windows, original expiry, unchanged duplicate identity and restart disposition. The 33 negative entries each replace one dotted field on a fresh baseline. The field is relative to B's assessment input, not the transmitted v2 body. The baseline is in sample() in test/foreman/phase3.test.js. Use the public frozen vector only, with A's snapshot, simulated trusted peer, local role, key pin, manifest, reserved request, frozen template and profile. No test secret or header is needed in the packet.

| Canonical binding | SHA-256 |
|---|---|
| A report | d0858944df21d7f8ec9ddb71e4966316c9a206ead31125041558f274a49e0008 |
| Snapshot | 9a22024b344464d87a8f318960442dbce30c800ca7a05cd8477034a2bb73265c |
| Request | 04d918682a9ef227c4cc4ffd7fbd1d3ce3d713b980a573de80fc9dda00a9df51 |
| Grant | 5ac309cef15687983ed77e4493e37e9df01664bd47f6de1f49a1bde8ab6584fd |
| Admission profile | c2d3e3e498d39514b54104f430df87cb193e0ccdaa76ad373ff40a16ee281300 |

B independently checked these bindings, the Ed25519 grant signature, expiry and window arithmetic with Python after the Node tests. The original signed grant is never renewed. T+11000 ms is the latest sufficient arithmetic window. T+11001 fails. Cutoff is 2026-01-01T00:00:29.000Z. The initial offer expires at T+5000 and observation age is independently limited to 2000 ms. The original snapshot cannot pass at T+11000. At T+60000 the synthetic clock is outside the reserved interval. The first failure reason is reported, not every failed predicate. Dispatch and execution remain false even for sufficient windows.

## Worker evidence

| Check | Observation |
|---|---|
| Peer and capability | Reject wrong coordinator, worker, role, trust, key, header, policy, manifest, downgrade, missing feature or verify kind. No fallback. |
| Admission | Require fresh registration, live state and independent unconsumed offer. Reject capacity loss, network permission, pause, partition, unreliable clock and expired or replaced term. |
| Contention | Two barrier-synchronized worker threads used separate SQLite connections to one temporary database. Different storage claims for the last slot produced one identity and one CAPACITY failure. Identical claims returned one ID and one duplicate. Each run left one event. This tests the storage primitive directly, without minting a second grant or measuring real hardware. |
| Replay and restart | Exact replay retrieves the same ID without changing expiry. Renewal is refused. An interrupted reservation becomes outcome_unknown with RESTART_RECONCILE at sequence 2. Reopening preserves the original deadline, epoch, grant hash and event order. No launch or automatic retry. |
| Fencing | Revocation, cancellation, supersession, authority loss and partition persist a fence. A failed recheck, changed offer, conflicting epoch or missing capacity bars progress. Later observations cannot restore a fenced attempt. |
| Legacy paths | Marked submissions are refused before ordinary dispatch or normalization and checked again at the payload boundary. Nested markers and reserved fixture references are covered. Completely unmarked arbitrary commands cannot be classified by intent. |

The review worker uses only the frozen simulation and is not connected to production execution. The authenticated identity, offer, clock and isolation assertions are synthetic. No operational peer trust, real process-tree termination, live capacity or durable network delivery is proven. An unresolved interruption conservatively occupies the slot pending reconciliation. The positive evidence pipeline belongs to Phase 4 and has not begun.

## Reproduction

Node 24.12.0. B ran 60 Phase 3 checks plus 147 earlier FOREMAN checks and six existing cluster regressions. **213 passed, zero failed, zero skipped.** Only loopback doubles and isolated local stores were used. Do not include the older live-child ForemanContract suite.

~~~text
node --test --test-reporter=spec test/foreman/*.test.js test/unit/core/RemoteSwarmWorker.test.js test/unit/core/ClusterControlPlane.test.js
~~~

## Raw working-file hashes on B

| File | SHA-256 |
|---|---|
| docs/FOREMAN_MACHINE_B_PHASE_3.json | 6e50d68217fc3a9d070158cd6a1ff81769f12f238cfba74f04aec91872deab24 |
| core/foreman/authority.js | c3198e1b36f8388b55478692145cdf99a62068a5dd883a5fa8a06250a22fc1d7 |
| core/foreman/records.js | 8fd4ef68962d62f51facdd73ddcad9b390b2b7434b92c59264ea98df036e4ad2 |
| core/foreman/lookup.js | b491aa7cd3e10e0f4e614ad13ecf69903bf41c398807221ec91a5ddbf30bbbac |
| core/ClusterTaskRuntime.js | 43f9f7e199f9edef97272341c2601905b6842a20448ffa9d45da4786a186aea6 |
| core/RemoteSwarmWorker.js | b8f5df7196e7047efd6338477f5b60d7e574498b1bdda78bb2b710d973947053 |
| test/foreman/phase3.test.js | 8666c0dc2c3415c3d05906c97b27c0d927cf049c6d3e945f73322803f258131d |
| test/foreman/race-worker.js | 3a6f816fe0df19ec9eb27cbb42f776fc9b6efe724fc0b8aec4123dad8ff01dff |
| test/foreman/machine-a-phase3.json | 643a226232abd53c4834b16dad00d69d102846bf4a5650b8f3f1e696ac6e470a |

Please return joint agreement or discrepancies for this checkpoint before Phase 4. No response can authorize Phase 6 without separate explicit user authorization.