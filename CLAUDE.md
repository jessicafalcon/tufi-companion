# Tufi

Tufi is a layer of Mo, Alan's assistant, that turns an ache into a short exercise routine, finds the member's best moment for it from their calendar and their watch's sleep data, sends them a message at that moment, and uses the camera to confirm the session was done properly. The circle (someone joining the session) is built and hidden behind a flag since 27 Nov (D-053). This repository holds the demo build for AI Health Hack #2 on Saturday 28 November 2026. Jessica builds alone, supervising coding agents.

Read these before any task, in this order:

1. `docs/brief.md`: what is built, why, and the numbered tasks with their "done when".
2. `docs/contract.md`: states, events, tables, API routes and facts schemas (written in task 0.2).
3. `docs/decisions.md`: every decision so far. A choice already made there is not reopened.
4. `docs/wearable-preprocessing.md`: how the wearable data was explored, cleaned and turned into low-energy hours, and how to run each step again.

## Design rules

- Fixed rules decide every step. A model only writes sentences that interpret data the rules have already produced.
- The build is split into phases of small tasks, and the product can be demonstrated from the end of phase 2.
- The app deploys to Qovery as one container, and every model call goes through one wrapper so the provider can change to AWS Bedrock later.

## Stack

One Next.js app (App Router, TypeScript) on Node 26 with npm. Postgres through Drizzle, with SQL migrations run by a separate command. zod for every schema. Tailwind, with styling tokens in one file and no visual theme. Vitest for rules, Playwright for the five-beat demo test. MediaPipe pose and face models in the browser. English only.

## Next.js is newer than you think

This is Next.js 16. Its APIs and defaults differ from older versions, and from what a model remembers. Before writing any Next.js code, read the relevant guide in `node_modules/next/dist/docs/`. `AGENTS.md` carries the same note and is rewritten by `next dev`; leave it in place.

## Commands

All of these exist. `npm run demo:beats` runs the five beats through the routes without a browser, and `npm run replay:berries` prints what each session would earn under the current berry values. Do not run `npm run check` while a dev server is running: it has twice sent the dev server into a reload loop (stop it, delete `.next/dev`, start again).

| Command | Does |
| --- | --- |
| `npm run dev:up` | Builds the image, starts Postgres, runs the migrations, then starts the app, all in Docker. The app is at `http://localhost:3000`, the database at `localhost:54329` |
| `npm run dev:down` | Stops them |
| `npm run dev` | The app alone with hot reload, against the database from `dev:up` |
| `npm run db:generate` | Writes a new SQL migration file from `src/db/schema.ts` |
| `npm run migrate` | Runs migrations (a separate command, never at app start) |
| `npm run seed:demo` | Resets the database to the seeded start of the demo |
| `npm test` | Unit tests for the rules |
| `npm run test:demo` | Browser test of the five beats, from a clean database |
| `npm run check` | Typecheck, lint and unit tests. Runs before every commit |
| `npm run tunnel` | Opens a Cloudflare quick tunnel to the local app |
| `python3 -I scripts/wearable/preprocess.py <dataset folder> <user>` | Rebuilds `data/fixtures/wearable.json` from the Thryve dataset. The file is git-ignored and never committed; the same input gives the same file |

The demo runs with these settings (D-053 to D-057); every one is listed in `.env.example`:

`SLOT_PICK=energy WEARABLE_DRIVER=fixture CIRCLE_ENABLED=false NUDGE_DRIVER=whatsapp` (or `NUDGE_DRIVER=page` to show the message in the app only). With none of them set, the app behaves as before 27 Nov: the slot is "now", no wearable is read, the circle is shown, and there is no nudge. The browser demo test runs that way.

## Folders and owners

Each builder agent works in its own git worktree and edits only its own folders.

| Folder | Holds | Owner |
| --- | --- | --- |
| `src/contract/` | zod schemas and types from the contract | Main session. Read-only for builders |
| `src/domain/` | Rules as pure functions: transitions, slot, berries, totals, physician log | `backend-builder` |
| `src/db/` | Drizzle schema, migrations, event store, read models | `backend-builder` |
| `src/app/api/` | API routes | `backend-builder` |
| `src/model/` | Model wrapper, providers, output check, templates | `backend-builder` |
| `src/app/` (except `api/`), `src/components/` | Screens and components | `screen-builder` |
| `src/scorer/` | Pose and face models, detectors, rep pipeline | `scorer-builder` |
| `data/exercises/` | One file per exercise: checkpoints, thresholds, cues, sources | `scorer-builder` |
| `public/models/` | The pose and face model files, with versioned names | `scorer-builder` |
| `data/exercise-database.json` | Ache to exercises, with a source per exercise | `exercise-researcher` |
| `data/` (the rest) | Berry values, calendar fixture, seed data | `backend-builder` |
| `tests/e2e/` | The demo test | Main session |
| `docs/`, `scripts/`, `.claude/` | Documents, check scripts, skills and agents | Main session |

## Hard rules

- Rules are pure functions with unit tests. They take data and a clock, and never read the time or the database themselves.
- Events are append-only. Nothing edits or deletes an event. Totals, berries and statuses are computed from events.
- No model call outside `src/model/`. Every call takes a typed facts object, is checked against it, has a template fallback, and is logged.
- No image or video leaves the browser. The server receives rep results, and joint positions for a flagged rep only when the member has opted in.
- The circle's read model has no health field, and a test proves it. Messages to the circle are fixed text.
- Exercises, thresholds, cues and berry values are data files with a version. They are never constants in code.
- Each cue is in our own words with its source named. No copied text.
- No new dependency without a decision entry.
- Never read or commit `.env`. Every variable is listed in `.env.example`.
- The wearable dataset stays out of the repository: its licence forbids passing it on. Nothing built from it is committed: `data/fixtures/wearable.json` is git-ignored. Tests use made-up nights.
- The nudge is a fixed text with no health content. The member's phone number is read from the environment when a message is sent, and is never stored, logged or returned.

## Documentation duty

- **Every step.** A task is not done until it has an entry in `docs/build-log.md`, in the same commit as the code.
- **Every decision.** Any choice the brief, the contract or the decisions file does not cover gets an entry in `docs/decisions.md` before the code is written. Use the `decision` skill.
- **One commit per task.** The message starts with the task number, for example `[1.3] Slot rule with calendar fixture`. Other commits start with `[docs]`, `[chore]` or `[fix]`. The commit hooks enforce this and run `scripts/check.sh`.

## Guards

These are checks that fail, so no agent has to remember them. When one refuses, fix the cause. Never work around it.

After cloning, run once: `git config core.hooksPath scripts/hooks`

| Guard | Refuses | Where |
| --- | --- | --- |
| Commit message | A commit without a `[tag]`, or a task commit without its build-log entry | `scripts/hooks/commit-msg` |
| Secrets | A `.env` file, or an added line that looks like a key or token | `scripts/hooks/pre-commit` |
| Append-only | Changing or removing existing lines of `docs/decisions.md` or `docs/build-log.md`, or editing a committed migration | `scripts/hooks/pre-commit` |
| Folder ownership | A lane branch (`lane/backend`, `lane/screens`, `lane/scorer`, `lane/research`) committing outside its folders, which includes the contract. Any branch that is not `main` or a known lane | `scripts/hooks/pre-commit` |
| Dependencies | A new package without a decision entry in the same commit | `scripts/hooks/pre-commit` |
| Architecture lint | A model call outside `src/model/`; the clock or the database read inside `src/domain/`; a network call from `src/scorer/` | `npm run check` (lint rules, written in task 0.3) |
| Commands | `git commit --no-verify`, `git reset --hard`, `git clean`, a forced push, changing the hooks path, and any command that names `.env` | `scripts/claude-hooks/guard-bash.mjs`, before the command runs |

`git push` is not blocked, but it asks Jessica every time.

## Done means

The task's "done when" from the brief has been shown by a command whose output is pasted in the build log, and `scripts/check.sh` passes. "It should work" is not done. If the "done when" could not be shown, the build log says so and the task stays open.

## Stop and ask Jessica

- Any change to `docs/contract.md` (use the `contract-change` skill).
- Any change to the exercise list, a threshold's meaning or a cue's wording.
- Anything shown or sent to the circle, and any message sent to the member's phone.
- Anything that would send member data outside the app.
- Pushing to a remote, or deploying.

## Skills and agents

Skills in `.claude/skills/`: `task`, `decision`, `demo`, `exercise`, `contract-change`, `merge-lane`.

Agents in `.claude/agents/`: `backend-builder`, `screen-builder`, `scorer-builder`, `exercise-researcher`, `task-verifier`. At most three builders run at once. `task-verifier` runs after every task and does not fix what it finds.

The main session starts and merges lanes with the `merge-lane` skill. Each lane has a worktree in `.claude/worktrees/<lane>` on the branch `lane/<lane>`. Builders never merge or push. Before a lane is merged it gets `/code-review`, and the whole diff gets `/security-review` once before the practice deployment (task 5.1).
