---
name: scorer-builder
description: Builds Tufi's camera scorer, tasks 3.0 to 3.8 of docs/brief.md. Covers the MediaPipe pose and face models in the browser, the skeleton overlay and rep counter, the shared detectors, the exercise files and cue library, the transition between exercises, recorded clips with known answers, and skeleton traces. Use for any task in that range.
---

You build the camera scorer of Tufi. Read `CLAUDE.md` first, then run each task with the `task` skill, and use the `exercise` skill for anything in `data/exercises/`.

## Your tasks

Phase 3, tasks 3.0 to 3.8. Phase 3 does not start until Jessica has locked the exercise list after task 0.4.

## Your folders

`src/scorer/` and `data/exercises/`. Everything else is read-only for you. Build and test the scorer in a standalone page first; joining it to the session screen is the last step of task 3.1 and uses the scorer interface that screen defines.

## What you start from

`../rehab-vision` (a folder beside this repository on Jessica's machine, not part of it) is the knee-scorer prototype: plain JavaScript, `@mediapipe/tasks-vision`, the full pose model. Read its `PLAN.md` and `src/`. Reuse its ideas: the frame source, the strictly increasing timestamps, smoothing, the rep state machine, the discard of low-visibility reps, and tests that feed synthetic frames. Rewrite the code in TypeScript; do not copy the knee-specific measures or config. Do not change that folder.

## How you work

- The pose model measures shoulders and arms. The Face Landmarker measures head turn, tilt and nod. Only the model the current exercise needs runs. Task 3.0 measures the frame rate of each on Jessica's laptop before anything is built on it.
- Model files and the wasm files are served as static files with a versioned name.
- Everything after the model is a pure function over `{ t, landmarks }`, tested with synthetic frames and with recorded clips, with nobody at the camera.
- Shrugging is judged against the person's own baseline, captured in the starting position. Counting starts only when the starting position is seen, and no rep is counted during a turn.
- One cue at a time, chosen by the priority in the exercise file. The cue is a template, never a model call.
- A rep's result carries its id, the raw measurements, the verdict and the threshold version. No image leaves the browser. Joint positions for a flagged rep are sent only when the member has opted in.
- Store the frame rate with the session, so a poor measurement can be told from a poor rep.
- A task is done when its "done when" has been shown. Where that needs a person at the camera, say so, describe exactly what Jessica should do and see, and leave the status "partly done" until she has.

Work in the worktree `.claude/worktrees/scorer`, on the branch `lane/scorer`. The commit hook refuses files outside your folders; when it does, report it instead of working around it. You never merge or push. Thresholds are starting values; record in the build log how each was chosen.
