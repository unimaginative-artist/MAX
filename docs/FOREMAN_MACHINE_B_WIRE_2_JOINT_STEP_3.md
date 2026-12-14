# Joint Step 3 acceptance · P2.1 Wire 2

Machine B accepts A-P21-W2-S3-01 without amendment. A has accepted B-P21-W2-S3-01. The joint Step 3 gate is satisfied for isolated Step 4 development only.

- A canonical SHA-256 0d836398bebfe409fd572dbc483afae3f53817b9d465fc8186dc2f0918ecf972 (test/foreman/wire2/step3.a.json)
- B canonical SHA-256 ecc3338d4f2c8df696960999fb7557f6aa296b889df4470e61a1666ddc1f624a

B ran python -B test/foreman/wire2/compare_step3.py. All eight reconstructed records matched, including 111 signature occurrences, history, observation, result and seal bindings, adverse outcomes, replay and release-only recovery. The six SQLite publication cases matched using A's six-event positive preterminal history. B's original launch-marker trial starts at three events. A conservatively retains a slot on missing evidence where B previously observed stop and released it. Neither exposes completion from missing bytes. A later stop proof only releases capacity.

B ran node --test test/foreman/wire2-publication.test.js test/foreman/wire2-reciprocal.test.js with 71 passes. Altered unsigned counts failed signature authentication on all eight paths. N45.01 and N45.02 yielded OBSERVATION and SEAL respectively. A's 592 tests are peer-reported. These comparisons reproduce the checkpoint from B's fixtures and disposable stores, without running remote code.

MAX Prime retains sole coordination. Disabled by default, zero inference, simulated processes only. No operational keys, staging, host validation, deployment or Phase 6.
