# MAX security and capability review

Reviewed: October 31, 2026. Scope: current working tree, including existing uncommitted changes. This is a focused source review with safe local probes, not a complete penetration test. No production endpoints, trading actions, model promotions, or package installations were exercised.

## Priority findings

### 1. Critical: public IDE discloses the command API credential

Evidence: `server/server.js:101` makes `/`, `/ide`, and `/maxwell` public. `serveMaxwell` at line 590 injects `API_KEY` into the returned HTML. The server defaults to `0.0.0.0` at line 2014. The same credential authorizes `/api/processes/start` at line 1643, which forwards commands to the shell tool.

Impact: a client that can reach the exposed HTTP server can retrieve the credential without authentication and then request command execution, subject to the shell tool's limited command blocklist. CORS does not protect against direct HTTP clients. Actual network reachability depends on deployment and firewall settings.

Fix: require authentication before serving credential-bearing pages; remove the reusable API secret from public HTML; use an authenticated browser session and a separate scoped machine credential. Default to loopback, with explicit authenticated LAN configuration. Rotate the key after remediation if the service was reachable by untrusted clients.

### 2. High: sandbox routing permits live writes and rejects legitimate sandbox paths

Evidence: `core/AgentFactory.js:283` and `core/OdysseyDAG.js:389` retain absolute file paths and redirect only selected parameter names. `tools/FileTools.js:16` independently uses the daemon's `process.cwd()` as its allowed root. Shell routing changes cwd, not OS access rights. `core/CandidateSandbox.js:128` links the live `node_modules` into the worktree.

Safe probes confirmed that an absolute live-workspace path reaches the DAG executor unchanged and an external sandbox path is rejected by the real file tool. No file was written by these probes.

Impact: live-workspace paths remain writable; ordinary worktree file operations can fail. A shell process can access files outside its cwd, inherited credentials, and shared dependencies. Git worktrees isolate changes by convention, not hostile code execution.

Fix: create a per-job execution context with one canonical workspace root shared by every tool. Normalize every supported path alias, resolve links, reject escapes, and prevent writes to shared dependencies and Git metadata. Run untrusted commands in an OS-enforced worker boundary with restricted credentials and resources. Avoid changing a shared registry's execute method for concurrent jobs.

### 3. High: tool failures can become successful tasks

Evidence: `core/OdysseyDAG.js:264` marks a returned result completed unless a custom validator rejects it; it does not reject `success:false` by default. `core/AgentFactory.js:238` completes a goal and returns success after the loop even when individual tool calls failed or the step budget was exhausted.

A safe mock executor returning `{success:false,error:'write denied'}` produced a DAG result with `success:true` and `status:'completed'`.

Impact: dependent tasks can consume failed outputs, rollback can be skipped, and completion reports can claim work was done without evidence. Any downstream training consumer must independently verify these labels.

Fix: standardize tool results and fail closed on explicit failure or nonzero exit. Require task-specific acceptance evidence before completion. Track exhausted, partial, failed, verified, and rollback-incomplete states separately. Await asynchronous validators. Rollback errors must be recorded, not merely logged (`core/OdysseyDAG.js:349`).

### 4. High: repair commands interpolate untrusted diagnostic text

Evidence: `core/WarpTerminal.js:143` and line 204 interpolate module names extracted from stdout/stderr into `npm install` and `pip install` command strings. Line 356 permits automatic execution based on fixed confidence values.

Impact: repository-controlled error output can influence shell command structure and package selection. Even a plain package name may be an incorrect or malicious dependency. No malicious command was executed during review.

Fix: represent repairs as typed operations, validate package identifiers, resolve intended dependencies from manifests and lockfiles, and invoke executables with argument arrays. Install in the isolated job environment with an explicit lifecycle-script policy. Diagnostic confidence should never itself authorize arbitrary shell syntax.

### 5. High for autonomous promotion: benchmark accepts invalid code

Evidence: `core/ModelDistillationBridge.js:124` validates only matched code fences; missing fences are rejected only for the syntax task. A safe probe showed `class RingBuffer { push( pop( }` passes the RingBuffer task. The default threshold is four of five tasks. `baselineModel` is configured but is not compared during promotion.

Impact: a candidate can pass superficial patterns without correct behavior or improvement over the serving model.

Fix: compile and execute functional assertions for every coding task; require critical tasks to pass individually; compare candidate and baseline on held-out repository tasks. Version the dataset, model hash, evaluator, and results; canary candidates before switching production, and retain rollback tags. Use argument-array process execution instead of the interpolated CLI at line 236.

Runtime integration: a source search of core, scripts, and launcher found the class definition but no production caller of `evaluateAndPromote`. This does not establish a running checkpoint watcher; an external runner may exist outside the inspected paths.

### 6. High: peer IP substitutes for authentication

Evidence: `server/bridgeRoutes.js:17` trusts loopback and a fixed LAN IP, including for `/execute`. `server/clusterRoutes.js:34` also admits the coordinator IP plus a caller-supplied nonempty node ID without a valid secret.

Impact: code running on a trusted peer or loopback can invoke these interfaces without possessing the intended service credential. An IP address establishes location, not a process identity.

Fix: require authenticated service identity on every command route. Use separate narrowly scoped peer credentials, encrypted transport, replay protection for signed operations, and durable idempotency keys for side effects. Retain IP allowlists as an additional filter.

### 7. Medium: training quality measures presentation more than correctness

Evidence: `core/DatasetQualityGate.js:172` checks length, phrase blacklists, lexical repetition, fenced syntax, and chosen/rejected inequality. Metadata is returned without requiring execution evidence. Unsupported languages return syntax-valid at line 104. `tools/compile_sovereign_dataset.mjs` mixes manually authored conversational preferences with trajectory imports.

Impact: a record passing this gate is not necessarily a correct or verified engineering example. Preference pairs can reward confident phrasing and unsupported architectural claims.

Fix: separate style filtering from evidence validation. Require provenance, exact input revision, patch hash, test receipts, and independent acceptance outcomes for verified engineering records. Redact secrets before export, deduplicate by task/repository, and split training and evaluation by task family. Keep useful failure-and-repair trajectories rather than rewarding only polished answers.

### 8. Medium: secret backup filename escapes ignore rules

Evidence: git status lists an untracked `config/api-keys.env.before-rsi-signing-...` file. `.gitignore` excludes `*.env` and `config/api-keys.env`, but not this suffix pattern. Its contents were not inspected.

Impact: a credential backup could be included in a broad git add and is also eligible for dirty-worktree mirroring. Presence of actual secrets was not established.

Fix: ignore credential backup patterns, move sensitive backups outside the repository, scan staged changes for secrets, and exclude sensitive material from worktree mirrors and datasets.

## Highest-value capability direction

1. Build a trustworthy execution kernel first: immutable job specification, capability-scoped tools, isolated execution, cancellation, deadlines, and durable state. Route child agents, DAGs, terminal repairs, and self-edits through it.
2. Make verification the product: each completion supplies the input revision, patch, commands, exit codes, acceptance results, and artifact hashes. Validate with a supervisor whose evaluator and tests the candidate cannot modify.
3. Establish a held-out benchmark of realistic MAX tasks: bug fixes, dependency failures, multi-file changes, interruptions, and deceptive tool output. Track functional success, regression rate, latency, and operator interventions across model versions.
4. Learn from grounded execution: retrieve similar verified fixes before generating new ones; train only when a reproducible evaluation shows improvement. Separate factual operational memory from model-authored summaries.
5. Grow autonomy by demonstrated competence: grant wider capabilities per task class after repeated verified success. Keep financial execution behind its own authorization and risk boundary rather than sharing engineering credentials.

Suggested order: fix credential disclosure and execution boundaries; repair failure semantics; establish behavioral evaluation; then expand retrieval, training, and autonomous squads. These steps make existing subsystems compound reliably.

## Validation

- Five existing unit suites passed: CandidateSandbox, AgentFactory, OdysseyDAG, ModelDistillationBridge, DatasetQualityGate; 34 tests total.
- Those passing tests coexist with the failure cases above, so current coverage does not establish the advertised invariants.
- Jest reported open asynchronous handles after completion. The test process was interrupted after results were recorded.
- Safe in-memory probes reproduced DAG false success, invalid-code benchmark acceptance, and sandbox routing/root mismatch.
- No source fixes were made. Existing user changes were preserved. This report is the review artifact.
