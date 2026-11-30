# Tufi

> **Your calendar already knows when you have ten minutes. Tufi spots them before the ache comes back.**

<p align="center"><img src="public/brand/tufi.png" alt="Tufi" width="160"></p>

Tufi is the layer of Mo that gets you to do your exercises: it finds the moment, guides and corrects you, and logs your progress. It reads your calendar's free and busy times, uses your watch's sleep to set aside the hours when you usually have no energy, and sends you one message when a free slot with energy comes up. When you start, the camera counts only the reps done with good form, and the session becomes proof for you, for your physio and for your physician.

Built for **AI Health Hack #2** (28 November 2026). **Winner of the Spot It Early track.**

## Team Build

| Name | Role | LinkedIn Profile Link |
| ---- | ---- | --------------------- |
| Jessica Falcon | Built the whole product: design, rules, backend, screens and camera scorer | [linkedin.com/in/jessica-falcon-200052144](https://www.linkedin.com/in/jessica-falcon-200052144/) |
| Sofia Falcon | Product feedback, and decided which features to build | [linkedin.com/in/sofiafalcon22](https://www.linkedin.com/in/sofiafalcon22/) |
| Fabricio Jiménez Morales | Deployment on Qovery | [linkedin.com/in/fabriciojm](https://www.linkedin.com/in/fabriciojm/) |

## The Problem

Every few weeks my neck and shoulders lock up from sitting at my desk. I know the fix: a few minutes of simple exercises, done regularly, before the stiffness turns into pain. Mo knew about it too. I had reported a tight neck on Wednesday and tight shoulders on Saturday. I still didn't do the exercises.

Not because I didn't know them. Because there was never a moment. My calendar was full, and when it wasn't, I was too tired to start.

The usual answer to an early ache is to wait and see. The usual answer to "do your exercises" is a PDF and good intentions. Both leave the member to pull: open the app, find the time, remember the routine. People who are busy or tired don't pull. Alan's Q3 2026 letter says 10% of members who try Mo use it weekly. The other nine in ten are the ones an ache catches up with.

**The signal that matters most is in your calendar: the free ten minutes you didn't notice.**

## What It Does

Tufi is built around three ideas:

1. **The calendar is the opening.** Tufi reads your Google Calendar's free/busy times (never event titles) inside the hours you set for exercise. If you are free right now, the slot is now. If not, each day gets one planned slot: the first free ten minutes that are not in a low-energy hour. The week view shows busy time, low-energy hours, the suggested slot and the planned message side by side, so you see *why* that moment was chosen.

2. **Sleep is the filter.** A fixed rule turns the last 28 nights from your watch into three low-energy windows a day: until an hour after you woke, an early-afternoon dip that grows with last night's sleep debt, and the two hours before your usual bedtime. A slot outside all three is labelled **"Free and with energy"**. No model decides this. The same nights and the same calendar always give the same slot.

3. **The camera is the proof.** Pose tracking runs in the browser (MediaPipe), so no image or video leaves the device. Each exercise is a data file with checkpoints, thresholds and cues, each cue in our own words with its physio source named. The counter shows only reps that met the form. A shrug or a lifted shoulder is flagged with one cue, and the rep doesn't count. The scorecard, the berries and a physician log are all computed from the session's events.

### How a member interacts

- **An ache, once.** You tell Mo your neck is tight, and Mo gives you a short routine for it.
- **Every day.** Tufi reads your calendar and last night's sleep and plans one slot. You don't open anything.
- **At the slot.** Your phone gets one WhatsApp message with no health content: *"Tufi: you're free and with energy right now. Ten minutes?"* One tap opens Today, with one button: **Start now**.
- **Ten minutes at the camera.** Skeleton over you, a counter of good reps, one cue when something drifts. Finish, and the scorecard compares today with earlier days. Berries reward showing up and good form, and double when you opened Tufi on your own.
- **If you ever need a physician.** The log is ready, built from your sessions. You decide whether to send it.

**The demo shows one day in three minutes.** On stage: the phone buzzes with Tufi's message → the Today screen says "Free and with energy" with the week behind it → a live session at the laptop camera with one bad rep caught → scorecard, berries and a physician log ready to send. The rules are real. The earlier days and the Mo history are seeded sample data, and are labelled that way on screen.

## Tech Stack

- **Next.js 16** (App Router, TypeScript), one container. API routes and screens in the same app
- **Postgres + Drizzle**: an append-only event log. Statuses, totals and berries are computed from events, never edited
- **Google Calendar API**: free/busy only, OAuth token encrypted at rest
- **Thryve** wearable dataset: sleep nights, cleaned by a reproducible Python script (`scripts/wearable/`)
- **MediaPipe Tasks Vision**: pose and face landmarkers in the browser, model files versioned in `public/models/`
- **Claude** (Anthropic, via one wrapper that can switch to AWS Bedrock): writes Tufi's one-line sentences *from facts the rules already produced*. Every output is checked against its facts, has a template fallback, and is logged
- **WhatsApp**: Meta Cloud API by default, Twilio or CallMeBot as alternatives
- **zod** for every schema, **Vitest** for the rules (1,600+ tests), **Playwright** for the demo test

**Architecture:**
```
Calendar (Google free/busy or fixture) ─┐
Sleep (wearable nights)  → energy rule ─┼→ slot rule → planned slot → nudge (WhatsApp)
Your hours for exercise (per weekday) ──┘                 │
                                                          ▼
Mo history → routine (data/exercise-database.json) → session screen
                                                          │
          browser: MediaPipe pose → detectors → rep results (no images leave)
                                                          │
                                                          ▼
                              event log (Postgres, append-only)
                                                          │
                     scorecard · berries · physician log · reviewer page
                                                          │
                     model wrapper: facts → sentence → checked → or template
```

```
src/domain/    rules as pure functions: slot, energy, hours, berries, totals, nudge, physician log
src/db/        Drizzle schema, migrations, event store, calendar and wearable adapters
src/model/     the only place a model is called: providers, output check, templates
src/scorer/    pose pipeline, detectors, rep counter (no network calls)
src/app/       screens and API routes
data/          versioned rule files: slot, energy, berries, exercises, cues, seed
docs/          brief, contract, every decision (over 200) and the build log
design/        the design brief (HTML and PDF), the Tufi mascot and its animation
```

**Fixed rules decide every step. A model only writes a sentence about what the rules decided.**

## Special Track

- [x] **Spot It Early**

An early ache is usually already known: the member told Mo about it. What goes missing is the moment to act on it. Tufi spots that moment in the member's calendar and sleep, comes to them at that moment, and proves the routine was done. Early action, not just early detection.

## What We'd Do Next

- **A real scheduler.** Today the nudge is sent from a button on the `/demo` page, because nothing runs on a schedule in this build. The planned slot is already computed for every day of the week, so a scheduled job only has to send it.
- **Learn the member's own windows.** The three low-energy windows follow the common account of post-wake grogginess, an afternoon dip and pre-bedtime decline. Sources only partly support them (`docs/research/low-energy-windows.md`). Next: shift each window from which slots the member actually took or skipped.
- **More calendar signal.** Back-to-back meeting days are the days a neck locks up. Busy density, not just free/busy, could move the slot earlier on heavy days.
- **More exercises.** A standing Y raise is built and still being calibrated. The pull-apart's "arms behind" fault needs depth that one webcam doesn't give.
- **Real Mo and Alan integration.** The Mo history and the medical team's validation are seeded steps today. A reviewer page for the validation exists.
- **The circle.** Inviting someone to join a session (a friend sees that you showed up, never your health data) is built and hidden behind a flag.

---

## Quickstart

Needs Docker, Node 26 and npm, and network access to Google Fonts during the build.

```bash
git clone https://github.com/jessicafalcon/tufi-companion.git
cd tufi-companion
npm install

# Postgres + migrations + the app, all in Docker, at http://localhost:3000
SLOT_PICK=energy CIRCLE_ENABLED=false NUDGE_DRIVER=page npm run dev:up
```

Then open `http://localhost:3000/demo`, type the demo key `local-demo-key`, press **Reset the demo**, then **Open as Jessica**. Allow the camera on the session screen. `npm run dev:down` stops everything.

With no variables set, every external service is replaced by a local stand-in: the model replays recorded answers, the calendar is a fixture relative to today, the nudge only shows in the app. No key is needed.

```bash
npm test            # unit tests for the rules
npm run check       # typecheck, lint and unit tests
npm run test:demo   # browser test of the demo beats (resets the database)
```

### The wearable data is not in this repository

The sleep nights come from Thryve's synthetic dataset, whose licence forbids passing on anything built from it. So `data/fixtures/wearable.json` is git-ignored. Without it, Tufi reads no nights, draws no low-energy hours, and plans from the calendar alone ("Free in your calendar" instead of "Free and with energy"). It never claims energy it has no data for.

If you have access to the dataset, rebuild the fixture and run with it:

```bash
python3 -I scripts/wearable/preprocess.py <dataset folder> <user id>
WEARABLE_DRIVER=fixture SLOT_PICK=energy CIRCLE_ENABLED=false NUDGE_DRIVER=page npm run dev:up
```

Or write your own nights in the same shape (`{"version": "wearable-fixture-1", "nights": [{"day", "start", "end", "minutesAsleep"}]}`, local times without a zone). The fixture is read 52 weeks shifted, so date your nights one year back. `docs/wearable-preprocessing.md` describes every step.

### Environment variables

Every variable is listed and explained in `.env.example`. The ones that change what you see:

| Var | Why it matters | Without it |
|---|---|---|
| `SLOT_PICK=energy` | Plans slots around low-energy hours | The slot is simply the first free time |
| `WEARABLE_DRIVER=fixture` | Reads sleep from `data/fixtures/wearable.json` | No nights, no low-energy hours |
| `CALENDAR_DRIVER=google` + `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY` | Reads your real free/busy times (connect from Settings) | A sample week relative to today |
| `MODEL_PROVIDER=anthropic` + `ANTHROPIC_API_KEY` | Live sentences from Claude | Recorded sentences, or the templates |
| `NUDGE_DRIVER=whatsapp` + `WHATSAPP_PROVIDER`, `NUDGE_TO` and the provider's token | Sends the nudge to a real phone | `page`: the message shows in the app only |
| `CIRCLE_ENABLED=false` | Hides the circle, as in the demo | The circle is shown |
| `MEMBER_OPEN=true` | Opening the app signs you in as the demo member | Sign in from `/demo` |
| `SCORER_DEFAULT=standin` | Buttons instead of the camera, for testing | The camera scorer |

## The slot rule

The rule is a pure function: busy times, nights, hours and a clock in; a slot out.

| Step | Rule |
|---|---|
| **Hours** | Only inside the member's hours for exercise: weekdays 09:00 to 17:00, weekends 07:00 to 22:00 (`data/slot-rules.json`) |
| **Free** | Ten free minutes on a 5-minute grid, with no busy interval from the calendar |
| **Now** | If you open Tufi and are free now, the slot is now, always. The windows only decide whether it says "with energy" |
| **Planned** | Otherwise, and for each day's nudge: the first free slot that touches no low-energy window |
| **Low energy** | From the last 28 nights: until 60 min after last night's wake time; from 13:00 for 90 min plus last night's sleep debt (up to 90 more); from 120 min before the usual bedtime (`data/energy-rules.json`) |
| **Not enough data** | Fewer than 14 nights: no windows, and the plain calendar rule applies |

## API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/health` | Health check |
| `GET` | `/api/member/today` | The slot, its reason, the routine, the history, Tufi's sentence |
| `GET` | `/api/member/calendar` | The week: busy times, low-energy hours, suggested and planned slots |
| `POST` | `/api/member/session/start` | Starts a session (`via: 'tufi'` when opened from the nudge) |
| `POST` | `/api/member/session/sets` | Records a set's rep results from the browser |
| `POST` | `/api/member/session/finish` | Ends the session |
| `GET` | `/api/member/scorecard` | Today beside earlier days, berries and their breakdown |
| `GET` | `/api/member/physician-log` | The log built from events |
| `GET` | `/api/member/provenance` | "Where this came from": every rule and data version behind a screen |
| `POST` | `/api/member/trace-opt-in` | Opt in to sending joint positions for flagged reps |
| `GET` | `/api/calendar/google/start` | Starts Google Calendar OAuth (free/busy scope) |
| `POST` | `/api/demo/reset` | Resets to the seeded start (needs the demo key) |
| `POST` | `/api/demo/nudge` | Sends the nudge now, only if the member is free |
| `GET` | `/api/reviewer/queue` | The medical team's validation queue |

The full contract (states, events, tables, routes, facts schemas) is in `docs/contract.md`.

## Operational notes

- **Nothing on screen comes from a model alone.** Each sentence is generated from a typed facts object, checked against it (length, English only, no medical claim, no number or name that isn't in the facts), and replaced by a template if it fails. With `MODEL_PROVIDER=recorded` the demo runs offline.
- **The calendar is read on open and after a skip, never polled.** Only busy intervals are stored, never event titles.
- **The nudge is fixed text.** No health content, the phone number read from the environment at send time and never stored or logged. It is refused when the member is not free.
- **The camera stays in the browser.** The server receives rep results. Joint positions for a flagged rep are sent only if the member opted in, for the reviewer's replay.
- **Rules and content are versioned data.** Exercises, thresholds, cues, berry values and slot hours live in `data/` with a version that is stored with every result, so any number on screen can be traced back (`/provenance`).
- **Every decision is written down.** `docs/decisions.md` holds over 200 numbered decisions, `docs/build-log.md` every task with the command that proved it done. Jessica built the whole app by supervising coding agents in separate worktrees, with git hooks enforcing folder ownership and an append-only log.

## Honest limits

- **The low-energy windows are an estimate.** Nothing in the data measures tiredness, and the sources read only partly support the three windows. They are labelled as such.
- **One synthetic sleeper.** The fixture is one user from Thryve's synthetic dataset, and it is not in this public repository (see above).
- **The thresholds were set on one body.** The exercise detectors were calibrated on the builder, at one laptop camera, facing it. Other bodies, cameras and lighting will need tuning.
- **The Mo history, the earlier days and the medical validation are seeded.** The rules that use them are real.
- **No scheduler.** The nudge goes out from a button on `/demo`.
- **Single-member demo.** The demo key and `MEMBER_OPEN` let anyone with the link act as the seeded member. Hackathon prototype, not production.
- **Laptop web only.** The member's screens are designed for 1280×800.
