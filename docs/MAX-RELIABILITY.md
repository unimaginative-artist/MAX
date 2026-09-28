# MAX coding reliability

The coding agent now uses a receipt-backed execution lane shared by Discord,
the API, and the terminal. Conversation remains separate from tool execution.

## Operating contract

- Read source before editing; prefer focused patches and preserve unrelated work.
- Code examples in prose are never silently converted into filesystem writes.
- Tool names/actions are canonicalized before policy and approval checks.
- Invalid tool batches are corrected before any side effects.
- Workstation tool jobs run serially to avoid concurrent editing races.
- Conversational inline tools are read-only. Mutations and shell execution must
  enter a scoped task job. Shell spellings of git commits/pushes and deletions
  receive an approval gate too; these checks are not an OS security sandbox.
- Direct jobs live in the execution job store, not the background goal queue.
  Legacy duplicate `Execution:` goals are retained but excluded from scheduling.
- Stale nonterminal jobs become incomplete after restart, with receipts retained
  and obsolete approval requests cleared. This is recovery reporting, not resume.
- Completion requires actual successful tool receipts and an explicit `DONE:`.
- File edits require complete read-back. Code edits also require a successful
  post-edit test, build, typecheck, or syntax-check command. A syntax check is
  structural evidence, not proof that behavior or all requirements are correct.
- Failed steps remain visible. Only an actual successful identical retry resolves
  a failure; unrelated observations and model assurances cannot override it.
- Model feedback includes failing command output and clearly labeled truncation.
- Background builds cannot pass via a model's YES vote or unrelated git changes.
- Commits and pushes are not automatic. SOMA promotion requires explicit opt-in.

## Discord

Code fences, inline literals, indentation, parentheses, and markdown are preserved.
Responses longer than 1,900 characters are sent intact as `max-response.md`.
Generated messages cannot ping everyone or create user mentions.

Destructive tool approvals use operator-only buttons, scoped to one pending job,
step, and unique request ID. Replayed/stale controls cannot approve later steps.
Discord requests have a five-minute approval window. Expiry denies the request;
an absent or failed approval delivery never grants permission.

Capability answers use live registered tools, configured models, memory counts,
MCP connectivity, approval mode, and budget data. Health is not task execution.
Missing telemetry is reported as unknown.

## Self-improvement

Autonomous reviewers must return explicit, valid verdicts. Missing, incomplete,
or failed reviews leave proposals pending for human approval. A single-model
multi-perspective review is labeled as such, not as independent agent consensus.
Explicitly human-approved changes still use backups and post-apply validation.

## Verification and limits

Run `npm run test:unit` and `npm run test:integration`. Regression tests cover
Discord message integrity, approval authorization/replay, truthful capabilities,
reviewer failure, coding receipts, bounded retries, and job ownership.

Validation on 2026-09-28: 455 unit tests and 23 integration tests passed. A live
authenticated coding job created a module and test file, read both back, and
passed nine tests; an independent rerun also passed all nine. A separate live
delete job paused until its exact job/step approval, then completed. Temporary
smoke files were removed; durable job receipts remain. The Discord bridge was
tested with simulated interactions, not a live human button click. Jest still
reports a worker teardown/open-handle issue despite passing assertions.

The configured paid-model budget is unchanged. Broad requests still depend on
model quality, task clarity, working tools, and available context. This work does
not establish parity with commercial coding agents. General crash-resume,
per-project worktree isolation, broader language/toolchain coverage, and live
human Discord approval testing remain separate follow-up work.
