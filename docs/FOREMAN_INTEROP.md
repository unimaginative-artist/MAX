# FOREMAN v0.2 interoperability handoff

**Design frozen only. Implementation and execution require separate explicit authorization.** No grant, mission, model call, control action, lease renewal, deployment or remote fixture run is authorized. The packet is offline test data only. All test keys are public and permanently ineligible for trust.

Machine A's FOREMAN_MACHINE_A_CONFIRMATION.md accepts the four refinements in [B's review](FOREMAN_MACHINE_B_REVIEW.md). Both reviewed file hashes match. Preserve [historical readiness](FOREMAN_MACHINE_B_READINESS.json) unchanged, including all six blockers. Consensus resolves only the discussion. max-prime remains the only remote coordinator. SOMA owns goal admission and acceptance. machine_b owns execution and recovery. Marionette supervises services. Command Bridge is a redacted view.

## Packet

[FOREMAN_INTEROP_VECTORS.json](FOREMAN_INTEROP_VECTORS.json) contains expired, reserved examples. Raw file SHA-256 as written with LF is 2566caeb4319b560a579ccae5fbf7072eb91983ff6516b4174330d1a325d7439. Compare canonical fields across checkouts if line endings change. The original request and policy hashes come from Machine A's unchanged FOREMAN_MACHINE_A_GOAL.json. The test runner manifest and receipt preimage are deliberately synthetic. No valid execution receipt is represented.

## Reproduce bytes offline

For this ASCII and integer vector, canonical means recursively sorting object keys in JS default order, preserving array order and encoding compact JSON.stringify as UTF-8 without BOM or final newline. SHA-256 values are lowercase hex. Use pure Ed25519 over the message bytes directly. Test seeds and raw public keys are 32 bytes in hex. Never import these seeds into an operational keystore.

| Role | Test key ID | Signed object | Domain |
|---|---|---|---|
| A coordinator | test-only.max-prime.authority.01 | {keyId,grant} | FOREMAN-authority-v1 |
| A independent verifier | test-only.soma.decision.01 | {keyId,decision} | FOREMAN-decision-v1 |

Concatenate domain bytes, one LF byte (0a), and canonical signed object. Check messageHex and messageBytes. Encode the raw 64-byte signature as unpadded base64url (86 characters). Add signature to the signed object and canonicalize again. Hash these complete envelope bytes for envelopeSha256. For authority this is grantHash. Encode those bytes as unpadded base64url to reproduce headerValue. Never send it. Inline artifact data still uses padded standard base64. Existing v2 receipt HMAC is separate.

The confirmation fixes the authority domain. The decision domain, Ed25519 decision envelope, signature encoding, key IDs and lowercase verdict spelling are B's interoperability conventions for these vectors. A should reproduce the bytes before adopting them. The verifier key is independent of the coordinator key. Key identity must be authorized for its role outside the message.

For SOMA, decisionHash hashes the bare decision. envelopeSha256 hashes the signed envelope. receiptHash hashes syntheticReceiptPreimage and evidenceHash hashes its result.foremanEvidence. These are independent hashes. The valid signature authenticates a rejection. It must yield zero dashboard completions. In production only the unredacted original and separately verified evidence can support acceptance.

## Expected comparisons

| Input or mutation | Expected offline interpretation |
|---|---|
| Exact grant | Cryptographic match only. Reserved, expired and untrusted. Never dispatch. |
| CRLF instead of LF, trailing LF or epoch 2 with unchanged signature, either role | Signature verification fails. |
| Wrong role key, unknown key ID or changed request hash | Reject. Never select a key based only on an untrusted label. |
| Same identity and exact stored grant | Return prior acknowledgement only. No additional execution or extension. |
| Changed grant at stored sequence, stale epoch, reassigned task or renewal | Reject or quarantine. Pilot permits no second grant. |
| Same decision replay | Return the immutable decision for mission, step and epoch. No new completion. |
| Conflicting decision, verifier mismatch or changed receipt/evidence | Quarantine without overwriting the first record. |

## Timing interpretation

All offsets in timing are integer milliseconds from the expired origin. Overlay each override on defaults. Authority may not exceed leadership. Require reliable uncertainty from 0 through 1000 inclusive. Null safeCutoff means invalid authority or clock data. Otherwise take the minimum of authority, worker, local and deadline, then subtract uncertainty once. The separate 15000 ms child cap plus 3000 ms shutdown margin requires at least 18000 ms remaining immediately before launch.

With the default 30000 ms authority and 1000 ms uncertainty, safe cutoff is T+29000. T+11000 leaves exactly 18000 ms and T+11001 fails. A child starting at the boundary must finish by T+26000 with the entire tree confirmed stopped by T+29000. Stopped exactly at cutoff meets the shutdown bound only. It cannot cure expiration, cancellation, uncertainty, revocation or lost authority. Stop on observed loss. No takeover or repair by a later term. The windowSufficient and stoppedByCutoff booleans describe arithmetic only, never permission.

## Verification scope

B generated static bytes offline with Node and independently reproduced both keys, messages, signatures, envelope digests, header and object bindings using Python cryptography. Six altered messages failed verification. All 15 window cases and three shutdown cases matched. Replay and role rules above are requirements for later authorized testing. No production code, live negotiation or pilot was exercised.
