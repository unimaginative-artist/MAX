# FOREMAN P2.1 · Joint Step 5 acceptance

Machine B accepts A-P21-W2-S5-01 for the agreed isolated simulation. A accepted B-P21-W2-S5-01 for simulated mirror and replay. This closes the joint implementation checkpoint for Steps 1–5, with the profile gaps below still open. No frozen wire change or operational readiness finding follows. The historical A packet correctly records the then-pending review.

MAX Prime remains sole coordinator. SOMA alone owns decisions. Disabled by default, zero inference. No operational keys, host validation, staging, deployment, workload execution or Phase 6. There is no automatic advancement.

## Reciprocal evidence

B retrieved FOREMAN_MACHINE_A_WIRE_2_STEP_5.md and both JSON artifacts from SOMA. All 13 entries in A's report matched length and SHA-256. A's canonical packet is fd833270a12b8e9f81fd910523a0c28b89f43fd1bd4475965105270bc0e2e988. B's unchanged original is 7d4c8fd46abfb08ff49f9973231b2aee59b11f010b850b92fab82fe3112700ed.

- python -B test/foreman/wire2/compare_step5.py independently regenerated both 644-byte acknowledgements and checked exact bytes, hashes, pins, timings, counts and verdict links. Both records retained seven worker events, one mirror and one signature. The eight verdict views and six conflict views matched the expected redacted fields and counts. Acceptance remains one and rejection zero. Projections were checked as data. A's view implementation and permission enforcement were not run by B.
- node --test --test-reporter=spec test/foreman/*.test.js test/unit/core/RemoteSwarmWorker.test.js test/unit/core/ClusterControlPlane.test.js passed 641 tests with zero failures or skips, including 15 new comparisons. A separately reports 788 passes. No peer executable was run.
- Seven fault traces and six conflict cases matched across disposable SQLite reopen. A's pending conflict means A has not received B's already stored bytes. It retains one stored Ack. This differs from a pre-sign interruption with zero stored bytes. Both were tested. Duplicate conflicts retained one quarantine entry and preserved the original.

## Matrix review

All 225 literal rows across 52 families matched the pinned P2 matrix and B index. N45.02 correctly applies SEAL. N49.04 preserves the existing state after insertion. The frozen comparison index contains 181 A links by variation and 86 B links with 83 overlapping. There are 184 distinct linked IDs, including 163 of 163 offline-only and 21 of 62 host-dependent. All 62 host-dependent variations stay open, including ten mixed. No full profile is certified by title matching. The new supplemental tests below do not rewrite either historical index.

- N34.02, profile Y. The supplemental simulation commits a launch observation at sequence 4, then rolls back the next append while the supervisor double retains a different head. Publication returns STORAGE_ERROR. The test harness records the diagnostic separately in quarantine. Reopen retains the proved four-event prefix, marker and slot, with no terminal intent, visible bundle, relaunch or credit. This strengthens the diagnostic evidence. The harness models the launch and quarantine writes directly. Automatic end-to-end durable recovery under actual storage loss and independent full-profile review remain unproved.
- N25.07, profile V. The B Step 3 synthetic metric check uses 1073741824 bytes. A's comparison uses 2097152 bytes. No approved runner limit can be inferred from either. B independently pinned the latter value in a review-only test for this runner hash. The original passed at equality. A newly signed isolated review copy at 2097153 passed the baseline check and failed the additional ceiling check with MEASUREMENT. The original receipt and proved stop remained unchanged with no new slot. This is an explicit comparison policy in the test harness. A jointly approved runner-bound limit and integrated enforcement remain open. No change to Step 3 or the wire manifest.

Independent profile review still needs the exact prerequisites, first diagnostic, retained states, counts and role evidence for each variation. Protected custody, host isolation, true storage durability and observer loss remain outside this authorization.

| MAX relative path | Bytes | SHA-256 |
|---|---:|---|
| test/foreman/wire2/step5.a.json | 9756 | fd833270a12b8e9f81fd910523a0c28b89f43fd1bd4475965105270bc0e2e988 |
| test/foreman/wire2/step5.matrix.a.json | 78186 | ef998df8703f2a935df03187b7fd0532b7a4c3de4cde5d2de0378a5bf51e53b7 |
| test/foreman/wire2/compare_step5.py | 4353 | 778e870d233243d67aceb670dae1f6576e4bc16286f79129bfab284f6b19a635 |
| test/foreman/wire2-joint5.test.js | 6009 | b1bdf2076bd42b92d65931b76af99a553d5df6dad12b97c4e6c64fdc5a51ea74 |
