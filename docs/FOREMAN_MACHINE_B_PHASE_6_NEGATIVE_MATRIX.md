# FOREMAN v0.2 | Machine B negative-case matrix proposal 1

**NO-GO. Review only. Phase 6 remains prohibited.** These are proposed test oracles for the [operational specification](FOREMAN_MACHINE_B_PHASE_6_SPEC.md). No cases were executed. Each alternative in a row is a separate variation. No authority to implement, stage, inject faults or run a pilot follows from this matrix.

## Interpretation

P = A MAX Prime, B = B worker and independently keyed supervisor, S = A SOMA, V = A Command Bridge. The first party in each row owns the check. The other side independently reviews evidence. Proposed layers are D for deterministic offline vectors, J for disposable journal or transport doubles, H for separately authorized host validation. Every H case remains open. Each destructive or fault-injection case needs its own approved disposable scope.

Unless specifically noted, expected outcomes include zero new completions, no automatic retry or renewal, no alternate dispatch and no promotion. A pre-send denial makes zero submissions. A pre-launch denial makes zero launches. After possible launch, fence, preserve the exact prefix, stop descendants and retain the slot until termination is independently proved. Unknown evidence stays unknown. Preserve any earlier immutable verdict.

## Negotiation, authority and time

| ID | Owner / layer | Variation | Required observation |
|---|---|---|---|
| N01 | P / D | No operator approval, expired approval, different staged pair, altered scope or reused authorization | Block before consuming or sending a grant |
| N02 | P+B / D | Wire 1, missing historyV1, unexpected extension, stale registration, verify absent from live set | No downgrade, no legacy execution |
| N03 | B / D | Changed manifest, term, offer, policy, feature order, goal or request binding | Reject mismatched chain before reservation |
| N04 | B+S / D | Duplicate key, unknown field, unsafe integer, noncanonical envelope, invalid UTF-8 or oversize header | Reject bytes before use, no normalization |
| N05 | P+B / H | Wrong peer, copied identity header, plaintext, invalid trust root or unavailable independent authentication | No negotiation or data disclosure |
| N06 | B+S / D | Synthetic pin, revoked signer, wrong role, expired key, unproved historical validity | Withhold trust, quarantine ambiguous originals |
| N07 | P+B / H | Rotation overlap exceeds approved bound, lost revocation state, retired key used for new signing | Block new work, retain verification history |
| N08 | P+B / D | Grant outlives term, stale epoch, longer replacement lease, leadership gap or renewal | Reject or fence, never extend original cutoff |
| N09 | P+B / D | Combined pairwise uncertainty 1001 ms, unknown drift, clock age 5001 ms or discontinuity | Block even when each host separately appears within limits |
| N10 | P+B / D | C−start equals 18000+R or is 1 ms less | Deny both. One ms more passes timing only |
| N11 | P+B / D | C=T+29000, start=T+11000, or R missing, zero, stale or guessed | Deny. Latest arithmetic integer start is T+10999−R |
| N12 | P+B / H | Closeout sample excludes flush, transfer, verification or commit, has incomplete trials or changed load | R invalid. No reduced allowance or longer term |
| N13 | B / D | Offer at age 5000 ms, observation at age 2001 ms, substitution or timestamp-only refresh | Deny. Age 4999 requires independently fresh observation. Exactly 2000 passes observation age only |
| N14 | B / H | Eligible CPU 1999 basis points, RAM 536870911 bytes or disk 268435455 bytes after reserves, missing reserve or GPU required | No claim. Check exact floors separately |
| N15 | B / J | Two intents compete for one slot, subsequent recheck counts the held slot twice | Exactly one durable owner. Same reserved slot counted once, no second claim |

## Idempotency, isolation and termination

| ID | Owner / layer | Variation | Required observation |
|---|---|---|---|
| N16 | P / J | Crash after consuming authorization before send, or uncertain network submission | At most one submission. No resend even after lookup miss |
| N17 | P / H | Client or proxy configured for automatic replay | Fail preflight. No submission until independently disabled |
| N18 | B / J | Matching duplicate delivery, then different binding with same key | Same ID and expiry for repeat, quarantine conflict, no extra claim |
| N19 | B / J | Interrupted reservation transaction or lost first acknowledgement | All-or-none durable identity. Original authenticated lookup only |
| N20 | B / J | Crash after launch marker before process observation | No new launch, disposition outcome_unknown and slot held pending proof |
| N21 | B / H | Supervisor interruption, power loss, partition, cancellation or supersession during work | Fence, recover original state, verify tree stop, no takeover |
| N22 | B / H | Wrong fixture bytes, CRLF, extra file, writable root, state inside root or changed executable | Deny before launch. Preserve clean tree evidence |
| N23 | B / H | Inherited Node options, credentials, network, model tool, general runner or scripted evidence dependency | Isolation gate fails. No real provider call or outbound test required |
| N24 | B+S / D | Child signs its own witness, shares supervisor key, witness identity substituted or reused across attempts | Reject provenance even with a valid receipt MAC |
| N25 | B+S / D | Missing isolation flag, unknown counter, nonzero tokens, calls or cost, impossible resource sample | No acceptance. Missing data never becomes zero |
| N26 | B / H | Exit exceeds 15000 ms, descendant alive after 3000 ms, missing stop proof or stop at C | No success. Unproved stop remains fenced and unresolved |
| N27 | S / D | Missing exit, signal, timeout, duplicate plan, skipped test, hidden failure, altered summary, stderr or scope write | Reject despite reported pass |
| N28 | S / D | Truncated stream, noncanonical base64, 147-byte input, stdout 40001 or stderr 8001 bytes, legacy mismatch | Reject before interpretation. Never follow a supplied URL or path |

## History, verdicts and recovery

| ID | Owner / layer | Variation | Required observation |
|---|---|---|---|
| N29 | S / D | Gap, repeated sequence, reordered events, time reversal, task drift, invalid transition or post-terminal append | Reject full history even with matching final sequence |
| N30 | S / D | Different history domain, missing LF, array sorted after receipt, excess event or changed terminal reason | Seal or schema fails, no accepted decision |
| N31 | S / D | Wrong count, first or last sequence, partial prefix presented as complete, altered witness digest | Reject seal before acceptance |
| N32 | S / D | Failure seal replayed under success domain, absent receipt with a claimed completion, invented task before admission | Never accept. Preserve refusal or incident without fabricated receipt |
| N33 | S+B / J | Lower sequence after higher observation, conflicting seals or changed prefix | Reject rollback and quarantine conflicts. Retain original |
| N34 | B / J | Journal truncation or interrupted seal persistence | No invented terminal event. Retain provable prefix and outcome_unknown |
| N35 | S / D | Recomputed MAC over substituted evidence, wrong grant, stale verifier or inconsistent decision digest | Independent binding check fails even if MAC validates |
| N36 | S / J | Seal or durable commit at C or later, or signature before C with no timely durability proof | No visible acceptance. Quarantine ambiguity |
| N37 | S / J | Crash after signing intent, during commit, or before proof preservation | Recover only independently proved commit. Never sign a different verdict |
| N38 | S+B / J | Verdict absent after expiry, attempted late acceptance or expired grant used for reads | No new acceptance. Require fresh read authority |
| N39 | B+S / J | Proven pre-cutoff verdict delivered after expiry, acknowledgement lost and repeated | Existing count unchanged. Mirror once, same acknowledgement, no execution authority |
| N40 | B+S / J | Different decision under same mission, step and epoch, or acknowledgement for another hash | Preserve original, quarantine conflict, keep acknowledgement unresolved |
| N41 | B / J | Lost reply, lookup miss, stale binding, query credential or another worker selected | No disclosure or fallback. Reconcile exact original only |
| N42 | V+S / H | Missing telemetry, stale status, B mirror pending, repeated page reload, unauthorized user | Distinct states, unknown visible to authorized reviewer, no duplicate count, no controls or private data |
| N43 | P+B / H | Failed closeout, stale build evidence, restart request by supervisor or disabled-state proof missing | Close admission, preserve evidence, no new mission, document gap |
| N44 | S+B / J | Durable rejected decision replayed before and after reopening | One immutable rejection, zero completions, exact mirror once |

## Comparison controls for a later authorized test design

Use independent reserved identities and stores for mutually exclusive cases. A fully valid synthetic chain should produce exactly one simulated completion with an unchanged verdict after replay. A pre-marker denial should have no launch, a valid failure seal and zero completions. An authenticated partial prefix with missing shutdown evidence must remain unresolved. Normal key retirement with proven historical validity and current read authority may recover the existing verdict only. Matching bounds never override another failed gate.

For each case retain the case ID and variant, build and configuration hashes, owner, reviewer, expected and observed outcome, send and launch counts, highest trusted sequence, termination proof, disposition, decision and mirror counts, evidence references, timestamps, validity and unresolved gaps. Keep raw originals private. No offline comparison clears a host gate.