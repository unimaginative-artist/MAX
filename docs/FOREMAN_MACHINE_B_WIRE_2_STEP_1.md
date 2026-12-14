# FOREMAN P2.1 · Machine B Step 1 comparison checkpoint

**B local build B-P21-W2-S1-01 · Pending joint comparison.** Step 2 has not started. MAX Prime alone coordinates, SOMA decides, and B journals and mirrors. No runtime wiring, operational keys, host validation, inference, deployment or Phase 6. These public test records must never be submitted. The [frozen baseline](FOREMAN_MACHINE_B_WIRE_2_IMPLEMENTATION_SEQUENCE.md) matched all five hashes and the plan hash. The [amendment](FOREMAN_MACHINE_B_PHASE_6_P2_AMENDMENT_1.md) governs.

## Files for A

Compare raw bytes in MAX/docs/foreman/wire2-step1. These are canonical UTF-8 JSON with no BOM or trailing newline. Each file is an offline comparison container. Never submit a container to a wire endpoint.

| Artifact | SHA-256 |
|---|---|
| [checkpoint.json](foreman/wire2-step1/checkpoint.json) | 075c58f0f0f31339d7f0d133f78788030190c6cdf2a5cfae29119691285af850 |
| [manifest.json](foreman/wire2-step1/manifest.json) | a65a5d01bbe81b1ac23037b7020d63b5e4c7ee408bc8693aaef47c72fcda50f2 |
| [examples.json](foreman/wire2-step1/examples.json) | 1546c8b74f2e727603a530b583e89d0529b940100fae4f96912deb4d7cada99d |
| [malformed.json](foreman/wire2-step1/malformed.json) | 9bab90725971bf69cedff9fd87ccbe8d291b1cc7042ee27a20109cb0a7fab18f |

**Proposed byte convention for A to reproduce or compare.** The single manifest contains schema, domains, digestDomains and limits. Recompute H of exactly that object. Its digest is the candidate embedded in the synthetic requests and grants solely for comparison. The actual extensionHash is null in checkpoint.json and remains unpinned until independent agreement. Any different canonical manifest requires reconciliation before advancement.

Use Draft 7 schema.definitions selected by expected type, never an untyped root match. There are 68 named definitions including typed envelopes and helper shapes. Inspect constants against the frozen fixture. Enforce canonical bytes, field closure, byte ceilings and contextual checks separately. Structural success alone gives no trust or authority. SuccessSeal and FailureSeal distinguish the two domain purposes. SuccessWitness narrows Witness for Detail. The B claim continuity preimage uses the amended four fields. No registry files or wire 1 bytes were changed.

## Independent comparison requested

1. Reproduce schema and limits bytes, compare the 15 signature labels and three digest labels. Check nested limits and stripped resultCore. Report any divergent byte convention before pinning.
2. Compare the five records positive, denial, prefix, crashAfterFlush and lostAck plus the separate pre-allocation refusal. The records are deterministic wire examples. Crash, persistence, replay and counter results are expected observations, not implementation of the later journal steps. The prefix models loss of the launcher with clocks and protected journal still available. The seal sample is taken before failure signing.
3. Recompute test-only Ed25519 public pins from the public 32-byte seed SHA-256 of UTF-8 keyLabel concatenated with exact keyId. The receipt MAC test key is raw SHA-256 of UTF-8 keyLabel concatenated with receipt. The exact keyLabel is FOREMAN/P2.1/step1/offline-only/ including the final slash. Never trust these keys operationally. Recompute both signed and digest domains with one LF, all artifact bytes, hashes and six-field MACs. Input is an LF copy checked against the agreed 146-byte digest. The fixture was never run.
4. Decode each malformed inputBase64 exactly and reject it under its named type. The 35 expected codes are codec-level diagnostics. Runtime first-reason precedence remains separately governed by the matrix. Compare framing limits independently. Preserve original IDs.
5. Return A's build identifier, matching or differing hashes, checks and unresolved gaps. Only joint agreement releases Step 2 under the existing authorization.

## Local verification and limitation

Node 24.12.0 and Ajv 6.14.0 passed 365 targeted checks, 56 new and 309 prior, zero failed or skipped. Existing regressions use loopback doubles and disposable stores. Python 3.13.14 independently reopened the bytes, verified 79 Ed25519 envelopes across all 15 domains and cross-checked the five digest chains with cryptography. Python did not independently validate Draft 7. The complete 225-case matrix remains open.

- Node command — `node --test --test-reporter=spec test/foreman/*.test.js test/unit/core/RemoteSwarmWorker.test.js test/unit/core/ClusterControlPlane.test.js`
- Python command — `python test/foreman/wire2/verify.py`
- N04.01–06 and N50.01–05 have framing-level checks only. N50.05 rejects compression before decompression. No host or process fault was injected.
- **N50.01 requires joint interpretation.** The fixed GrantEnvelope reaches 2725 canonical bytes with 128-character variable IDs, the longest safe epoch, fixed identities, timestamps, digests and Ed25519 signature width. A valid 6145-byte GrantEnvelope cannot be constructed under these constraints. B checked 6144 → 8192 and 6145 → 8194 with raw framing buffers, rejected the latter before submission and separately checked the schema-shaped maximum. Recommend retaining the ID as a raw framing boundary with the valid-shape upper bound recorded separately. No schema relaxation or matrix change has been made.
- The positive example uses maximum variable ID widths, eight measurements and a 276-byte TAP stream. Escaped, ceiling-size streams are a separate framing example only. Placeholder measurement and build values are synthetic. No actual readiness is implied.

## Source identity

| Relative to MAX | Raw SHA-256 |
|---|---|
| test/foreman/wire2/codec.js | b12567b087fba70ebb523e18254aaa53307dfd757b1aade90f59407591978f2d |
| test/foreman/wire2/controls.js | 01836dea97052b44e7095091fdf24a3efaf4d7d351583f4458bf8c8c6bb1f3bc |
| test/foreman/wire2/examples.js | a64aff909c73107d8f10b84cacfceb93cde242bb63e17352d6836fa56212b005 |
| test/foreman/wire2/packet.js | fa2fcfefec95bf4fe260fd5ebd46efdc056383f5882ac55a11b11d22b3aa8013 |
| test/foreman/wire2/schema.js | e8d4b0fbc2ae01bdf629b2790b34fa300b0db11febea2dd953c5e8332a41211b |
| test/foreman/wire2/verify.py | db06fdf6f7e5ff8ae5bf73c4f1aabc572f1eb3301382ee2bfd6c966623c20ff8 |
| test/foreman/wire2.test.js | d0a05ed5fff15cd04a1d886fc576e0601f79339176569a44895f876c164fd8f9 |
