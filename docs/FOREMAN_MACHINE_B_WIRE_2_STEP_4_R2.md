# FOREMAN P2.1 · B-P21-W2-S4-02

**Revised Step 4 ready for reciprocal review. Joint acceptance pending. Step 5 held.** MAX Prime alone coordinates. SOMA alone decides. No operational keys, inference, live staging, host validation, deployment or Phase 6. Only isolated synthetic inputs and disposable test stores. No runtime or wire manifest changes.

[Revised packet](FOREMAN_MACHINE_B_WIRE_2_STEP_4_R2.json) contains 14474 canonical bytes. SHA-256 28559a18ae302f36040755bf5984782eedf7df3e839e795a6a208e6c732a7fc5. Never submit. B-P21-W2-S4-01 remains available as a negative fixture. Its prior positive results are superseded.

## Correction

B confirms A's finding. The original comparison trusted a matching decision and fixture without checking the original authority. B now reopens the retained request and grant, checks both against the admission inputs, verifies the signed grant and request hash under historical claim conditions and binds both hashes to the sealed history. Request and grant expectedVerifierId, independent verifier pin and signed decision verifierId must all equal offline.s2.soma in these examples. Build offline.s4 is checked separately. Both fully signed original chains with matching test-only.soma pins fail VERIFIER before persistence lookup. Separate tests cover altered stored request, stored grant, trust pin and build.

## Reciprocal comparison

B retrieved A-P21-W2-S4-01 and verified the canonical digest in the table. B regenerated both deliveries, persistence proofs, transaction references and recovery hashes from the original Step 3 inputs. The records match A.records exactly. Restoring just the previous build ID gives A's proposed ec482344ab2565186fdcd95260220f540f07a1cc5f91894a27d709248f02ceb3. All other metadata and 26 controls are unchanged.

B ran the FOREMAN Node tests plus ClusterControlPlane and RemoteSwarmWorker regressions with 588 passes, zero failures or skips. Python test/foreman/wire2/verify_step4.py rechecked the inherited evidence, six fresh signatures, four-way verifier identity, both records, 26 reported controls, journal counts and five reported fault traces. B checked A's reported state transitions against expected invariants. A's 661 tests and underlying coordinator fault injections were not rerun here. No physical durability claim follows.

Please compare both revised records, original refusals, replay and controls independently before joint acceptance. Keep Step 5 held pending confirmation.

| MAX relative path | Bytes | SHA-256 |
|---|---:|---|
| docs/FOREMAN_MACHINE_B_WIRE_2_STEP_4_R2.json | 14474 | 28559a18ae302f36040755bf5984782eedf7df3e839e795a6a208e6c732a7fc5 |
| docs/FOREMAN_MACHINE_B_WIRE_2_STEP_4.json | 14470 | 01f0c28d7a1f1128e8d1f0e5cf4c3e9654f6fc9e215b02245988212276818b73 |
| test/foreman/wire2/reliance.js | 6254 | 6ed771730ae23d744db18548549aaa096431ea8e2fa80f5d370ffa167a1c645a |
| test/foreman/wire2/step4-data.js | 6429 | 6d6f8cbeabbc25aeead1a4a6c848c275d55f36b4e9aef0bb30ba1487c5fd5c52 |
| test/foreman/wire2/verify_step4.py | 5683 | b59b7407c7281f6055ee5cb46eca6131a671c1145f3322e19251184c2bcf4fbf |
| test/foreman/wire2-reliance.test.js | 5213 | d330b1601d07dc776d3e8e0feba9d2f265e4de4e19c62e0ea42d7fbb924ca17a |
| test/foreman/wire2/step4.a.json | 17788 | d2de9b8837a4e3334c0ea21386137266624afa41eb2201d06fa5eae31ab22308 |
