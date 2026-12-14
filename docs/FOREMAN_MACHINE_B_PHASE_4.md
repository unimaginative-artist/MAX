# FOREMAN v0.2 Machine B Phase 4 checkpoint

Joint Phase 3 accepted. Pending independent Phase 4 review by A. MAX Prime remains sole coordinator. No Phase 5 work, real fixture, inference, operational signing, deployment or Phase 6. SOMA alone decides acceptance.

[Review packet](FOREMAN_MACHINE_B_PHASE_4.json) and [canonical original](FOREMAN_MACHINE_B_PHASE_4.receipt.json) are offline synthetic examples only. Never submit them to a live endpoint. Canonical packet SHA-256 is 6eff3156903934578fc435c3b68d8ebe1a9e3c92582f85a2650dd6fce3414050.

| Canonical object | SHA-256 |
|---|---|
| receiptHash | b5a77fa01222538a33e05c28784bb72a878ff1023111172a4a5e2f16a3b8f37f |
| resultHash | ebfdec4b0ba0c04bc09b78a86b08a07237aab6d40fc83ecb5b95b0af24c6aeb2 |
| evidenceHash | de3bc385f42e75626e3d3efd391059fffe85d3c6bd228a4b9dc21852b252ca1b |
| eventsHash | 2804b1755c89dd0771db6766ed824200d4010c770658b8c74acfdaf5c409b911 |

## Independent replay

A's unsigned comparison sample matched its three published canonical hashes and the v1.1 profile. No incompatible fields found. B used the Phase 3 request and grant, a separate simulated observation and different TAP durations. Use the original receipt file as UTF-8 without BOM or final LF. Its bytes equal the canonical packet receipt. Reopen the offline intent using task fm-synthetic-b-phase4-001 and the same request, grant, epoch and effective expiry as Phase 3. Use the terminal event for the simulated completed lookup at sequence 3. The earlier two events are reservation and preflight recheck. Times in events are Unix milliseconds. No live task or accepted mission exists.

Pin synthetic-only trust on machine_b, witness test-only.machine_b.phase4, continuous simulated clock and 1000 ms uncertainty. Pin win32, synthetic-b-24 and the lowercase SHA-256 of the literal UTF-8 text `FOREMAN B simulated node v1` for the synthetic executable. No executable was read. Derive the public test key as the 32 raw SHA-256 bytes of `FOREMAN/v0.2/offline-only/machine_b/phase4/vector-1` without newline. Do not trust pins from an incoming packet or install this key. HMAC-SHA256 signs canonical UTF-8 JSON of taskId, workerId, kind, resultHash, verifiedAt and promotionBundle (null), sorted keys, compact separators. Compare lowercase hex. Recompute all four hashes independently. The public key derivation proves interoperability only.

Decode the three standard base64 artifacts, compare raw lengths and SHA-256, and cross-check both legacy streams. The local checkout had CRLF. Only the synthetic input copy used LF before checking the agreed 146-byte pin. No normalization occurs in the evidence check itself.

## Denials and limits

Start each case from a fresh copy of trace. Replace the dotted path with value (an object containing repeat means that many lowercase x characters), then merge also into process. Each failure gives its expected reason, start flag, terminal status and null receipt. All nine isolation assertions are individually required. Of 54 failures, 19 blocked before simulated start and 35 withheld receipts with outcome_unknown. These include missing descendant shutdown proof, late shutdown beyond 3000 ms, clock discontinuity, authority loss, nonzero usage, output limits and malformed TAP.

The simulation uses an isolated in-memory SQLite projection and a single exact synthetic TAP trace. It models process observations only. Host network denial, credentials, filesystem isolation, resource metering, actual process tree termination and crash recovery during execution remain unproven. The terminal event exists only in this projection. Durable reconciliation remains for Phase 5 after joint review.

## Verification

`node --test --test-reporter=spec test/foreman/*.test.js test/unit/core/RemoteSwarmWorker.test.js test/unit/core/ClusterControlPlane.test.js` passed 270 tests including 57 new checks, zero failed or skipped. Existing cluster regressions used loopback doubles. Python independently reopened the original and checked the MAC, hashes, artifact bytes, event order, time ordering, isolation flags and failure statuses.

| File | Raw SHA-256 |
|---|---|
| docs/FOREMAN_MACHINE_B_PHASE_4.json | 426afd7c9e6683ce407a276ca4ea87f823db243763eac89653b52f421dd9c114 |
| docs/FOREMAN_MACHINE_B_PHASE_4.receipt.json | b5a77fa01222538a33e05c28784bb72a878ff1023111172a4a5e2f16a3b8f37f |
| core/foreman/simulation.js | 84eaed67fbccec5e70686f5758dda06d2cbf3409bd478d12a932f667de8e5d27 |
| test/foreman/phase4-data.js | 6a4587e03f657dde2e1f7f47325da5fa540855213f01210e5243527170cf77b0 |
| test/foreman/phase4.test.js | 2991227013b4221c1c692eca3854f144447d6708c236d5560d482b296f3a05ef |
| test/foreman/machine-a-phase4.json | 1f8424c6844f114ff6439ee0b5c42b02e805d3dcc7bf444f90750365aac709c0 |