---
name: task
description: Run one numbered Tufi build task from docs/brief.md from start to commit, for example "/task 1.3". Use whenever a build task is started, resumed or finished, so every task is verified, logged in docs/build-log.md and committed the same way.
---

# Run one build task

The argument is a task number from "Build phases" in `docs/brief.md`, such as `1.3` or `S.1`. If none is given, ask which task.

## Before writing code

1. Read the task's row in `docs/brief.md`: what it builds and its "done when". Read the "Build defaults" section for anything the task touches.
2. Read `docs/contract.md` for the states, events, tables, routes and schemas involved. If the contract does not exist yet, only tasks 0.1 to 0.4 may run.
3. Check `docs/build-log.md` for an earlier entry on this task, and `docs/decisions.md` for decisions that apply.
4. Check that the tasks this one depends on are logged as done. If one is not, say so and stop.
5. Stay inside the folders your lane owns (table in `CLAUDE.md`). If the task needs a change elsewhere, stop and report it to the main session.

## While building

- Write the test that shows the "done when" first where that is practical, then the code.
- A choice that the brief, the contract and the decisions file do not cover is logged with the `decision` skill before the code that depends on it.
- A change to the contract is never made in passing. Use the `contract-change` skill and wait for Jessica.
- Build what the task asks. Leave improvements outside it for a note under "Open".

## Before committing

1. Run the command that shows the "done when", and keep its output.
2. Run `scripts/check.sh`.
3. Append the entry to `docs/build-log.md` in the format given at the top of that file, with the real output under "Shown by". If the "done when" could not be shown, the status is "partly done" or "blocked", and "Open" says exactly what is missing.
4. Commit the code and the build-log entry together, with a message starting with the task number: `[1.3] Slot rule with calendar fixture`. One commit per task.
5. Report in three lines: the status, what was shown, and what is open.

Never mark a task done on the strength of code that was written but not run.
