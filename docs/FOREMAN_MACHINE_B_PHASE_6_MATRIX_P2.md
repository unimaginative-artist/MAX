# FOREMAN proposal 2 · Negative-case matrix

**NO-GO · Review only · Phase 6 prohibited.** The 52 parent cases below have 225 individually identified variations. These are expected outcomes, not test results. [Operating rules](FOREMAN_MACHINE_B_PHASE_6_SPEC_P2.md) and [field registry](FOREMAN_MACHINE_B_PHASE_6_REGISTRY_P2.md) apply. Original [N01–N44](FOREMAN_MACHINE_B_PHASE_6_NEGATIVE_MATRIX.md) retain their intent. N45–N52 adopt A's numbering.

P = Prime, B = worker and independent supervisor, S = SOMA, V = Command Bridge. First named party owns the case. S reviews B-owned cases and B reviews A-owned cases. A separate independent reviewer from that party must have no implementation role in the item reviewed. D means deterministic paper vector, J disposable journal or transport double, H host validation under separate authority. Combined layers require both. Each future fault injection needs its own approved disposable scope. Never run these against the pilot.

## How to read each row

The last column selects the entire profile below, including precondition, injection point, clock source, disposition, redacted visibility, slot and durable counts. Start each variant in a fresh isolated store with the positive example's valid prerequisites up to the stated boundary. Apply only the named variation. For verification negatives, mutate a review copy, never the retained original. Hold unrelated checks valid where possible. A first code is a diagnostic, distinct from signed event reasons. Use the earliest failed lifecycle gate. For coincident failures within a gate use this precedence in descending priority: transport permission, framing and size, canonical shape, role and trust, approval and binding, term and clock, reserve and offer, capacity and isolation, journal continuity, history and disposition, witness observation, result and MAC, semantics, commit proof, mirror and visibility. Stop immediately on unsafe conditions. Preserve all observed causes separately. A more severe uncertainty can override the final disposition without erasing the first diagnostic.

Counts are retained one-use send privileges consumed / launch markers / committed verdict rows / mirrors / exact durable signed acknowledgement objects. Each digit is 0 or 1. A consumed privilege proves neither a network send nor a launch. An uncertain send is modeled with no proved B row. Never infer absence from a lookup miss. No row permits a second submission or creation. The visible number is the accepted count. Unauthorized views receive no data. A clock named below is the last trusted source before the variation. For D use its synthetic equivalent. If a clock is lost, retain the prefix with no fabricated time.

| Profile | Valid prefix and injection point | Clock authority | Terminal or retained state, visibility | Slot | Counts |
|---|---|---|---|---|---|
| I | Before Prime consumption | Prime control plane | Blocked, 0 | none | 00000 |
| U | Prime consumed, before send | Prime journal | Spent, 0 | none | 10000 |
| M | Submission ambiguous, read or recovery | Prime journal | Unresolved, 0 | B unknown, never assume free | 10000 |
| B | At B before durable claim | B admission journal | Refusal or rollback, 0 | no new slot | 10000 |
| L | Matching reservation before marker | B admission journal | Original reserved, 0 | held once | 10000 |
| F | Claim followed by conflict or lost authority | last B journal point | Fenced, 0 | held pending proof | 10000 |
| D | Reserved, preflight with proved marker absence | B launch journal | Denied, 0 | released | 10000 |
| X | Marker possible or committed, no reliable launch observation | last B launch journal point | Unresolved prefix, 0 | held | 11000 |
| Y | Launched, continuity or termination uncertain | last B supervisor point | Interrupted or unresolved, 0 | held | 11000 |
| K | Launched, cancellation with proved stop | B supervisor | Cancelled, 0 | released | 11000 |
| Z | Launched, confirmed stop with violated timing | B supervisor | Failed or fenced at cutoff, 0 | released after proof | 11000 |
| O | Confirmed stop before proven atomic visibility | B publication journal | Prefix or inconsistent bundle quarantined, 0 | released after proof | 11000 |
| W | B published, prior to A verification | B publication journal | Completed pending review, 0 | released | 11000 |
| V | A reviewing submitted copy before verdict | A verifier plus original B journal | Review blocked, 0 | original stop proved separately, no new slot | 11000 |
| S | Signing intent, no proved commit | A signing journal | Pending, 0 | released | 11000 |
| C | Verdict row durable, durability proof invalid or missing | A protected journal | Quarantined, 0 | released | 11100 |
| Q | Proved acceptance, incompatible delivery before mirror | A persistence service | Conflict, original count 1 | released | 11100 |
| P | Accepted mirror persisted, no recoverable valid acknowledgement | B mirror journal | Acknowledgement pending, 1 | released | 11110 |
| A | Proved acceptance, valid delivery or reload through durable acknowledgement | A persistence and B mirror journals | Original acceptance visible once, 1 | released | 11111 |
| R | Proved rejection, duplicate or reload after acknowledgement | A persistence and B mirror journals | Rejected, 0 | released | 11111 |

For N15.01 the losing identity consumes no slot and the winning owner retains one. For N40.02 the foreign acknowledgement is never imported. N47 assumes a marker exists in the independent fault oracle but B cannot infer its presence or absence. N42 must label missing telemetry unknown and stale telemetry stale, never infer freshness from a stored count. N52.02 uses a marker-only prefix with a separate interruption reason. Zero new completions applies to all variations including recovery of an existing count.

## Variations

| ID | Owner / layer | Variation at profile boundary | Expected first diagnostic | Profile |
|---|---|---|---|---|
| N01.01 | P / D | absent approval | AUTHORIZATION | I |
| N01.02 | P / D | expired approval | AUTHORIZATION | I |
| N01.03 | P / D | pair changed | AUTHORIZATION | I |
| N01.04 | P / D | scope changed | AUTHORIZATION | I |
| N01.05 | P / D | already spent | AUTHORIZATION | I |
| N02.01 | P+B / D | wire 1 | NEGOTIATION | I |
| N02.02 | P+B / D | missing historyV1 | NEGOTIATION | I |
| N02.03 | P+B / D | unknown extension | NEGOTIATION | I |
| N02.04 | P+B / D | stale registration | NEGOTIATION | I |
| N02.05 | P+B / D | verify missing from live intersection | NEGOTIATION | I |
| N03.01 | B / D | changed manifest | BINDING | B |
| N03.02 | B / D | term | BINDING | B |
| N03.03 | B / D | offer | BINDING | B |
| N03.04 | B / D | policy | BINDING | B |
| N03.05 | B / D | bound feature order | BINDING | B |
| N03.06 | B / D | goal | BINDING | B |
| N03.07 | B / D | request hash | BINDING | B |
| N04.01 | B+S / D | duplicate JSON key | ENCODING | B |
| N04.02 | B+S / D | unknown field | ENCODING | B |
| N04.03 | B+S / D | unsafe integer | ENCODING | B |
| N04.04 | B+S / D | noncanonical envelope | ENCODING | B |
| N04.05 | B+S / D | bad UTF-8 | ENCODING | B |
| N04.06 | B+S / D | oversize authority header | ENCODING | B |
| N05.01 | P+B / H | wrong peer | PEER | I |
| N05.02 | P+B / H | header-only identity | PEER | I |
| N05.03 | P+B / H | plaintext | PEER | I |
| N05.04 | P+B / H | unavailable independent authentication | PEER | I |
| N05.05 | P+B / H | bad root | PEER | I |
| N06.01 | B+S / D | test pin | TRUST | V |
| N06.02 | B+S / D | revoked signer | TRUST | V |
| N06.03 | B+S / D | wrong role | TRUST | V |
| N06.04 | B+S / D | expired at signing | TRUST | V |
| N06.05 | B+S / D | unknown historical status of journal | TRUST | V |
| N06.06 | B+S / D | unknown offer key status | TRUST | V |
| N06.07 | B+S / D | unknown witness key status | TRUST | V |
| N07.01 | P+B / H | excessive overlap | TRUST | I |
| N07.02 | P+B / H | missing revocation history | TRUST | I |
| N07.03 | P+B / H | retired key used for signing | TRUST | I |
| N08.01 | P+B / D | grant beyond term | TERM | I |
| N08.02 | P+B / D | stale epoch | TERM | I |
| N08.03 | P+B / D | longer replacement lease | TERM | I |
| N08.04 | P+B / D | continuity gap | TERM | I |
| N08.05 | P+B / D | renewal | TERM | I |
| N09.01 | P+B / D | pairwise uncertainty 1001 | CLOCK | I |
| N09.02 | P+B / D | unknown drift | CLOCK | I |
| N09.03 | P+B / D | sample age 5001 | CLOCK | I |
| N09.04 | P+B / D | discontinuity | CLOCK | I |
| N10.01 | P+B / D | remaining equals 18000+R | WINDOW | I |
| N10.02 | P+B / D | remaining equals 17999+R | WINDOW | I |
| N11.01 | P+B / D | missing R | RESERVE | I |
| N11.02 | P+B / D | zero R | RESERVE | I |
| N11.03 | P+B / D | stale R | RESERVE | I |
| N11.04 | P+B / D | guessed R | RESERVE | I |
| N11.05 | P+B / D | T+11000 with C=T+29000 | WINDOW | I |
| N12.01 | P+B / H | flush omitted | RESERVE | I |
| N12.02 | P+B / H | transfer omitted | RESERVE | I |
| N12.03 | P+B / H | verification omitted | RESERVE | I |
| N12.04 | P+B / H | proof persistence omitted | RESERVE | I |
| N12.05 | P+B / H | incomplete trials | RESERVE | I |
| N12.06 | P+B / H | load changed | RESERVE | I |
| N13.01 | B / D | offer age 5000 | OFFER | B |
| N13.02 | B / D | observation age 2001 | OFFER | B |
| N13.03 | B / D | replacement offer | OFFER | B |
| N13.04 | B / D | timestamp refresh only | OFFER | B |
| N14.01 | B / H | eligible CPU 1999 | CAPACITY | B |
| N14.02 | B / H | RAM 536870911 | CAPACITY | B |
| N14.03 | B / H | disk 268435455 | CAPACITY | B |
| N14.04 | B / H | no reserve definition | CAPACITY | B |
| N14.05 | B / H | GPU required | CAPACITY | B |
| N15.01 | B / J | rival claim after last slot taken | CAPACITY | B |
| N15.02 | B / J | own reservation rechecked once | OWNED | L |
| N16.01 | P / J | crash after spending before send | SEND_UNKNOWN | U |
| N16.02 | P / J | uncertain submission | SEND_UNKNOWN | M |
| N17.01 | P / H | client retry | RETRY_ENABLED | I |
| N17.02 | P / H | proxy retry | RETRY_ENABLED | I |
| N17.03 | P / H | hidden intermediary replay | RETRY_ENABLED | I |
| N18.01 | B / J | exact duplicate returns original | DUPLICATE | L |
| N18.02 | B / J | different binding with same key | CONFLICT | F |
| N19.01 | B / J | interrupted reservation before commit | ROLLBACK | B |
| N19.02 | B / J | lost first acknowledgement | LOOKUP_ONLY | L |
| N20.01 | B / J | crash after marker before observation | LAUNCH_UNKNOWN | X |
| N21.01 | B / H | partition | AUTHORITY_LOST | Y |
| N21.02 | B / H | supersession | AUTHORITY_LOST | Y |
| N21.03 | B / H | supervisor interruption | WITNESS_LOST | Y |
| N21.04 | B / H | power loss | RESTART_UNKNOWN | Y |
| N21.05 | B / H | confirmed cancellation with stop | CANCELLED | K |
| N22.01 | B / H | wrong input | SCOPE | D |
| N22.02 | B / H | CRLF | SCOPE | D |
| N22.03 | B / H | extra file | SCOPE | D |
| N22.04 | B / H | writable root | SCOPE | D |
| N22.05 | B / H | changed executable | SCOPE | D |
| N22.06 | B / H | state in root | SCOPE | D |
| N23.01 | B / H | inherited Node settings | ISOLATION | D |
| N23.02 | B / H | credentials | ISOLATION | D |
| N23.03 | B / H | network | ISOLATION | D |
| N23.04 | B / H | model tool | ISOLATION | D |
| N23.05 | B / H | general runner | ISOLATION | D |
| N23.06 | B / H | scripted collection | ISOLATION | D |
| N24.01 | B+S / D | child signs | WITNESS | V |
| N24.02 | B+S / D | shared supervisor key | WITNESS | V |
| N24.03 | B+S / D | identity substitution | WITNESS | V |
| N24.04 | B+S / D | prior attempt witness | WITNESS | V |
| N24.05 | B+S / D | worker requests arbitrary signature | WITNESS | V |
| N25.01 | B+S / D | absent isolation flag | MEASUREMENT | V |
| N25.02 | B+S / D | unknown counter | MEASUREMENT | V |
| N25.03 | B+S / D | nonzero tokens | MEASUREMENT | V |
| N25.04 | B+S / D | provider call | MEASUREMENT | V |
| N25.05 | B+S / D | nonzero spend | MEASUREMENT | V |
| N25.06 | B+S / D | negative CPU | MEASUREMENT | V |
| N25.07 | B+S / D | RAM over manifest bound | MEASUREMENT | V |
| N25.08 | B+S / D | elapsed mismatch | MEASUREMENT | V |
| N26.01 | B / H | descendant still alive after 3000 | STOP_UNPROVEN | Y |
| N26.02 | B / H | missing stop proof | STOP_UNPROVEN | Y |
| N26.03 | B / H | stop at C | CUTOFF | Z |
| N26.04 | B / H | runtime 15001 with proved stop | TIMEOUT | Z |
| N27.01 | S / D | missing exit | SEMANTICS | V |
| N27.02 | S / D | signal | SEMANTICS | V |
| N27.03 | S / D | timeout | SEMANTICS | V |
| N27.04 | S / D | duplicate plan | SEMANTICS | V |
| N27.05 | S / D | skip | SEMANTICS | V |
| N27.06 | S / D | hidden failure | SEMANTICS | V |
| N27.07 | S / D | contradictory summary | SEMANTICS | V |
| N27.08 | S / D | bailout | SEMANTICS | V |
| N27.09 | S / D | stderr | SEMANTICS | V |
| N27.10 | S / D | scope change | SEMANTICS | V |
| N28.01 | S / D | truncated stream | ARTIFACT | V |
| N28.02 | S / D | noncanonical base64 | ARTIFACT | V |
| N28.03 | S / D | input 147 | ARTIFACT | V |
| N28.04 | S / D | stdout 40001 | ARTIFACT | V |
| N28.05 | S / D | stderr 8001 | ARTIFACT | V |
| N28.06 | S / D | legacy mismatch | ARTIFACT | V |
| N28.07 | S / D | URL substitution | ARTIFACT | V |
| N29.01 | S / D | gap | HISTORY | V |
| N29.02 | S / D | duplicate sequence | HISTORY | V |
| N29.03 | S / D | reordering | HISTORY | V |
| N29.04 | S / D | time reversal | HISTORY | V |
| N29.05 | S / D | task drift | HISTORY | V |
| N29.06 | S / D | impossible transition | HISTORY | V |
| N29.07 | S / D | post-terminal append | HISTORY | V |
| N30.01 | S / D | wrong digest domain | HISTORY | V |
| N30.02 | S / D | missing LF | HISTORY | V |
| N30.03 | S / D | sorted array | HISTORY | V |
| N30.04 | S / D | 33 events | HISTORY | V |
| N30.05 | S / D | changed terminal reason | HISTORY | V |
| N31.01 | S / D | wrong count | SEAL | V |
| N31.02 | S / D | first position | SEAL | V |
| N31.03 | S / D | last position | SEAL | V |
| N31.04 | S / D | prefix as success | SEAL | V |
| N31.05 | S / D | changed witness digest | SEAL | V |
| N32.01 | S / D | failure domain substituted | DISPOSITION | V |
| N32.02 | S / D | claimed completion without receipt | DISPOSITION | V |
| N32.03 | S / D | invented pre-admission task | DISPOSITION | V |
| N33.01 | S+B / J | lower sequence | ROLLBACK | V |
| N33.02 | S+B / J | high-water regression | ROLLBACK | V |
| N33.03 | S+B / J | changed prefix | ROLLBACK | V |
| N33.04 | S+B / J | incompatible seal | ROLLBACK | V |
| N34.01 | B / J | journal truncation | STORAGE_ERROR | Y |
| N34.02 | B / J | uncertain prefix persistence | STORAGE_ERROR | Y |
| N35.01 | S / D | recomputed MAC after evidence substitution | RESULT_BINDING | V |
| N35.02 | S / D | different grant | BINDING | V |
| N35.03 | S / D | stale verifier | TRUST | V |
| N35.04 | S / D | decision digest mismatch | DECISION | V |
| N36.01 | S / J | seal at C | CUTOFF | V |
| N36.02 | S / J | seal after C | CUTOFF | V |
| N36.03 | S / J | commit at C | CUTOFF | C |
| N36.04 | S / J | commit after C | CUTOFF | C |
| N36.05 | S / J | early signature without proof | PROOF_MISSING | C |
| N37.01 | S / J | crash after signing intent | COMMIT_UNKNOWN | S |
| N37.02 | S / J | interrupted commit before flush | COMMIT_UNKNOWN | S |
| N37.03 | S / J | crash after flush before proof persistence | COMMIT_UNKNOWN | C |
| N38.01 | S+B / J | no verdict after expiry | EXPIRED | V |
| N38.02 | S+B / J | attempted late acceptance | EXPIRED | V |
| N38.03 | S+B / J | execution grant on read | PEER | V |
| N39.01 | B+S / J | pre-C verdict first delivered after expiry | REPLAY | A |
| N39.02 | B+S / J | lost acknowledgement then identical replay | REPLAY | A |
| N40.01 | B+S / J | different verdict on same identity | CONFLICT | Q |
| N40.02 | B+S / J | acknowledgement for different hash | CONFLICT | P |
| N41.01 | B / J | lost reply and lookup miss | LOOKUP_ONLY | M |
| N41.02 | B / J | wrong binding | CONFLICT | M |
| N41.03 | B / J | query credential | PEER | M |
| N41.04 | B / J | other worker | PEER | M |
| N42.01 | V+S / H | missing telemetry | VIEW | A |
| N42.02 | V+S / H | stale telemetry | VIEW | A |
| N42.03 | V+S / H | mirror stored with acknowledgement pending | VIEW | P |
| N42.04 | V+S / H | repeat reload | VIEW | A |
| N42.05 | V+S / H | unauthorized user | PEER | A |
| N43.01 | P+B / H | disabled proof missing before start | CLOSED | I |
| N43.02 | P+B / H | stale build | CLOSED | I |
| N43.03 | P+B / H | supervisor restart request | CLOSED | I |
| N43.04 | P+B / H | failed closeout after flush | PROOF_MISSING | C |
| N44.01 | S+B / J | replay rejection before reload | REJECTED | R |
| N44.02 | S+B / J | replay rejection after reload | REJECTED | R |
| N45.01 | B+S / D | change valid TAP duration and update text plus artifact digests and MAC with both signatures unchanged | OBSERVATION | V |
| N45.02 | B+S / D | changed duration with matching replacement witness but unchanged seal | RESULT_BINDING | V |
| N46.01 | B / J | crash after signing | PUBLICATION_UNKNOWN | O |
| N46.02 | B / J | crash after external flush before atomic publication | PUBLICATION_UNKNOWN | O |
| N46.03 | B / J | orphaned evidence | PUBLICATION_UNKNOWN | O |
| N46.04 | B / J | completed row missing bundle | INCONSISTENT | O |
| N46.05 | B / J | crash after confirmed atomic publication | RECOVER | W |
| N47.01 | B+S / J | denial after lost marker history | LAUNCH_UNKNOWN | X |
| N47.02 | B+S / J | reboot with new monotonic origin | CLOCK | X |
| N48.01 | S / J+H | timestamp before flush | DURABILITY | C |
| N48.02 | S / J+H | proof persistence at C | CUTOFF | C |
| N48.03 | S / J+H | journal rollback | ROLLBACK | C |
| N48.04 | S / J+H | reused transaction ID | CONFLICT | C |
| N48.05 | S / J+H | missing retained high-water | PROOF_MISSING | C |
| N49.01 | B+S / J | crash after mirror before signing | ACK_PENDING | P |
| N49.02 | B+S / J | rotation with missing exact bytes | ACK_PENDING | P |
| N49.03 | B+S / J | rotation with retained valid bytes | REPLAY | A |
| N49.04 | B+S / J | changed commitProofHash | CONFLICT | Q |
| N50.01 | P+B / D | valid envelope of 6145 bytes | SIZE | I |
| N50.02 | P+B / D | duplicate authority header | ENCODING | I |
| N50.03 | P+B / D | duplicate binding header | ENCODING | I |
| N50.04 | P+B / D | oversize escaped detail | SIZE | V |
| N50.05 | P+B / D | compressed expansion | SIZE | V |
| N51.01 | P+B / D+H | R=11000 at C=T+29000 | WINDOW | I |
| N51.02 | P+B / D+H | drift exceeds bound before launch | CLOCK | F |
| N51.03 | P+B / D+H | same slot charged twice | CAPACITY | D |
| N51.04 | P+B / D+H | stale readings relabeled fresh | OFFER | D |
| N51.05 | P+B / D+H | term lost at recheck | TERM | F |
| N52.01 | B+S / D | known terminal failure presented as prefix | DISPOSITION | V |
| N52.02 | B+S / D | valid prefix with distinct interruption reason | PREFIX | X |
| N52.03 | B+S / D | null counter changed to zero | MEASUREMENT | V |
| N52.04 | B+S / D | unknown stop coerced to zero | STOP_UNPROVEN | Y |
| N52.05 | B+S / D | adverse null in success | MEASUREMENT | V |

## Boundary controls for future comparison

Accept permuted discovery names after exact duplicate-free set validation. Mutated signed order fails. Arithmetic equality at 18000+R fails and one millisecond more passes arithmetic alone. Offer age 4999 requires a fresh sample and age 5000 fails. Observation age 2000 passes age alone. Compare the exact CPU, RAM and disk floors and verify a held slot is charged once. Include 6144 and 6145 raw authority bytes, nested envelopes, padded artifacts and escaped streams. Confirm identical approved input across both implementations. Compare the five paper examples in proposal 2.

Record variant ID, exact build and configuration hashes, owner, independent reviewer, precondition, injected variation, observed first diagnostic, terminal state, trusted sequence and timestamps, slot and stop proof, actual sends and launches, durable counts, evidence references, expiry, discrepancy and next action. Preserve private originals outside the redacted view. Every row remains unexecuted.
