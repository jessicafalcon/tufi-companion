---
name: merge-lane
description: Create a builder lane's worktree and branch, or merge a lane's finished tasks back into main after verifying them. Use in the main session whenever a builder agent is about to start work, has finished one or more tasks, or when lanes need to be brought back in step after a contract change. Builders never merge themselves.
---

# Lanes: start one, merge one

Only the main session runs this. The lanes are `backend`, `screens`, `scorer` and `research`. At most three builder lanes run at once.

## Start a lane

1. The contract (`docs/contract.md`) must be approved and committed on `main`. Without it, only `research` may start.
2. Create the worktree and its branch from the current `main`:
   `git worktree add .claude/worktrees/<lane> -b lane/<lane>`
   The branch name matters: the commit hook uses it to keep the lane inside its folders. A branch that is not `main` or `lane/<known lane>` cannot commit.
3. Start the lane's builder agent with its working directory set to that worktree, and give it one task number at a time.

## Merge a lane

Do these in order, and stop at the first one that fails. Report what failed; do not fix a lane's code from the main session without saying so.

1. **Nothing half-done.** The lane's worktree has no uncommitted changes, and each commit since the last merge is one task with its build-log entry.
2. **Verify each task.** Run `task-verifier` on every task number in those commits. "Not verified" sends the task back to its builder.
3. **Review the diff.** Run `/code-review` on `main...lane/<lane>`. Before the practice deployment (task 5.1), also run `/security-review` on the whole diff once.
4. **Bring the lane up to date.** In the lane's worktree: `git rebase main`. On a conflict in `docs/build-log.md` or `docs/decisions.md`, keep both sides' entries, in time order; if two entries took the same decision number, renumber the later one and update any reference to it. A conflict anywhere else means two lanes touched the same file: stop and find out why.
5. **Check the result.** In the lane's worktree, after the rebase: `scripts/check.sh`, then `npm run test:demo` once it exists.
6. **Merge.** On `main`: `git merge --ff-only lane/<lane>`.
7. **Check main.** `scripts/check.sh` and the demo test again on `main`.
8. **Tell the other lanes** to rebase before their next task.
9. Add a build-log entry headed `## [docs] Merged lane/<lane>: tasks ...`, with the verifier's verdicts and the check output, and commit it.

## After a contract change

The change is committed on `main` (see `contract-change`). Every running lane then rebases before its next task, and reruns its own tests.

## Do not

- Merge a lane whose tasks were not verified, even when time is short. Say what is unverified and let Jessica choose.
- Push. Pushing asks Jessica every time.
- Remove a worktree that has uncommitted work.
