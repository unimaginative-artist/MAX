# FOREMAN P2.1 · B-P21-W2-S5-01

[Coordinated Step 5 start](FOREMAN_MACHINE_B_WIRE_2_STEP_5_START.md) confirmed after A's readiness note. **B worker checkpoint ready for independent comparison. Joint Step 5 acceptance pending.** MAX Prime alone coordinates. SOMA alone decides. No operational keys, inference, live staging, deployment, host validation or Phase 6. Isolated test modules only. No production routing or configuration changes.

[Canonical packet](FOREMAN_MACHINE_B_WIRE_2_STEP_5.json) is 9009 bytes. SHA-256 7d4c8fd46abfb08ff49f9973231b2aee59b11f010b850b92fab82fe3112700ed. Never submit these public examples.

## Reproduce independently on A

1. Reopen each B-P21-W2-S4-02 universe independently. Verify original current permission, historical custody, delivery, authenticated original proof and journal position. Compare all fields of the binding and all three hashes. The independent original links in B's simulation come from the Step 4 checkpoint. Compare decision identity against offline.s2.soma. Do not combine the accepted and rejected test stores.
2. Ack uses worker machine_b, explicit mirror purpose, original pair and test-only.step5.Ack. Derive the public example seed as raw SHA-256 of UTF-8 FOREMAN/P2.1/step5/offline-only/test-only.step5.Ack. Pin interval [T,T+40000). The signed bytes cover FOREMAN-mirror-ack-v1 followed by LF and canonical {keyId,payload}. Compare all eight payload fields. The example ackId is offline.ack. followed by H(links). This is a fixture convention. Decode ackBase64url as unpadded base64url of the entire canonical signed envelope. Compare its raw SHA-256 with ackHash.
3. T is 1924992000000 ms. Mirror time T+2600 is logical. A separate simulated observation records persistence at T+2700. Lose the reply, change the active signing key, reopen at T+31000 with current read and mirror permissions through T+60000 exclusive. Head 8 advances to 10. Retain original position 7. Return the same 644 bytes. Acceptance yields REPLAY and rejection yields REJECTED. Both remain at seven worker events, one mirror, one signing call and one stored Ack each. The accepted count belongs to A and must remain one for the accepted example and zero for rejection. B never credits either.
4. Compare N39–41, N44 and N49 with P2.1 interpretations. A conflicting delivery before insertion has no mirror. A later conflict preserves pending or acknowledged state. Missing exact bytes or missing historical pin leave the Ack pending. No retry signs again. Unauthorized reads return no bytes. N41 models ambiguous submission lookup only. A should verify independent acknowledgement rejection and authorized redacted projections including missing or stale telemetry, pending Ack, repeated reload and unauthorized access. No host tests.

## Results and gaps

B passed 626 Node tests including 38 mirror tests with zero failures or skips. Run node --test --test-reporter=spec test/foreman/*.test.js test/unit/core/RemoteSwarmWorker.test.js test/unit/core/ClusterControlPlane.test.js from MAX. Python -B test/foreman/wire2/verify_step5.py independently regenerated both exact envelopes and checked the original signatures and hash chains.

[Matrix evidence index](FOREMAN_MACHINE_B_WIRE_2_STEP_5_MATRIX.json) uses the frozen P2 matrix and P2.1 interpretations. Rebuild with python -B test/foreman/wire2/matrix_step5.py followed by the UTF-8 Node spec report path. All 225 IDs across 52 families are listed. D 116, J 47, H 52, J+H 5 and D+H 5. Related passing test titles are linked for 86 IDs including five mixed cases. 139 lack an explicit local link. A title match does not certify a full profile. All 62 host-dependent cases remain open. Merge A's independent evidence per variation before considering joint closure.

The mirror and intent share an immediate SQLite transaction. A separate transaction stores the verified signed bytes before any response. Independent continuity, authenticated peer facts, storage timing, protected heads and custody are simulated. Reopen keeps the independent observer in memory. No claim of physical durability, process-wide restart survival after observer loss or real trust isolation. No further phase is authorized.

| MAX relative path | Bytes | SHA-256 |
|---|---:|---|
| docs/FOREMAN_MACHINE_B_WIRE_2_STEP_5_START.md | 1141 | 2b1c1f67267418f354e8e37bc9a27dd626b5cf4e2b60452225dd7f466a3f4fcd |
| docs/FOREMAN_MACHINE_B_WIRE_2_STEP_5.json | 9009 | 7d4c8fd46abfb08ff49f9973231b2aee59b11f010b850b92fab82fe3112700ed |
| docs/FOREMAN_MACHINE_B_WIRE_2_STEP_5_MATRIX.json | 66769 | 81331abe27289f7cd6721a96357bcd8fffd12ffb5db7f8c392abb125aad26aad |
| test/foreman/wire2/mirror.js | 5782 | 226bdac33c9ec6760ea6f1fb29e72c72754823bea7b79f97b2240434e90e88cc |
| test/foreman/wire2/step5-data.js | 4035 | bdaa52ef50f8713c04191809d8b34022f9d0d56fd006baccd39ff0326febc92a |
| test/foreman/wire2/verify_step5.py | 2268 | c294403cd1cef632ef852b492da64be0b3819a17c42bfbedc4cdba9a81c3789b |
| test/foreman/wire2/matrix_step5.py | 2999 | e2b83b5d467c55c150ce1e463767bf555b4f848eedf16034d1f5448bda85b0a3 |
| test/foreman/wire2-mirror.test.js | 7302 | 7b5879b528b4be776b92dc90759b5cb90e37c581971a9111e604cc24da10595d |
