# FOREMAN v0.2 | Joint readiness assessment proposed by Machine B

**NO-GO · Review only · Phase 6 prohibited.** Phases 1–5 have joint offline acceptance. No operational build or live readiness evidence has been accepted. This assessment and the [proposed pilot procedure](FOREMAN_MACHINE_B_PHASE_6_PROCEDURE.md) authorize no changes, staging, probes, signing or execution. MAX Prime on A remains sole remote coordinator, even during a partition.

## Evidence reviewed

Machine A's SOMA report `FOREMAN_MACHINE_A_JOINT_PHASE_5.md` confirms joint acceptance. B independently recomputed all six listed bindings and the six working-file hashes in [B's report](FOREMAN_MACHINE_B_PHASE_5.md). [B's checkpoint](FOREMAN_MACHINE_B_PHASE_5.json) canonical SHA-256 is `684377743d8e59b3f7029899f3f274e31dc9f181fb19267f007dd3e90b05ec27`. A reported 368 passing tests and B previously reported 309. These are historical, separate suites. Each isolated store retained one authenticated decision across replay. The accepted case counted once and the rejected case counted zero. A's task acknowledgement and B's pending decision delivery describe separate events.

The [historical observations](FOREMAN_MACHINE_B_READINESS.json) recorded expired leadership, unconfirmed features, no fresh capacity offer and both cloud flags enabled. Preserve those observations unchanged. Offline consensus resolves the design question only. Current host state is unknown. The [simulation profile](foreman/admission.v1.json), reserved identifiers, synthetic clock, fixture witness, public test keys, pinned three-event history and comparison signatures are ineligible for operational use. The existing verifier and worker mirror deliberately pin synthetic inputs. Enabling a flag cannot create a live path.

## Joint evidence required before proposing release

Every row remains open. A and B should each record the owner, exact build and configuration digest, observation time, evidence reference, result, reviewer and expiry for their portion. Store no secrets in the exchange. Missing or stale evidence blocks admission. Recheck volatile conditions at issuance and launch even after review.

| Gate | Responsible parties | Evidence required to close |
|---|---|---|
| Staged versions and rollback | A MAX Prime and SOMA, B MAX | Exact identifiers and hashes for both builds, runner, verifier, manifests, policy and dependencies. Compare to reviewed changes. Document staging permissions, disabled defaults, scoped rollback and operator contacts. |
| Trust | A and B | Independently authenticated encrypted peers with role pins, separate operational authority, receipt and decision keys, approved custody, overlap, rotation and revocation tests. Reject test identities, expired credentials and role substitution. No reliance on headers or IP alone. |
| Authority and capacity | A owns the term, B measures local headroom | Exclusive leadership, bounded clock uncertainty, real time source, fresh registered and live capabilities, approved resource reserves, unconsumed worker offer and atomic last-slot tests. Confirm the [timing rules](FOREMAN_IMPLEMENTATION_PLAN.md) under measured latency. |
| Dedicated runner | B demonstrates, A verifies | Reviewed fixed executable and argv, isolated read-only tree, external state, empty inherited credentials and Node settings, denied network and model tools, no notifications, trusted provider counters, process-tree control, limits and proved descendant exit. Require evidence independent of the child. |
| Evidence and decisions | B produces, A independently validates | Production-capable verifier for fresh identities, actual environment and output. Bind full ordered history to the original signed evidence. Agree on the encoding and negative tests before implementation. The v2 receipt covers the terminal sequence only. |
| Durability and recovery | B worker, A coordinator and SOMA | Separately authorized staging evidence for dropped acknowledgements, disconnection, partial writes, interruption, power loss, replay, conflict quarantine, fencing and recovery across hosts. Show one immutable decision, no duplicate count and no resubmission. |
| Operator view | A Command Bridge, B redacted status | Demonstrate authenticated read-only status with separate delivery, execution and acceptance, stale state, reason and next action. Confirm no controls, private evidence, credentials or sensitive paths. Marionette remains independent. |
| Authority to proceed | Both owners review, Barry authorizes | Resolve all discrepancies, agree on the exact staged pair and evidence limits, then obtain explicit one-attempt Phase 6 authorization and applicable staging permissions. Approval of this proposal cannot release any gate. |

**Proposed event binding for review.** B would persist the contiguous source events with identities, epoch, sequence, state and UTC times. Bind a canonical ordered history digest inside authenticated evidence before result hashing. Exclude the receipt reference itself from the hashed history to avoid a circular dependency. Link the immutable receipt externally after sealing. A would recompute the digest and reject gaps, reordering or substitutions before assigning mission sequence. This requires a jointly versioned schema and verifier change. Preserve the six v2 MAC fields and reject downgrade. No change is implemented here.

## General runner collision

A reproduced same-millisecond filename reuse with inert doubles. B's [inspection helper](../tools/SandboxTool.js) dispatches generated read code, and B's [general runner](../tools/CodeRunnerTool.js) also uses shared timestamp names. This fits the earlier incident. The precise server-side invocation was not traced. The comparisons above found no checkpoint discrepancy.

For document exchange use sequential authenticated raw file reads with independently supplied hashes. A identified GET /api/files/raw as a direct byte reader. Avoid scripted inspection for concurrent evidence collection. Never use the general runner for FOREMAN. If any part of pilot evidence collection depends on it, block that path until it is replaced or separately repaired and verified.

**Separate repair proposal for both owners.** Allocate a private directory per invocation with fs.mkdtemp under a trusted root. Create source exclusively and use stable source and output names within the directory. In finally, clean only owned paths after confirmed process exit. Preserve the primary error, report cleanup errors and retain uncertain cases for review. Use inert doubles for same-tick concurrency, C clock rollover, compile failure, launch error, timeout and cleanup failure. Require distinct paths, intact markers, no cross-deletion and no unexplained leftovers. No repair was applied.

## Review requested from A

Confirm or amend the evidence owners, production history binding, independent witness and time bounds, recovery procedure and isolation of the general runner. Identify missing implementation work and host validations separately. Exchange the negative-case matrix and versioned evidence before considering a pilot request. No operational activity follows from this review.