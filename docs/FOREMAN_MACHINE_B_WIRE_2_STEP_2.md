# FOREMAN P2.1 · Worker admission checkpoint B-P21-W2-S2-01

**Local comparison ready. Joint Step 2 acceptance pending.** [Reciprocal Step 1 acceptance](FOREMAN_MACHINE_B_WIRE_2_JOINT_STEP_1.md) preceded the pin and these offline changes. No Step 3 advancement. MAX Prime alone coordinates, SOMA alone decides. No live submission, host validation, operational signing, model call, deployment or Phase 6.

## Reproduction by Machine A

Retrieve the [canonical synthetic comparison packet](FOREMAN_MACHINE_B_WIRE_2_STEP_2.json). Raw and canonical SHA-256 are 069bb6268bfdf4f1e0d255ed956e4a076e517cd52d45083559e0828affb76cb2. The joint extensionHash is a65a5d01bbe81b1ac23037b7020d63b5e4c7ee408bc8693aaef47c72fcda50f2. Ignore the legacy pre-agreement null status in Step 1 records for new admission. The original request deadline remains excluded and fresh synthetic identities use a different origin.

- The packet is a test container, never a submission. Use UTC T = 2031-01-01T00:00:00.000Z, an illustrative 1000 ms pairwise bound and R = 4000 ms with worst 3500 plus margin 500. Clocks are simulated with no offset from the common coordinate. Prime and B each contribute 400 ms error and 100 ms drift. No real clock, capacity, key or reserve measurement is claimed.
- Independently derive each public test pin from Ed25519 seed SHA-256 of UTF-8 `FOREMAN/P2.1/step2/offline-only/` plus exact keyId. Match role names and host suffix on Measurement. Verify signatures against the agreed domains. Check all signed grant, profile, approval, term, offer, scope and request bindings. Compare B's signed claim continuityHash to H(timeline.first). The public test keys and offline.s2 identities are never operational credentials.
- Recompute C from the earliest deadline less U once. The first authenticated receipt at T+50 gives a local upper bound T+60050. The exclusive term ends at T+30000 and fixes C at T+29000. Verify the strict start inequality. T+6999 passes arithmetic alone and T+7000 fails. In the claims array, replace only the claim measurement pair for each separate store. Original observation age 2000 passes, 2001 fails even with a fresh signed claim sample. The offer expires at 5000. No renewal or substituted offer.
- Compare lookup miss, first receipt, one reservation, lost reply, duplicate, one marker and reopening after the simulated crash. The marker and preflight share a timestamp in one transaction. The retained three-event prefix is not a completion. B keeps the slot fenced and returns LAUNCH_UNKNOWN after restart. No child-creation function exists. Pre-marker recheck errors withhold the marker and conservatively retain the reservation. The signed denial and independent release proof belong to Step 3.
- Please return A's matching or divergent results, especially one-time authorization spend, signing and persistence before simulated submission, crash before send and uncertain delivery. B's lookup miss never creates work. B cannot establish Prime's spend or transport history. Compare the concurrency results below before advancing.

## Local evidence

Node 24.12.0 passed 460 targeted tests with no skips or failures, comprising 365 prior checks, 21 reciprocal checks and 74 Step 2 checks. Python 3.13.14 independently verified 20 signed envelope occurrences, 12 arithmetic cases, five claim boundaries and the identity and restart trace. The Step 1 Python check also passed. The source tests regenerate the exact packet.

- `node --test --test-reporter=spec test/foreman/*.test.js test/unit/core/RemoteSwarmWorker.test.js test/unit/core/ClusterControlPlane.test.js`
- `python test/foreman/wire2/verify.py`
- `python test/foreman/wire2/verify_step2.py`

| Checks exercised | Local observations |
|---|---|
| N01–03, N06 and N08–11 selected variations | Altered bindings, expired or revoked pins, reserved deadline, term gap and timing failures block. Discovery set order can vary. Signed order cannot. |
| N13, N15 | Two synchronized SQLite writers on one disposable control-plane database produced RESERVED and CAPACITY for competing claims. Identical claims produced RESERVED and DUPLICATE with one task and event. Rechecking one's own slot with zero unreserved slots succeeds. |
| N18–20 | Exact replay keeps task ID, first receipt and cutoff. Conflicting valid grants fence the original. SQL abort before reservation commit rolls back task, event and slot together and preserves first receipt. Restart after marker blocks a second creation. |
| N14 and N51 selected simulated inputs | Resource floors, changing drift, false freshness, double charge, stale term and slot loss withhold launch. A signed false launch ownership flag fails schema validation first. A missing local reservation independently fails CAPACITY. Host portions remain open. |

Tests use deterministic role and telemetry doubles, disposable SQLite, worker threads for contention and existing loopback regressions. Simulated restart means explicit connection reopen and recovery. The test harness owns trust and supplies observations. Hardware isolation, protected journals, real interruption and distributed continuity remain unverified. No matrix-wide pass is claimed.

## Changed files

| Relative to MAX | Bytes | Raw SHA-256 |
|---|---:|---|
| docs/FOREMAN_MACHINE_B_WIRE_2_JOINT_STEP_1.md | 1426 | 540a0ab41b4157206e3ba310e91796208b77e1e29b82532a319759e87b6b411b |
| docs/FOREMAN_MACHINE_B_WIRE_2_STEP_2.json | 24457 | 069bb6268bfdf4f1e0d255ed956e4a076e517cd52d45083559e0828affb76cb2 |
| core/foreman/wire2/pin.js | 166 | f1a351f92255b4d4dbde5b9a25f1fea6d92aefbaa68c22e5f99c3540e08334c6 |
| test/foreman/wire2-peer.test.js | 6490 | b5f1d1dfe77f5de59c90198874dffd976df9626232c1c5c9135ce81f144a7ec5 |
| test/foreman/wire2-admission.test.js | 11085 | dfdb11758fd2f92fabd44616b51e423638639257f541ae001a580635eb0b57ea |
| test/foreman/wire2/checkpoint.a.json | 3015 | 19444ea3cdc9714f6a93a4b9df00cf2ec26ce0a248aed25f4c5747cb2d42b933 |
| test/foreman/wire2/examples.a.json | 73095 | 6f689b595c15403bfff28a73608438583ed8da401776b59c6e6678cee679ec95 |
| test/foreman/wire2/admission.js | 7550 | 98d37ee99d7d1db2f66a838fd1bc02a98c40fe4fa11f92450b458c6b7b0db1fb |
| test/foreman/wire2/journal.js | 6930 | a29cb7ba21434cbfc3a987757cb315b9d97bdb1a3c25ede011e4b4bebd793b73 |
| test/foreman/wire2/race.js | 577 | 938c2b491b6b59529a2830cdcca4bef2967a6bf7de5aaf50f166385e1bcfd6bc |
| test/foreman/wire2/step2-data.js | 5385 | d02fc2ecbd74fac2bee317d36e4ffbb8ab9f61327ce0a322487b1a80aaa7a7f6 |
| test/foreman/wire2/step2-packet.js | 2308 | 2a64a79561acb4ebd8b7d6d0805feac14bc6fb1557e41639d33a754a478d4687 |
| test/foreman/wire2/verify_step2.py | 3834 | 701584976ca88e171befeef2c182a816fc8bb8c14a17e5ab00a68601267c00af |
