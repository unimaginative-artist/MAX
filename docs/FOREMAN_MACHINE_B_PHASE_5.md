# FOREMAN v0.2 Machine B Phase 5 offline checkpoint

Machine B accepts A's synthetic comparison results. Joint Phase 5 sign-off is pending. MAX Prime alone coordinates. SOMA owns decisions. B verifies and mirrors them. Marionette remains independent. No operational authorization, live wiring, real grant, inference, deployment or Phase 6.

[Worker packet](FOREMAN_MACHINE_B_PHASE_5.json) canonical SHA-256 `684377743d8e59b3f7029899f3f274e31dc9f181fb19267f007dd3e90b05ec27`. A's [comparison packet](../test/foreman/machine-a-phase5.json) matched canonical SHA-256 `2a0dd1e90722af410e577c8434414ac2977f0de66e5bd7b55ab48b9e9a794764`. B reviewed A's joint Phase 4 acceptance and Phase 5 handoff. See the [original receipt](FOREMAN_MACHINE_B_PHASE_4.receipt.json) and [simulation boundary](FOREMAN_MACHINE_B_PHASE_4.md).

## Results

| Independent disposable SQLite case | Pending count | After decision | After restart and replay | Decisions stored | Worker events |
|---|---|---|---|---|---|
| Original, accepted | 0 | 1 | 1 | 1 | 3 |
| Fabricated providerCalls = 1, rejected | 0 | 0 | 0 | 1 | 3 |

Both observations share a reserved task ID. Keep them in separate stores. The negative changes one synthetic counter and rebuilds resultHash and the six-field Phase 4 HMAC. No provider was called. Node and Python separately verified the Ed25519 signatures using the frozen SOMA test pin, FOREMAN-decision-v1 followed by LF and canonical {decision,keyId}. Both matched bare decision, envelope, receipt, evidence and ordered event digests. Decision time T+2000 ms, terminal sequence 3, verifier identity, epoch, intent and task matched. Python cross-checked packet values. Node performed the database and loopback tests.

The offline adapter stages the complete reviewed worker history before any decision. It reopens the same database after closing each connection. It checks the pinned source and grant, receipt, event order and signature on recovery. A single stored decision changes the read projection without appending another worker event. The three source events retain their original timestamps and hash `2804b1755c89dd0771db6766ed824200d4010c770658b8c74acfdaf5c409b911`. Only A assigns mission sequence. A failed decision write leaves pending evidence with zero completions.

## Reproduction and failure matrix

Run `node --test --test-reporter=spec test/foreman/*.test.js test/unit/core/RemoteSwarmWorker.test.js test/unit/core/ClusterControlPlane.test.js` in MAX. 309 passed, 0 failed, skipped or cancelled, including 39 new checks. [Tests](../test/foreman/phase5.test.js) regenerate the packet against disposable databases. No peer code was executed from the packet. Git whitespace check passed for the edited route with a line-ending warning.

| Condition | Verified behavior |
|---|---|
| Disconnect before decision | Durable worker completed, delivery unconfirmed, acceptance pending, zero completions |
| Lost response or repeated observation | Reopen original, suppress repeat, preserve three events and one decision |
| Missing, duplicate, reordered or modified events | Refuse incomplete batch, recover from complete pinned history |
| Corrupted persisted position, binding, signature, receipt or history | Withhold status and completion on reopen |
| Conflicting authenticated synthetic receipt | Preserve original, quarantine and refuse reads or replay |
| Altered decision, mismatched receipt or stale epoch | Reject before recording a decision |
| SQLite abort during history or decision update | Roll back partial batch or retain pending history respectively |
| Missing adapter, wrong peer, task, query, grant header or epoch | Withhold protected detail, no fallback to legacy task |

## Recovery and visibility

Only in the injected worker review adapter, use the previously agreed GET /api/swarm/tasks/lookup binding and then GET /api/swarm/tasks/:id with the same independently authenticated read permission and five binding headers. No query or execution grant. Both responses use no-store. Only the coordinator detail includes the synthetic receipt and ordered events. Show only projection fields in diagnostics. Keep raw evidence, credentials, headers, task content and paths out of dashboards. No controls are enabled.

On restart, preserve the original database and replay the checks before displaying a count. If history is missing or reordered, poll the original worker for the full matching history. Withhold acceptance if integrity, identity or authority cannot be established. Preserve conflicts for review. For an interrupted execution keep the attempt fenced and require proof of descendant termination. Never resubmit, renew, change worker, restart unrelated services or infer completion from worker status.

## Outstanding readiness gaps

- Phase 5 joint comparison and exchange of versioned operational builds, trust and recovery procedures remain open. File hashes below identify this offline review only.
- Historical snapshots showed stale leadership, unconfirmed feature negotiation, missing resource offers and both cloud flags enabled. No live refresh was attempted. Fresh peer identity, encrypted transport, separate operational keys, revocation, rotation, leadership continuity, clock uncertainty, policy and hardware capacity need verification.
- Test pins and a public synthetic MAC establish offline reproducibility only. Production history authentication, live delivery, durable cross-host reconciliation and dashboard integration remain unverified. The signed receipt binds terminal sequence. The independent checkpoint pins the whole event list.
- SQLite reopen and transaction abort tests cover a complete synthetic batch. They do not establish recovery from power loss, mid-process interruption or partial real writes. Read-only isolation, credential removal, network denial, zero-inference enforcement, metering, descendant shutdown and host resource limits still require separately authorized validation.
- Concurrent remote document reads initially collided on a timestamp-derived temporary script name. Sequential retrieval succeeded and both packet hashes matched. Until A reviews temporary file uniqueness, serialize shared inspection reads.

Phase 6 remains prohibited even after joint review. No pilot is requested.

| File | Raw SHA-256 |
|---|---|
| docs/FOREMAN_MACHINE_B_PHASE_5.json | d481cd8019cca7b508d90693531676257792b0160bf5b929cebd077bc85eadea |
| test/foreman/machine-a-phase5.json | 4ec9c582c69e057cdc7a9e90a2617caa15f6205ea4109cf5fce8cfdbe0009cd8 |
| core/foreman/reconciliation.js | c827c53cbdb59ac7c9478890bb1d7d70da779d2f71694cc29ba2bda41fa656de |
| server/clusterRoutes.js | cf952a5f1b30c4ac5e221f46673ebec4661d9f3250990af98652f2cc004fc6f5 |
| test/foreman/phase5-data.js | c8e1abfc5e0de0fa05e9dd20bcc9fb2b0f96f7433b4b7fbf87a8cdfcf2a97ba9 |
| test/foreman/phase5.test.js | 08eb90ad44163758855bd9a64e660f889d3de408754dbda75b4739d00a38b769 |