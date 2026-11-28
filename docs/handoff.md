# Handoff for a new session

Written 28 Nov 2026 at about 12:00 Paris time, after the morning's restyle (D-059 to D-062), brought up to date at about 14:00 after the afternoon's calendar work (D-064 to D-066), and again at about 15:20 after the camera session's work (D-067 to D-073). The demo is today, Saturday 28 Nov, pitch around 17:00. The next session works on the UI and UX: paste the section "Prompt for the new session" into a new session started in this repository. What the night of 27 to 28 Nov changed (D-053 to D-058) is in `docs/brief.md`, "What changed on the night of 27 to 28 Nov".

## What changed in the afternoon of 28 Nov, 14:00 to 15:20 (D-067 to D-073)

- **Jessica presents and is the member (D-067, D-141).** Nicolas left the team. `seed-4`: the member is "Jessica", the circle's "Jessica" is "Camille". The reset writes the seed's names over an account it keeps (the member keeps its Google token). The stub, the check scripts and the demo test follow; test fixtures with their own "Nicolas" keep it. The circle's joined text is "You joined. <name> will see you are there." (D-070, contract change).
- **The standing Y raise (D-068, D-069, D-324 to D-328), calibrating, not in the app.** `data/exercises/calibrating/standing-y-raise.json`, `y-raise-2`: lean (over 10°), shrug (over 0.40), range (under 120°), too wide (over 40° from the torso's axis), too narrow (under 7°), lowering (under 600 ms), every line an estimate; the back arch only measured. Cues approved by Jessica; sources in `docs/research/standing-y-raise.md` and the `standing-y-raise` entry of `data/exercise-database.json` (variants of the exercise, some weak). The app reads only the top level of `data/exercises/`; moving the file up is what puts it in the app, with the routine and the seed test. The harness (`node src/scorer/harness/serve.mjs` in the scorer worktree, port 3003) has it, with a calibration run listed in the scorer lane's build-log entries. Jessica will calibrate later; not decided whether it is demoed.
- **The reference animation (D-071 to D-073).** "How to do it" at the top of the session screen's right column: one clean rep looping, from `referenceMotion` in `@/scorer` (made-up frames that the real pipeline counts as clean), drawn with the reviewer's body figure, mirrored, with the camera's nine bones and dots and the guide lines of `guidanceFor`. A still frame under reduced motion. "Finish set" and "End the session" under "Met the form" (690 px at 1280×800). Seen on the stub in screenshots, and by Jessica in the rebuilt app. Not changed: the dashed guide lines are about 1.7 times thicker than on the reviewer's page.
- **Check scripts.** The five that waited for a bare `/scorecard` or `/calendar` follow the kept `?scorer=` query; all pass against the stub.
- **The Docker app** was rebuilt at 15:08 Paris from main at 2e7ab1a with the demo's settings (`NUDGE_DRIVER=page`). Jessica reset it and ran two camera sessions at 15:10 and 15:11 (see "The camera check of 15:10" below).
- **A teammate's commit merged (D-246).** `325e622`, pushed to GitHub at 14:42 by another team member: the Anthropic provider can go through the hackathon's gateway (`HACKATHON_AI_BASE_URL` and `HACKATHON_AI_KEY` together, listed in `.env.example`). Merged into main at b7304ce with no conflict; `npm run check` passed (1435 tests). The Docker app does not have it; with `MODEL_PROVIDER=recorded` it changes nothing on stage.
- **On the arms behind in the pull-apart:** OpenCV gives no depth from one webcam. The route proposed is the depth MediaPipe already reports, measured on more labelled reps (the elbows' picture depth separated 27 Nov's nine reps, thinly); a monocular depth model is too heavy for today. The cue still needs a source Jessica accepts (D-050, D-321). Not started.

### The camera check of 15:10

Jessica said "it works". What was stored: a first session whose three sets were closed within 11 s with no rep (0 berries, the day's reward not used, D-121); a second session in which the lateral raise's set was closed after 1 min 40 s with **0 reps**, the pull-apart's 4 s later with **0 reps**, and the side tilt's with 4 clean tilts (right 41°, left 27°, right 33°, left 24°; holds 4.9 to 5.8 s; same-side lifts −0.044 to 0.004, opposite 0.009 to 0.056; the server's judgement agrees with the browser's: all met the form). 26 berries, not finished. So **not shown in stored data**: a bad rep leaving the counter, a set waiting for 6 good reps, a shrug flagged and its cue cleared, a lifted shoulder flagged, a trace on `/reviewer` or `/physician-log`, "Try again". Not known: whether the lateral raise counted nothing or "Finish set" was pressed. The first lateral raise set ran at 17 frames a second. The reps stored before the reset are saved outside the repository.

## What changed in the early afternoon of 28 Nov (D-064 to D-066)

- **Hours for exercise per weekday (D-064, contract change; D-139, D-242 to D-244).** `data/slot-rules.json` is `slot-2`: Monday to Friday 09:00 to 17:00, Saturday and Sunday 07:00 to 22:00 (`dayHours` in `src/domain/hours.ts`). The "now" slot, later slots, the planned slot, the seeded missed slot and each day's window use the day's own hours. `/calendar` draws the seven days on one shared axis with "Outside your hours" shaded; Settings shows "Your hours for exercise: Weekdays 09:00–17:00 · Weekends 07:00–22:00".
- **The stage calendar (D-065).** Tufi is connected to Jessica's own Google account (its primary calendar). The main session added the stage week there (26 events, Paris time, all busy, beside her own "hack", "conference" and "GTI"). Today: busy 07:00 to 11:00 and 21:00 to 22:00; **the missed slot and today's planned slot are 11:00**; opening the app from 15:21 to 20:50 gives a "now" slot with "Free and with energy". Planned nudges: Sun 09:00, Mon 11:00, Tue 11:30, Wed 09:15, Thu 11:00, Fri 09:15. Read back from the rebuilt app: `answeredBy: google`, 24 busy intervals.
- **No missed slot on screen, and a welcome (D-066, contract change; D-140, D-245).** Tufi's headline for a "now" slot: "Tight neck on Wednesday and tight shoulders today, Nicolas. Now it is a good moment! Let's start. You are available and have energy!" ("… You are available!" in the 13:00 to 15:21 dip). The nudge is always the everyday text. Today's card and `/calendar` no longer show the missed slot; the seed still writes it. Slot sentences stored before D-066 are never reused (`SENTENCE_VERSIONS`).
- **The low-energy windows (D-065 (2)).** `energy-2` is kept for today. `docs/research/low-energy-windows.md` holds the source reading: the waking window is supported, the afternoon dip's timing roughly and its debt extension not at all (our estimate), and the evening window is contradicted as "lower energy" (say "close to bedtime"). A rule change is proposed after the hackathon.
- **Tests.** 1513 unit tests pass (7 skipped). Both demo tests pass on `tufi_backend_test`, and now check that the missed slot is not shown and the welcome's words. They depend on the hour: no "now" slot on a weekday before 09:00 or from 16:50, or at the weekend from 21:50.
- **The Docker app** was rebuilt at 13:41 Paris from main at bcea98d with the demo's settings. Its database was not reset since. main is pushed to GitHub at f4fb351.

## What changed on the morning of 28 Nov

Jessica gave the main session a design (an export from a design tool, in `design/`, untracked and never to be committed) and had the member's screens restyled one screen at a time, each approved from screenshots before the next.

- **Restyle (D-059, D-060; the screens lane's choices D-232 to D-238).** Every member screen has a left sidebar (Daily: Today, Session; Weekly: Calendar, Scorecard; Your care: Routine, Physician log; You: Settings), a header, and a serif line in Tufi's voice. Inter and Source Serif 4 come through `next/font/google`, downloaded at build time (a build needs network access to Google Fonts). Every value is a token in `src/app/tokens.css`; `src/components/shared-components.test.tsx` still forbids styling in screens. Laptop web only (D-060): no more work at phone width.
- **Pages.** `/` is Today: the nudge, Tufi's slot sentence as a 44px serif headline, the recommended-slot card ("Free and with energy" or "Free in your calendar", "Pick another time", "Start now", "Where this came from"), three tiles (aches this week, first free slot, next lower-energy hour), the Mo history and the routine's next exercises. The week grid moved to a new `/calendar`. New `/routine` (local-only editing, see below) and `/settings`. `/session`, `/scorecard` and `/physician-log` were redesigned in place.
- **Stubs (D-059 (6)).** Anything with no route only shows "… is not built yet.": editing, reordering, adding or removing exercises on `/routine` (kept in the page, never sent, lost on reload; the session always uses the server's routine), uploading a physio sheet (the file is never read), sending local routine changes, "Download as PDF", sending the log by email, profile edits, connecting or disconnecting the wearable and the Mo history.
- **Physician log replay (D-061, contract change).** `GET /member/flagged-reps` and `GET /member/reps/[repId]/trace`: the member reads their own flagged reps' traces, only while opted in. The log reuses the reviewer's replay.
- **Opening on Today (D-062, contract change; D-137, D-239, D-240).** With `MEMBER_OPEN=true`, opening the app's link signs the visitor in as Nicolas and shows Today, with no `/demo` step: the member layout sends a visitor with no valid cookie through `GET /api/demo/open-member?next=<path>`. Off by default. `/demo` stays for the reset, the nudge and the reviewer. "Connect Google Calendar" moved from `/demo` to Settings. **While it is on, anyone with the link is Nicolas** and sees the connected calendar's busy times (never titles).
- **Kept as they were** apart from fonts and colours: `/reviewer`, `/demo`, the circle's phone page.

## Prompt for the new session

You are taking over the main session of the Tufi build (demo today, Saturday 28 Nov 2026, pitch around 17:00 Paris). Today's work is the UI and UX of the member's screens. Jessica presents the demo and is the member on screen (D-067). Read these, in this order:
- `CLAUDE.md`;
- `docs/handoff.md`, all of it;
- `docs/brief.md`: "What changed on the afternoon of 28 Nov", the demo's beats and stage notes (read Nicolas as Jessica);
- in `docs/decisions.md`: the restyle, D-059 to D-062 and the screens lane's D-232 to D-245; the session screen, D-211, D-218, D-233; the afternoon, D-064 to D-073;
- the last fifteen entries of `docs/build-log.md`.

Do not reopen a decision recorded there. Follow "How the work is run" in the handoff. Never read, name or load the environment file. The design Jessica gave on 28 Nov is in `design/`: untracked, never to be committed.

State: main is pushed to GitHub (with a teammate's gateway commit, D-246), all three lanes level with it. The Docker app runs main at 2e7ab1a with the demo's settings (`NUDGE_DRIVER=page`, `MEMBER_OPEN=true`); it was reset at about 15:10 and holds two camera sessions of Jessica's from 15:10 and 15:11. The scorer's harness may still be running on port 3003 from the scorer worktree (the Y raise, calibrating): leave it.

How the UI work is run, as in the morning's restyle:
1. **Ask Jessica first** what she wants changed, screen by screen, and in which order. Do not start from a list of your own.
2. **One screen at a time** in the screens lane (`.claude/worktrees/screens`, `screen-builder`). Every value is a token in `src/app/tokens.css`; `src/components/shared-components.test.tsx` forbids styling in screens. Laptop web only (D-060): check at 1280×800, where "Finish set" and "End the session" must stay above the fold.
3. **Screenshots for Jessica** before any merge; she approves each screen. Every new or changed word is hers to approve: list them.
4. **Before a merge:** `/code-review` of the lane, both demo tests on the test database (`DEMO_DATABASE_URL=postgres://tufi:tufi@localhost:54329/tufi_backend_test npm run test:demo` and `npm run test:demo:stage`), and the build-log entry.
5. **The stage:** the Docker app does not follow main. A change reaches it only when Jessica runs the demo's command again (give it to her with `!`) and then resets on `/demo` after 15:21. Agree with her a time after which nothing more is merged before the pitch.

Do not touch: `src/scorer/`, `data/exercises/`, the contract, the backend's folders, the `tufi` database, `seed:demo`, `test:demo` against port 3000, `dev:up`, `dev:down`. Anything that needs them goes back to Jessica.

Known on the screens, for Jessica to choose from (not a plan): the dashed guide lines in the "How to do it" figure are about 1.7 times thicker than on the reviewer's page; the drafts listed under "What Jessica needs to do", "Words to read"; the stub's exercises have ids of their own, mapped for the animation in `src/app/(member)/session/referenceSource.ts` (marked STUB).

## How the work is run

- **Who works where.** Jessica builds alone and supervises. Her other session works in this same checkout, on main. So: before a merge, check `git status` on main and wait if anything is uncommitted. Commit only named paths, never `git add -A`. Builders run only in the three lane worktrees.
- **Merges.** The main session merges. The morning's merges of 28 Nov had a `/code-review` (9 findings, all fixed or decided); no `task-verifier` ran.
- **What a lane's agent is told:**
  - its worktree and its folders, and the decisions to read;
  - what "done" is;
  - what not to touch: the Docker app on port 3000, the `tufi` database, `test:demo`, `seed:demo`, `demo:beats`, `dev:up`, `dev:down`;
  - one commit per piece, each with its build-log entry;
  - to report what it ran and what it only read.

  It may run its own dev server on port 3002 (stub) or 3003 (test database).
- **Contract changes** go through the `contract-change` skill, in this order:
  1. `docs/contract.md`;
  2. `src/contract/`;
  3. a decision entry;
  4. a build-log entry;
  5. then all lanes rebase.

  A new interface can sit beside the old one so that nothing breaks before a lane builds it (D-051's `CalendarReader`).
- **Append-only documents.** `docs/decisions.md` and `docs/build-log.md` are append-only; a wrong entry is corrected by a later entry.
- **Permissions.** The permission check refuses rebuilding or resetting the Docker app unless Jessica has asked for it in her own words. When she has not, give her the command to run with `!`.

## Commands that worked

| For | Command |
| --- | --- |
| The app as Jessica uses it | `MODEL_PROVIDER=recorded CALENDAR_DRIVER=google npm run dev:up` (camera scorer is the default). Builds, migrates and restarts; it never resets the database |
| The app for the demo (D-053 to D-062) | `SLOT_PICK=energy WEARABLE_DRIVER=fixture CIRCLE_ENABLED=false NUDGE_DRIVER=whatsapp MEMBER_OPEN=true MODEL_PROVIDER=recorded CALENDAR_DRIVER=google npm run dev:up`, then the reset on `/demo`. Open `http://localhost:3000` in a fresh window: it lands on Today. `NUDGE_DRIVER=page` shows the message in the app only. The fixture is in the repository since D-058 |
| The wearable fixture | `python3 -I scripts/wearable/preprocess.py <dataset folder> <user>` writes `data/fixtures/wearable.json`; the same input gives the same file |
| The night's behaviour without touching the Docker app | Create a database (`docker exec together-db-1 psql -U tufi -d postgres -c "CREATE DATABASE tufi_verify"`), migrate it (`DATABASE_URL=postgres://tufi:tufi@localhost:54329/tufi_verify npm run migrate`), start `npx next dev -p 3013` with that `DATABASE_URL`, `DEMO_RESET_ENABLED=true DEMO_KEY=local-demo-key` and the demo's variables, then stop the server, delete `.next/dev` and drop the database |
| The image for the demo test | `MODEL_PROVIDER=recorded CALENDAR_DRIVER=fixture SCORER_DEFAULT=standin npm run dev:up` |
| The demo test against the image | `DEMO_BASE_URL=http://localhost:3000 DEMO_KEY=local-demo-key npm run test:demo` (resets the database) |
| The demo test without touching the Docker app | Start a dev server on the test database: `DATABASE_URL=postgres://tufi:tufi@localhost:54329/tufi_backend_test DEMO_RESET_ENABLED=true DEMO_KEY=local-demo-key MODEL_PROVIDER=recorded CALENDAR_DRIVER=fixture SCORER_DEFAULT=standin npx next dev -p 3005`. Then run `DEMO_BASE_URL=http://localhost:3005 DEMO_KEY=local-demo-key npm run test:demo`. Afterwards, stop the server by its port and delete `.next/dev` |
| Unit tests with the database | `TEST_DATABASE_URL=postgres://tufi:tufi@localhost:54329/tufi_backend_test npx vitest run` |
| Five beats over HTTP | `DEMO_KEY=local-demo-key npm run demo:beats -- --base http://localhost:3000 --provider anthropic` |
| A query on the app's database | `docker exec together-db-1 psql -U tufi -d tufi -At -c "…"` |
| Which code the app runs | `docker image inspect tufi-app:local --format '{{.Created}}'`, compared with `git log` |

Things that cost time:

- **The demo test resets the database as its last step.** Before running it against the Docker app, look at the day's latest event and the traces in `reps`, and ask Jessica.
- **The Docker app does not follow main.** It runs the image it was built from. A fix merged on main is not in the app until `dev:up` runs again. Tonight Jessica tested the old counter for an hour for this reason.
- **`demo:beats` without `--provider anthropic` fails two checks** when live sentences for the same facts are stored. The shared test database also holds stored sentences, which make one five-beats check fail there.
- **Stopping dev servers.** Stop yours by port (`lsof -ti :3005 | xargs kill`), not with `pkill -f "next dev"`, which reaches other sessions' servers.
- **Do not run `npm run check` while a dev server runs** (reload loop; delete `.next/dev`).
- **Shell and clock.** In zsh, a command kept in a variable is not split into words. The database container's clock can lag the laptop's by a few minutes.

## Where the build stands

| Part | State |
| --- | --- |
| Workflow, routes, seed, reset | Built. The reset is one transaction (D-119) and reads the calendar before it opens (D-128). A "now" slot does not expire (D-123). A session with no rep does not use up the day's reward (D-121) |
| Missed slot | Placed from the calendar at each reset: the first free 10 minutes from 10:00 that have passed (D-052, D-128). 10:00 with the fixture; **11:00 with the stage calendar** (D-065). Never shown to the member since D-066; still in the events |
| Reps and sets | The counter shows only reps that met the form, and a set ends at the target of good reps or on "Finish set". Every rep is stored, so "Reps detected" can exceed the target (D-051, D-218). The stand-in's "Rep with a shrug" always fails the form |
| Berries | `berries-2`: form = 70 × good reps up to the target ÷ reps attempted. "Finished" means the good reps reached the target. One shrug redone gives 106 with the circle; three redone, 99. The seeded earlier days are 53 and 61, the starting balance 114 |
| Calendar on screen | One shared time axis and "Outside your hours" since D-064 (D-242); no missed block since D-066. On `/calendar` since D-059, in the design's colours (busy grey, lower energy amber, suggested green, planned lavender), with a legend and source cards. Before D-059: "Your week" under the slot card. A sample-data label shows when the fixture answered. Read on open and after a skip, never polled (D-220, D-221). `GET /member/calendar` (D-127) |
| Google Calendar (4.5) | Connected to Jessica's primary calendar, seeded with the stage week (D-065); the rebuilt app read it (`answeredBy: google`). The callback refuses a sign-in without the free/busy permission (D-126). Not yet shown: a busy event moving the proposed slot |
| Sign-in | The `/demo` page asks for the demo key once, and the server sets a signed cookie (D-049, D-125, D-213, D-214). The local key is `local-demo-key` |
| Circle | Camille, Sofia, Fabricio (D-067). "Invitation", "Not now". Nothing from the calendar reaches the circle. Hidden with `CIRCLE_ENABLED=false` (D-053): empty lists to the member's screen, 404 on its routes; the boost is then never earned |
| Wearable and energy | Built (D-053, D-054, D-129, D-130). The rule's test reproduces the contract's worked example from the real fixture. Seen in the rebuilt app: Saturday's low-energy hours 07:00 to 08:23, 13:00 to 15:21, 22:15 to 23:00. The three windows have no named source |
| Slot with the energy pick | Hours per weekday since D-064. Built (D-054, D-131, D-133, D-134). Free now is always the slot; planned slots show in the week grid in violet, low-energy hours in amber. Never seen as a "now" slot in a running app: every check ran at night |
| Nudge | Always the everyday text since D-066. Built (D-054, D-055, D-135, D-136). Seen through the real routes with `NUDGE_DRIVER=page`: sent, shown at the top of the member's screen, and refused with 409 at night. **No WhatsApp message has been sent** |
| Slot card with the circle hidden | Built (D-055 to D-057, D-228 to D-231): the slot and one button, "Start now". A whole stand-in session from "Start now" to the scorecard was run through the real routes: 18 of 18, 100 berries, no `slot_accepted`. The busy line was seen only against the screens' stub |
| Reviewer | Named Alan. Queue, approve, change, and "Flagged reps". The replay draws a body (head, neck, torso, arms) from the eleven trace points, with the first frame faint behind it, a dashed reference line, the faulty part tinted, and a caption `<checkpoint>: <cue>` (D-219). Seen only on the stand-in's figure |
| Model layer | Live Claude works. Recordings to be made on Saturday morning |
| Exercises | `lateral-raise-2`; `pull-apart-4` (shrug, tempo under 1,500 ms); `side-tilt-2` (two shoulder lines, set from one run). Calibrating, not in the app: the standing Y raise, `y-raise-2` in `data/exercises/calibrating/` (D-068, D-324), lines all estimates, never tried at a camera |
| Cues | Shown during the rep (D-317), cleared when the next rep begins after at least 4.5 s (D-322), said by an on-device voice (D-212) |
| Session screen | Resumes after a reload (D-211). A failed scorer shows "Try again" (never provoked). "How to do it" loops a clean rep of the exercise at the top of the right column, with the camera's skeleton and the guide lines (D-071 to D-073); the set's buttons under the count. The camera in this layout: four clean side tilts stored at 15:13; the lateral raise and the pull-apart stored no rep (see "The camera check of 15:10") |
| Traces (3.8) | Built end to end. The app's database was reset; it holds no camera trace now (one older trace was saved outside the repository before the 15:10 reset). None has been seen replayed with the new figure |
| Clips (3.7), tunnel (5.1), fallback recordings (5.2), timed rehearsal (5.3) | Not started |
| Saturday: Qovery (S.1), Bedrock (S.2), challenges (S.3) | Not started |

## What Jessica needs to do

From the camera session of 28 Nov (14:00 to 15:20):

- **One lateral raise set again at the camera, with one clear shrug.** The stored data of 15:10 show no rep for the lateral raise or the pull-apart, so the counter, the set waiting for 6 good reps, the shrug's cue clearing, the trace and its replay on `/reviewer` and `/physician-log` are still not shown. Say whether the lateral raise counted nothing or "Finish set" was pressed.
- **Calibrate the standing Y raise** in the harness (port 3003) when wanted, and decide whether it is demoed.
- **Which exercises stay live on stage.**
- **The pull-apart's arms behind:** route (MediaPipe's depth on more labelled reps, no new dependency) and a cue with a source she accepts.
- **Words to read:** "How to do it" is approved (D-072); the Y raise's cues are approved (D-069).

From the afternoon of 28 Nov:

- **Reset on `/demo` shortly before the pitch, after 15:21**, then open `http://localhost:3000` in a fresh window: a "now" slot proposed in the 13:00 to 15:21 dip keeps "Free in your calendar" until the next reset.
- **Words to read:** the welcome (D-066); "Outside your hours", "Your hours for exercise", "Weekdays 09:00–17:00 · Weekends 07:00–22:00", "Every day 07:00–23:00", "Editing your hours is not built yet." (D-242, D-243).
- **The spoken opening line** still says "Tufi gave me a short routine at eleven this morning. I missed it." The screen no longer mentions the missed slot (D-066): keep or change the line.
- **"Where this came from"** under the slot still lists the missed slot's event: keep or hide.
- **The low-energy windows:** on stage, say what `docs/research/low-energy-windows.md` supports; a change of `energy-2` after the hackathon.
- **`MEMBER_OPEN`** shows the busy times of her own Google calendar (her own events included, no titles) to anyone with the app's link.


From the morning of 28 Nov:

- **The camera inside the new session layout.** Only the stand-in was seen there.
- **Words to read**, all drafts from the restyle: every new string is listed in the build-log entries of the seven rounds (D-232 to D-238). The ones most seen on stage: the tile captions on Today ("What Tufi looked at", "aches this week", "first free slot", "energy dips"); Calendar's line "Your week as Tufi sees it: busy times from your calendar, lower energy from your watch, and when Tufi plans to nudge you."; Routine's "Your neck and shoulder routine. Change what you need, then send it back for a check."; the stub notices.
- **`MEMBER_OPEN` on any shared address** (tunnel, Qovery): anyone with the link is the member (Jessica since D-067). Connect a demo Google calendar only.
- **On Qovery:** add `MEMBER_OPEN`, and the build needs network access to Google Fonts.

From the night of 27 to 28 Nov:

- **The first real WhatsApp send. Not done: she said she will do it later.** Until then it is not known whether her Twilio account can send Tufi's own text through the sandbox. Steps: fill in the six values listed in `.env.example` under "The nudge" (`NUDGE_DRIVER=whatsapp`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`, `NUDGE_TO`, and `NUDGE_LINK_URL` or leave it empty); from the phone, send "join" and the sandbox code to the sandbox number on WhatsApp (lasts three days) and write to it again within 24 hours of the pitch; rebuild with the demo's command and reset; on `/demo`, press "Send the nudge" between 07:00 and 23:00 while the calendar is free. The page says "Sent by WhatsApp" or "WhatsApp did not take it. Shown in the app only."; on a failure the app's log has the HTTP status and Twilio's error code. "Sent" means Twilio accepted the request, not that the phone received it.
- **Answered on 28 Nov (D-065):** with the stage calendar the missed slot and the planned slot are both 11:00.
- **Words to read, all drafts:** the busy line ("Looks like you have something on right now. If you are free after all, you can still do your exercises."); "Start now"; the slot sentence's ", at a time when you usually have energy"; the grid's "Lower energy (estimate from your watch, sample data)", "Lower energy", "Planned nudge", "Planned 08:30", "Suggested slot (Free and with energy)"; on `/demo`, "The nudge", "Send the nudge", "Sent by WhatsApp", "Shown in the app only", "WhatsApp did not take it. Shown in the app only.", "The nudge is switched off.", "Not sent: Nicolas is not free right now."; the redrafted beats and closing line in `docs/brief.md`; one line added to the model's slot prompt.
- **Should the nudge's note leave the screen** once the session starts? It stays for the rest of the day.
- **A named source for the three low-energy windows:** read on 28 Nov, see `docs/research/low-energy-windows.md`.
- **For the pitch:** between 13:00 and 15:21 today the slot is still now but without "Free and with energy", and the nudge and the welcome leave those words out.

From before:

1. **Try the new counter at the camera** in the rebuilt app. A bad rep does not move the counter, and the set waits for 6 good reps. She saw the old counter before the rebuild.
2. **A real camera trace on `/reviewer`** with the new figure: another browser profile, signed in as the reviewer.
3. **One camera run for the side tilt's lines** (`side-tilt-2`) and for the cue clearing on all three exercises.
4. **Task 4.5's last check:** after 15:21, a busy event for the next half hour in her Google calendar, a reset, and the proposed slot should start when it ends (before 15:21 it jumps past the dip instead). Delete the event and reset again.
5. **When the demo test may run against the Docker app.** It resets the database.
6. **Words to read:**
   - The calendar: "Your week", "Today", "Sat 28", "Busy", "Available", "Suggested slot", "Missed", and each block's label, for example "Busy 09:00 to 09:45".
   - The reviewer: the caption "shrug: Shoulders down, away from your ears." and "Figure of the rep".
   - The comparison sentence, which says "Today 18 of 18 reps met the form" when 21 were attempted.
   - From before: the two system prompts, the reviewer page's words (D-215), the `/demo` page's words, and the opening line, which says "at ten this morning" though the missed slot can now move with her calendar.
7. **Yes or no: the stricter rule for a missing checkpoint measure.** A rep lacking one checkpoint's measure would not meet the form; today it passes silently.
8. **A long random `DEMO_KEY`** for the tunnel and Qovery.
9. **Which exercises are shown on stage.** Closed by D-067: Jessica is at the demo laptop.
10. **For the pitch:** the line for medical jurors on the warning-sign questions, and whether to cite the Danish trial.

## Findings to carry forward

**Camera**

- **Frame rate.** Both models together hold 30 frames a second on Jessica's laptop. The side tilt reads the head from the face model (D-044, D-316).
- **Lateral raise.** Normal reps read 0.15 to 0.22 on the shrug measure, shrugs 0.30 to 0.45. The wrong rep on stage should be an obvious shrug.
- **Pull-apart.**
  - Unhurried reps take 1.9 to 2.4 s, fast ones 0.9 to 1.1 s.
  - Elbow depth is reported per rep and judged by nothing.
  - No source supports an "arms behind" cue (`docs/research/pull-apart-arms-behind.md`).
- **Side tilt.** On a clean tilt the opposite shoulder already reads 0.02 to 0.07 and the same side up to 0.03. The same-side gap between clean and lifted was 0.03 of a shoulder width.
- **Side-tilt targets.** Its 6 tilts are not held to 3 a side; a redone tilt can be on either side.

**Counts and berries**

- The screen counts the browser's judgement; the server's counts on the scorecard. They use the same function and file and can differ only for an empty rep (D-122) or a file changed mid-session.

**Calendar**

- **Two readings.** The week grid shows the calendar as it is when read. The slot was chosen when it was proposed, so with Google a later event can overlap the green block until a decline or a reset.
- **Hard-coded 10:00.** Since D-066 the demo tests no longer read the missed slot's time. The stub and some check scripts still seed 10:00. The demo tests run with the fixture calendar.
- **Tests and the clock.** With `slot-2` the demo tests and the stub's check scripts expect a "now" slot: they fail on a weekday before 09:00 or from 16:50, or at the weekend from 21:50. `d053-3-no-circle.mjs` fails on an older expectation ("Pick another time" carries the page's query since 9202f69).

**Live Claude**

- **Stored sentences.** A stored sentence that passed the check is reused for identical facts, whatever the provider.
- **Recording.** Recordings hold day names; record on Saturday morning with `npm run model:replay -- --provider anthropic --save` (D-046).

**Sign-in and the demo page**

- **One role per browser.** One browser holds one role.
- **The demo key** is kept in the tab's sessionStorage.
- **A reset** signs nobody out and keeps the Google token and stored sentences.
- **Behind a proxy.** Behind the tunnel and on Qovery, the cookie's `Secure` flag and the Google redirect address come from the proxy's forwarded headers; not yet seen there. The Qovery address must be registered in the Google console.

**Smaller, not built**

- A failed scorer shows "The connection dropped. Your reps are kept.", which is not true of frames that keep failing.
- No way to switch to the stand-in in the middle of a camera session.
- The server keeps a trace only when its own judgement flags the rep.
- A typo in a measure name still passes silently (see item 7 above).
- The build warns eight times of "dynamic filesystem access", so the image carries about 2.4 MB of source it does not need. Harmless today; how to remove it is in `docs/research/build-file-tracing.md`.

## Next steps the new session can take without Jessica

- **Run both demo tests after any merge**, always with `DEMO_DATABASE_URL=postgres://tufi:tufi@localhost:54329/tufi_backend_test` (without it they reset the Docker app's `tufi` database): `npm run test:demo` and `npm run test:demo:stage`. Mind the hours of `slot-2` (above).
- **The build-tracing fix** in `docs/research/build-file-tracing.md`, if Jessica wants a clean build log (ten warnings now). Backend lane.
- **Fallback recordings (5.2) and recorded clips (3.7)** need a person at the camera. The timed run-through (5.3) needs Jessica. The tunnel practice (5.1) needs a `DEMO_KEY` she sets herself, and `MEMBER_OPEN` means anyone with the tunnel's address is the member and sees her calendar's busy times.

Everything else waits on the list under "What Jessica needs to do".
