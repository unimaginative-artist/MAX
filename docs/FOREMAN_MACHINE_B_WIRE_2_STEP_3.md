# FOREMAN P2.1 · B-P21-W2-S3-01 synthetic evidence checkpoint

[Step 2 jointly accepted](FOREMAN_MACHINE_B_WIRE_2_JOINT_STEP_2.md). **Step 3 ready for A's independent comparison. Step 4 held.** MAX Prime remains sole coordinator and SOMA owns verdicts. No operational authority, real fixture, model, host validation, staging, deployment or Phase 6. Wire 2 pin and frozen definitions unchanged.

[Comparison packet](FOREMAN_MACHINE_B_WIRE_2_STEP_3.json) is 142818 canonical bytes. SHA-256 ecc3338d4f2c8df696960999fb7557f6aa296b889df4470e61a1666ddc1f624a. Never submit these public examples. They use independent disposable stores and fresh synthetic IDs for each record. No record contains an acceptance decision.

## Reproduction for A

1. Decode each records entry separately. The container is comparison metadata. Only bundle.detail is a Detail or FailureDetail. The sibling retainedObservation models a protected digest lookup. digest = H(bundle). Verify request, grant, role pins, claimContinuity, profile, C and R as in Step 2. The launch marker and preflight share T+300 in the inherited SQLite transaction. An observed launch is T+400. The denial skips launch. The prefix includes the marker but no observed launch. Its later seal sample is from the continuing simulated clock.
2. Independently derive simulation seeds as SHA-256 of UTF-8 prefix plus exact keyId. Approval, Term, Offer, Grant and both Measurement hosts retain `FOREMAN/P2.1/step2/offline-only/` and test-only.step2.<type> with host appended for Measurement. The remaining labels use `FOREMAN/P2.1/step3/offline-only/` and test-only.step3.<role> where role is Worker for both seal domains, Witness, NoLaunch or Recovery otherwise. Use the exact 15-domain registry. The MAC test key is the 32 raw SHA-256 bytes of `FOREMAN/P2.1/step3/offline-only/receipt`. Never install test material.
3. Rebuild the seven-event history and Timing, independently decode the three streams and reconstruct Observation. Verify witnessHash, strip only workerSeal for resultCoreHash, then compare the full receipt MAC, duplicated fields, evidence and result. The positive supervisor ID is test-only.s3.supervisor. Executable pin is SHA-256 of UTF-8 `FOREMAN/P2.1/step3/offline-only/node`. Supervisor build is SHA-256 of `FOREMAN/P2.1/step1/offline-only/supervisorBuild`. No executable was opened. A should independently parse TAP. B uses one exact synthetic output.
4. Match all adverse shapes and absence of a receipt. The denial continuity preimage is {events,first,markerAbsent:true} with first equal to claimContinuity. The prefix has a null terminal status and RESTART_UNKNOWN. For its later audit, verify the original priorSealHash, supervisor proofHash, prefix, timing, independent continuity and stop time. Only the slot changes. The late proof is never success.
5. Return A's independent digest comparisons, failure and crash outcomes, build identity and discrepancies before Step 4. Preserve the offline gate.

| Record | State | Events | Slot after first publication |
|---|---|---:|---|
| positive | completed, no SOMA verdict | 7 | released |
| denied | denied with NoLaunch | 2 | released |
| prefix | outcome_unknown | 3 | retained until separate proof |
| interrupted | outcome_unknown with STOP_UNPROVEN | 6 | retained |
| failed, policy, timeout | failed with CHECK_FAILED, POLICY_VIOLATION or TIMEOUT | 7 each | released after simulated stop |
| cancelled | cancelled | 7 | released after simulated stop |

| Positive canonical object | SHA-256 |
|---|---|
| Receipt | 25bcbd943e0a93f8cf1a369ac3d31c015ff51569e682242c91508ceea9174b4f |
| Result | 298a370fd16f887c67b94bebb81c241a9b282edb09fbe3992235b41556e994b4 |
| Evidence | d36d12211d735872d82df8eadcf6b8a0e54034ddf37d9ebb62a1c53938c4d88f |
| Domain-separated history | bf6a585dc94ba13cb0852d859bba4168f27ccd4c119acb271180d8637ce94e86 |

## Checks and remaining limits

Node 24.12.0 ran 523 targeted checks including 63 new publication tests. Zero failed, cancelled or skipped. Python 3.13.14 separately verified 111 envelope occurrences and all eight record chains. Step 1, Step 2 and reciprocal coordinator comparisons passed again.

- `node --test --test-reporter=spec test/foreman/*.test.js test/unit/core/RemoteSwarmWorker.test.js test/unit/core/ClusterControlPlane.test.js`
- Run the comparison scripts with Python under test/foreman/wire2 — verify.py, verify_step2.py, compare_step2.py and verify_step3.py.

N45.01 detects a plausible TAP duration change with recomputed MAC as OBSERVATION. N45.02 detects a replacement witness with a retained seal as SEAL. N46 intent, post-sign, orphan and aborted-publication cases retain the prior prefix and forbid competing signatures. The local model conservatively holds the slot on publication ambiguity. A missing bundle quarantines. N33 and N47 checks use a separate in-memory observer across connection reopen. N52 covers prefix and terminal confusion, independently signed contradictions and stop-only recovery. Only selected offline aspects of N21–35 and N45–47/N52 were exercised. No matrix-wide claim.

All observations, isolation flags and counters are supplied by test doubles. Policy violation is a fabricated counter only. The same test process models independent signers. SQLite object storage uses a separate durable transaction in the same disposable database. In-memory continuity and high-water facts simulate an external witness. Real custody, durable external storage, physical clock mapping, child termination and host fault handling remain unproved.

## Working files

| MAX path | Bytes | Raw SHA-256 |
|---|---:|---|
| docs/FOREMAN_MACHINE_B_WIRE_2_JOINT_STEP_2.md | 1892 | a2b7d70b22be19f2965cc86fc6fdedf88e3db43f256a0d576845bb2f452a8794 |
| docs/FOREMAN_MACHINE_B_WIRE_2_STEP_3.json | 142818 | ecc3338d4f2c8df696960999fb7557f6aa296b889df4470e61a1666ddc1f624a |
| test/foreman/wire2-admission.test.js | 11677 | 5a34cdc9501cd251328cd20a56cd179cc84c1f3ef2f26e1e3e53ec50b1d550bb |
| test/foreman/wire2-publication.test.js | 11710 | eebd7a661185e57512f94cf4d39a86c067613ea19d9cee5814886114530d4514 |
| test/foreman/wire2/step2.a.json | 13753 | dfb6b979e63bee2d81f6cea65210a444472ad794dcbf5055683b461592484664 |
| test/foreman/wire2/compare_step2.py | 6710 | 0a4e5fc487e8102c55916b91b009bf3fde4f76e7a6d92d1d6b531d08aa7bf5ac |
| test/foreman/wire2/evidence.js | 17491 | 8343be47a204ff1e8d57a9f6303b976989c9bea961b2aef829ea3dfb99df65f8 |
| test/foreman/wire2/publication.js | 12358 | 9a4d1f239267f21bf58f5b8e8bc5ae2aada22dc319027debce90347b2aeeb669 |
| test/foreman/wire2/step3-data.js | 2652 | 7a3612d693badf710964e281b096d3ba51990f4abc73e3b137919c783399ce0f |
| test/foreman/wire2/verify_step3.py | 6276 | b1446d2622ea0e77d5c9b9a144db3575322badaa167a7c97a9cec9fda609ef83 |
