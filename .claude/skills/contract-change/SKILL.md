---
name: contract-change
description: Propose and apply a change to docs/contract.md, covering states, events, tables, API routes or the facts schema of a model call. Use whenever a task cannot be done within the current contract, before touching the schema, a migration or a shared type. The change needs Jessica's approval.
---

# Change the contract

Every lane builds against `docs/contract.md` and `src/contract/`. A change made in passing breaks the other lanes, so it goes through these steps. Builder agents stop at step 2 and hand over to the main session.

1. **Check it is needed.** Look for a way to do the task within the contract. A new column that only one lane reads may be avoidable.
2. **Write the proposal**, in the conversation, not in the file:
   - What changes: the exact state, event, table, route or schema field, before and after.
   - Why the task needs it.
   - Who is affected: which lanes, which tasks already done, which tests.
   - Whether stored events stay valid. Events are append-only, so an event's payload may gain an optional field but may not lose or rename one.
3. **Ask Jessica.** Wait for her answer. Do not start the change on the expectation that she will agree.
4. **Apply it in one commit**, in this order:
   - `docs/contract.md`
   - `src/contract/` (zod schemas and types)
   - the Drizzle schema and a new migration file (never edit a migration that has run)
   - the code and tests that the change breaks
5. **Record it** with the `decision` skill, and add a build-log entry headed `## [docs] Contract change: ...` listing the lanes that must rebase.
6. **Tell the other lanes.** Each builder worktree rebases before its next task.

Run `scripts/check.sh` and the demo test after the change. A contract change that leaves another lane's tests failing is not finished.
