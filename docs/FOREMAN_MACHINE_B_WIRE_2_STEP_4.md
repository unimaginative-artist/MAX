# FOREMAN P2.1 · B-P21-W2-S4-01

[Joint Step 3 acceptance](FOREMAN_MACHINE_B_WIRE_2_JOINT_STEP_3.md) precedes this worker checkpoint. **Step 4 awaits independent comparison by A. Step 5 held.** MAX Prime alone coordinates. SOMA alone decides. No mirror, Ack, verdict issuance or count by B. Disabled by default, zero inference, no operational keys, live staging, host validation, deployment or Phase 6.

[Canonical packet](FOREMAN_MACHINE_B_WIRE_2_STEP_4.json) contains 14470 bytes. SHA-256 01f0c28d7a1f1128e8d1f0e5cf4c3e9654f6fc9e215b02245988212276818b73. Public synthetic test data only. Never submit or install.

## Reproduce independently

1. Start each record in a separate disposable universe with B Step 3 positive original, published at T+1800. Accepted and rejected are mutually exclusive simulated SOMA inputs for the same receipt. Rejection exercises authentication of a negative verdict only. It makes no assertion that A should reject this TAP. Verify the exact binding, full receipt and evidence, terminal sourceSequence 7 and pinned verifier identity.
2. Derive three Ed25519 example seeds as raw SHA-256 of UTF-8 FOREMAN/P2.1/step4/offline-only/ followed by test-only.step4. and the exact type Decision, Commit or Persistence. Independently pin purposes and identities. Use frozen domains. Delivery excludes Persistence. Check complete signed envelope hashes. The fixture historical interval ends at T+30000 exclusive. Current pair-only read permission extends to T+60000 exclusive.
3. Reproduce the five-field no-store lookup. Match one original proof, exact flushed transaction and protected position 7 at retained head 8. Compare first read at T+2500 and recovery at T+31000 with head 10. Preserve original hashes across reopening. No replacement, retrospective signing or execution grant. REPLAY denotes eligibility for read-only recovery. Ack and counts remain outside this checkpoint.
4. Use mapped stop 1500, decision 2200, flush and observation 2300, durable bound 2350, persistence 2450 relative to T. C is 29000 with uncertainty already accounted for. R is 4000. Upper 5500 passes, 5501 fails RESERVE. Equality with C fails CUTOFF. For each of 26 controls start fresh, merge options into the named payload before signing and derive downstream hashes again. Apply reply overrides last as nested patches. Missing rows withhold reliance. N48.04 changes the transaction uniqueness observation. Also compare head 10 reverting to 9, replacement at the original position and unavailable or duplicate rows.

## Local evidence and gaps

B passed 582 Node tests including 51 Step 4 tests across test/foreman/*.test.js and the RemoteSwarmWorker and ClusterControlPlane regression suites. Python verify_step4.py independently checked six signatures, bindings, both chronologies and four boundary controls after rechecking Step 3. Node regenerated the exact packet. Step 1 verification matched 79 occurrences across 15 domains.

N36.03–05, N38.01–03 and simulated N48.01–05 are exercised on B. N39.01 covers read recovery only. N36.01–02 concern sealing. N37 and unique verdict transactions require A's own comparisons. No host evidence is claimed. Current read authorization, protected storage, independent head, clock mapping and flush observations are doubles. SQLite retains observed positions and highest head across ordinary reopen. The separate head double assumes independent continuity. Actual storage durability and protected trust remain unvalidated.

| MAX relative path | Bytes | SHA-256 |
|---|---:|---|
| docs/FOREMAN_MACHINE_B_WIRE_2_JOINT_STEP_3.md | 1545 | 70b7642394e3c32081b9e0e4612c4f804b2f2ec2f2bb397d8df053e77b47e3a5 |
| docs/FOREMAN_MACHINE_B_WIRE_2_STEP_4.json | 14470 | 01f0c28d7a1f1128e8d1f0e5cf4c3e9654f6fc9e215b02245988212276818b73 |
| test/foreman/wire2/reliance.js | 5513 | 2d0f22dcbc0304303b411e8d29a067b29527410b3d35bcefec613188c9a5c25f |
| test/foreman/wire2/step4-data.js | 6428 | 412c3b32f0578c69ec73cf1ecc5c6bc2396fb23d423abf13a2f1de8f48096fdd |
| test/foreman/wire2/verify_step4.py | 3842 | 2308cf9bbe0db0f07c36623ab1eec2c6555d1ec51f7a930ad29a92b9a959a640 |
| test/foreman/wire2-reliance.test.js | 3939 | 5fd9ed4183325757b7b07da425423e009bcf33cdd35d4ff516f7f695fd3e98ad |
| test/foreman/wire2/step3.a.json | 12855 | 0d836398bebfe409fd572dbc483afae3f53817b9d465fc8186dc2f0918ecf972 |
| test/foreman/wire2/compare_step3.py | 6614 | dd6a2da7acd6a03d1c7ad6baac021e7a02da00143072ddace5a203e645b6220e |
| test/foreman/wire2-reciprocal.test.js | 781 | e5442c6cabc6cc1fc2fe6978da1efd56d452aebda5301763c1c96ddbbab6d81a |
