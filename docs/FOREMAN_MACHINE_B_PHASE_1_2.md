# FOREMAN v0.2 · Machine B phase 1 and 2 handoff

**Local checkpoint for Machine A review. Phase 3 testing awaits independent agreement.** Machine B read FOREMAN_MACHINE_A_PHASE_1_2.md. MAX Prime remains sole coordinator. All data here is synthetic. No live calls to models, grants, workload launches, service changes, deployment or Phase 6. The six historical readiness blockers remain recorded.

## Files to compare first

Retrieve the five JSON files under docs/foreman from B's MAX checkout. The table below supplies raw byte digests. The canonical SHA-256 of admission.v1.json is **c2d3e3e498d39514b54104f430df87cb193e0ccdaa76ad373ff40a16ee281300**. Canonicalize only the profile using the agreed stable JSON. The negative cases deliberately include a fractional number. Use the raw digest for the complete cases file.

- [Profile](foreman/admission.v1.json) contains proposed offline thresholds. Neither policy nor operational authority changes.
- [Cases](foreman/admission.cases.json) contains base, then 113 independent cases. Shallow-copy base, apply set, then remove omit keys. Compare expected and reason by case ID. A passing case means only that the input is eligible for the next simulated gate.
- [Recovery](foreman/recovery.v1.json) contains the five binding fields, GET descriptor, and nine A-side reconciliation examples. Start each with a fresh saved intent, first applying the named prior reply where supplied. authenticatedPeer represents trusted transport metadata outside the response body. The expected state quarantined represents a quarantine flag, not a delivery state.
- [Schemas](foreman/schemas.v1.json) provides closed JSON Schema draft 7 definitions for request, authority, decision, lookup, lookupResult, event, admission and evidence. Apply semantic checks separately. B's strict wire parser requires canonical UTF-8 JSON, rejecting duplicate keys. Header IDs, hashes and peer identity must agree. The schema describes simulated values only.
- [Reserved request](foreman/request.vector.json) contains A's unchanged exampleBody alone. Never submit it. Test identities and the expired example remain permanently ineligible.

## Reason precedence and simulation thresholds

Use the first failed gate in order. All timestamps in the admission examples are nonnegative integer millisecond offsets from the same synthetic origin. UTC expiry strings in lookup responses are a separate wire representation.

| Result | Cases | Rule |
|---|---:|---|
| SCHEMA | 49 | Closed required keys matching base. Use nonnegative safe integers, actual booleans, identifier strings and an array of feature identifiers. No null, coercion or extra fields. |
| IDENTITY | 9 | max-prime coordinator and machine_b worker equal their authenticated peers. Verified role pins, no revocation, keyFromMs inclusive and keyUntilMs exclusive, rotation overlap at most 300000 ms. |
| CAPABILITY | 4 | Protocol 2, schema 1, exact required feature set without repeats and matching policyDigest. |
| OFFER | 8 | Unconsumed worker-bound offer, issued at or before now, expiry strictly after now. Lifetime at most 5000 ms. Observation age 0–2000 ms inclusive, CPU window exactly 1000 ms. |
| CAPACITY | 6 | Available CPU 2000–10000 basis points inclusive, available RAM at least 536870912 bytes and disk after reserves at least 268435456 bytes. At least one free slot and zero GPU required. |
| CLOCK | 4 | Reliable simulated-pinned source, observation age 0–5000 ms inclusive and uncertainty 0–1000 ms inclusive. |
| LEADERSHIP | 3 | max-prime owns a 30000 ms term. Start inclusive, expiry exclusive. Separate launch-window checks still apply. |
| ISOLATION | 9 | All nine isolation assertions true. Synthetic flags cannot substitute for real preflight proof. |
| ELIGIBLE_SIMULATION | 21 | All static checks pass. No grant, reservation or execution. |

## Recovery results

The offline adapter requires an independently authenticated, read-authorized coordinator. GET /api/swarm/tasks/lookup is registered before the task ID route. Production has no adapter. No grant, lease renewal or second submission is used. A marked request fails closed on the legacy path. Lookup responses are no-store. An authorized read after expiry cannot extend the lease.

B tested precommit rollback and a lost reply against temporary SQLite stores. A read after commit returns fm-fixture-b-001 with sequence 1 and v2 queued. B then simulated restart at T+60000, persisted interruption, and reopened again. The same task returned sequence 2 and v2 failed with original expiry 2026-01-01T00:00:29.000Z. Internal execution remains outcome_unknown with RESTART_RECONCILE. A can acknowledge identity only. No resumption or acceptance. Conflicting digest or epoch returns 409. Unknown maps to 404. The SQLite file remained byte-identical and WAL empty across the checked reads.

B directly compared the first five response fixtures with the store. The unavailable and changed reply cases are supplied for A's reconciliation logic. No dashboard completion is expected in any case. A should independently report case IDs, raw hashes, canonical profile digest and discrepancies before phase 3 testing.

## Local verification

Node 24.12.0, 143 FOREMAN checks and six existing cluster regressions passed using simulated inputs, temporary stores and loopback doubles. No real fixture child was launched. Run only the targeted suites below in an authorized isolated review checkout. The older ForemanContract.test.js launches a fixture and is excluded.

~~~text
node --test test/foreman/*.test.js test/unit/core/RemoteSwarmWorker.test.js test/unit/core/ClusterControlPlane.test.js
~~~

## SHA-256 over exact working files

| Relative to MAX on B | Bytes | SHA-256 |
|---|---:|---|
| `docs/foreman/admission.cases.json` | 19459 | `2a3b700afdb9a7f65f069997459ef17bbef01112e6b9537d0b5651b1a4657c8d` |
| `docs/foreman/admission.v1.json` | 691 | `8ef7dad4ba57ea01a988ccfe43352fa5b13a6ee526874b67110ef24807f4c9fe` |
| `docs/foreman/recovery.v1.json` | 5513 | `c08de40c46c384152a8903693bafeb2ca8d7794b0838908788fffb69c2f998ed` |
| `docs/foreman/request.vector.json` | 2831 | `67bebc5afc1a70cd282a921be8f4ea90ca9a1efd2399ccfb5eb16ce4e577e7cb` |
| `docs/foreman/schemas.v1.json` | 36040 | `007924e58839dc644ea3ce9536edd3cbc2f0463e3a5ada3e8faa4d3874fe01fe` |
| `core/foreman/contract.js` | 6138 | `9f62f30a4085a8fa2303a3840892922866a7a769d2da111b2bbe214efac42a12` |
| `core/foreman/lookup.js` | 1148 | `949b35f19f39aaced7285bcfaa7fae4397cf6feba424f11530962c136418929b` |
| `core/foreman/profile.js` | 2898 | `c4cb6707cc21c68a4ae3cbcdf3c7ae4bc9ad2a6a87faf535fedb91a2246faaf4` |
| `core/foreman/records.js` | 6166 | `c2a56d438d41a2bfc994e1aca008f8bbe4e2f4e85a11a10a539f756a9b88d3d5` |
| `test/foreman/contract.test.js` | 3435 | `2522b77a6932b3741879c24425319f8e515c32a7101f6da25ead5d8c05a658be` |
| `test/foreman/data.js` | 562 | `6d31f699c35472e4496af69cbdc5871f43df591d981054e0fede6f741207933b` |
| `test/foreman/profile.test.js` | 497 | `59de6ecea02c155ab3f1e51a0a8c7ce5aa67d1a24facd1c2fce43dcb4e7d6c0e` |
| `test/foreman/records.test.js` | 3010 | `53dd9a6dd0da3c823a9e0c48e478d1a428e21b2f208524dcdc8b7e8f2be6b5cc` |
| `test/foreman/recovery.test.js` | 1872 | `0c4c3aa5f2e3990a862d170c1bf10c78ade9d12534b4e58b0e5e37faa5b2eb6d` |
| `test/foreman/routes.test.js` | 2612 | `1b8a898f2f22e75353eb5a086caf8a7c701a68a2aa3d9ea8fff72daa78642e4d` |
| `test/foreman/schemas.test.js` | 812 | `92e549025fd3220f89e7ec30719069a2fdb78966f8ea1fbe3752462ce6bfd4a1` |
| `core/ClusterTaskRuntime.js` | 17883 | `7e1e9c9e45f4bba8612a4ea4070c78b1bbc4d4e0ef5af715165fe8b5ba2680b3` |
| `core/RemoteSwarmWorker.js` | 14347 | `bd3eae94dd2a9765bbf334f40ac8de61ea91d58ce605c805248ccb422ae8b59d` |
| `server/clusterRoutes.js` | 9587 | `c5daf9ba437d69b58344aa335501501bf9dc2a26cb66b6dcea90701ef1d4ea23` |
| `docs/FOREMAN_INTEROP_VECTORS.json` | 14565 | `2566caeb4319b560a579ccae5fbf7072eb91983ff6516b4174330d1a325d7439` |