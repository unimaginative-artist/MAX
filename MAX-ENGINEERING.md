# MAX engineering rollout

## 1. Stop duplicate work

The autonomous checklist uses the Active section in .max/tasks.md. Implicit suggestions remain visible for review. Stable task IDs include normalized text. The job database also recognizes legacy timestamp IDs. Failures wait 15 and 30 minutes, then the third failure parks the item until the instruction changes. Three recent consecutive failures of a scanner goal with the same title suppress it for 24 hours. Explicit user goals bypass that check.

## 2. Require evidence

The agent records the tool and action, checks shell exit codes and rejects prose-only completions. Research must retrieve a source. Specialized exceptions terminate the attempt. Internal checklist, curiosity and auto jobs skip direct progress and completion messages.

## 3. Reproduce before patching

Programmatic GoalEngine goals may include tdd with targetFile, patchedContent and reproductionTest containing path and content. Use a new test path. The reproduction must fail on the baseline and pass on the candidate. Missing tests, suite errors and regressions block promotion. Normal language builds continue to use their existing test and repair loop. The red-green path requires a structured reproduction.

## 4. Stage changes in Git

Initialized MAX routes BuildLoop and direct modify requests to detached CandidateSandbox worktrees. Standard file edits require matching receipts and full read-back. Source changes require validation. Only captured paths can be promoted. Concurrent promotion is serialized within the worker. Each live file is rechecked before replacement and partial application triggers best-effort restoration.

Worktrees share dependencies. They isolate edits, not processes. Run trusted repositories and tests only. A host crash during a multi-file update can require manual reconciliation. Shell access in general chat and legacy tools outside these routes is unchanged. No commits or pushes occur in this workflow.

## 5. Recover interrupted work

The linear planner records completed waves in the job store. One active read-only plan can recover automatically from .max/interrupt_state.json within 24 hours. Each checkpoint uses a temporary file and rename. Mutating plans do not receive automatic wave replay. Inspect incomplete jobs before manually retrying side effects. Builds restart from a fresh candidate and do not resume midway through a patch.

## 6. Check impact and review

Build planning includes reverse dependencies for explicitly named files. MAX_ENGINEERING_REVIEW defaults to off. Set it to brain, soma or both before startup for a second review. Both runs the configured brain and SOMA in parallel and requires two approvals. Reviewers receive the goal and before/after source. Enable only with approved model destinations. Payloads above 24,000 characters are refused in review mode.

## 7. Measure outcomes

Use authenticated GET /api/engineering for a rolling seven-day report or /api/engineering?view=dashboard for HTML. The counts include all production jobs. Historical records missing tool names cannot demonstrate evidence. The trajectory exporter excludes test jobs, empty or prose-only successes and unresolved errors. Existing datasets and weights are unchanged until a separate export or training run.

## 8. Bound concurrency

At most three independent file inspections run together. Other linear steps run one at a time. Invalid graphs and over-budget plans stop. Machine A can contribute review through SOMA. Live files have a single local promotion owner. Independent cross-machine writes to a shared checkout are unsupported.

## Verification

Run the focused integration suite with node --experimental-vm-modules node_modules/jest/bin/jest.js --runInBand test/unit/core/Engineering.test.js. It creates a temporary Git repository for real Jest baseline and candidate runs. The API suite checks dashboard authentication. Check the live worker with authenticated GET /api/status and GET /api/engineering after a guarded restart.
