# Tufi: demo and build plan

Nov 26, 2026 · @Jessica

## Summary

When a member starts to feel an ache, or feels stiff after a day at a desk and wants to stretch, the usual response is to wait and see. Tufi is a layer of Mo that turns that moment into a short exercise routine, which the member can send to Alan's medical team for validation, and gets the member to do it by finding the right moment and coming to them at that moment. The calendar says when the member is free, their watch's sleep data says when they are likely to have energy, and Tufi sends a message at that time. The camera confirms the session was done properly, and progress earns berries. The demo shows one day: Nicolas's neck and shoulders are tight again from days at his desk, he missed his morning slot, and ends the day with a scorecard.

Pitch line (Jessica's words of 27 Nov, tidied; a draft): "Missing your exercises because you feel tired, unmotivated or have no time? Tufi finds your best slot, comes to you when it is time, and counts every rep done properly."

The three excuses map onto three parts: no time (the calendar), tired (the wearable), and no proof it was done (the camera). The pitch still leads with engagement: Alan's Q3 letter says 10% of members who tried Mo use it weekly ([Q3 2026 letter](https://alan.com/en/blog/discover-alan/a/alan-2026-q3-letter-to-shareholders)), and a message at the right moment gives a reason to open Mo each day.

## What changed on the afternoon of 28 Nov (D-067 to D-073)

- **Jessica presents the demo and is the member (D-067).** Nicolas left the team. Wherever this brief says Nicolas (the story, the beats, the stage notes), read Jessica: she says the opening line, does the exercises at the camera, and is the member on screen (`seed-4`). The circle's "Jessica" is now "Camille"; the circle stays hidden. Every threshold was set on her, which is no longer a limit for the stage.
- **A fourth exercise, the standing Y raise (D-068, D-069), still calibrating.** Standing, facing the camera, no equipment. Faults: lean to one side, shrug, arms not high enough, Y too wide, Y too narrow, lowering too fast; a back arch is only measured. Cues approved by Jessica, from variants of the exercise (`docs/research/standing-y-raise.md`). Its file is `data/exercises/calibrating/standing-y-raise.json` (`y-raise-2`), which the app does not read (D-324); it is tried in the scorer's harness (`node src/scorer/harness/serve.mjs`, port 3003) and joins the routine only after Jessica calibrates it and chooses the stage exercises. Not tried at a camera.
- **A reference animation of each exercise on the session screen (D-071 to D-073).** "How to do it", at the top of the right column: one clean rep looping (the scorer's `referenceMotion`, which the scorer's own judge passes), the camera's skeleton and the guide lines drawn on it. "Finish set" and "End the session" sit under the count.
- **The circle's joined text** has no pronoun (D-070).
- **Still to decide:** which exercises stay live on stage; the pull-apart's arms behind (needs depth and a cue with a source, D-050, D-321).

## What changed on the night of 27 to 28 Nov (D-053 to D-057)

Jessica received Thryve's synthetic wearable dataset and changed the product's centre from the circle to the moment. The sections below are updated where they said otherwise; where an older sentence still mentions the circle, this section is the one that holds.

- **Wearable (D-053).** A wearable adapter reads the member's nights from a fixture built from one synthetic user. A fixed rule turns them into three low-energy windows a day. Only sleep is used. `docs/wearable-preprocessing.md` records the exploration, the cleaning, the missing values and the rule, and how to run each step again. The fixture was kept out of the repository at first, because the dataset's licence forbids passing it on; since D-058 it is committed while the repository is private, and `docs/wearable-preprocessing.md` ("Deploying and publishing") says what to do on Qovery and before the repository is made public.
- **The slot (D-054).** With `SLOT_PICK=energy`, a member who opens Tufi and is free is always offered now. Energy decides each day's planned slot, the first free time outside the low-energy windows, which is when Tufi sends the nudge. The screen says "Free and with energy" when both hold.
- **The nudge (D-054, D-055).** One fixed message to the member's own phone, by WhatsApp through Twilio's sandbox, with no health content. Nothing runs on a schedule in this build, so a button on the `/demo` page sends it. It is refused when the member is not free now.
- **Starting (D-055 to D-057).** The slot card says the slot and has one button, "Start now". There is no accepting and no skipping. When the calendar shows the member busy, the card says: "Looks like you have something on right now. If you are free after all, you can still do your exercises."
- **The circle (D-053).** Hidden with `CIRCLE_ENABLED=false`, which is how the demo runs. Its code, tables and routes stay, and the browser demo test still runs with it shown.

Not settled on 28 Nov: the nudge has not been sent to a real phone; the three windows' sources were read on 28 Nov and only partly support them (`docs/research/low-energy-windows.md`); since 28 Nov the member's hours are per weekday (D-064) and the screen never mentions the missed slot (D-066); the wording added that night is a draft until Jessica has read it (listed in `docs/handoff.md`).

This doc is the clean version for building. The earlier plan, with every revision and the research behind it, stays unchanged in [Recovery companion: idea for team review](https://claude.ai/artifact/HdAEMiqifqGApqRkJJNfYz).

Status: drafted on 26 Nov from Jessica's decisions that evening, and amended on 27 Nov after a review of what was missing for the build: the stack is named, a "Build defaults" section is added, and the tasks are arranged in lanes for Friday. Every decision is recorded in `docs/decisions.md` (D-001 to D-030) and every finished task in `docs/build-log.md`. The team has not reviewed it, and nothing in it is built except the standalone knee-scorer prototype in `dev/rehab-vision`.

Three design rules run through the whole doc:

- Fixed rules decide every step. A model only writes sentences that interpret data the rules have already produced.
- The build is split into phases of small tasks, and the product can be demonstrated from the end of phase 2.
- The app deploys to Qovery as one container, and every model call goes through one wrapper so the provider can change to AWS Bedrock later.

## The demo

The demo is one continuous moment. Nicolas gets a tight neck and shoulders from desk work, again and again, and wants a short routine to stop it coming back (D-040). The neck was reported on Wednesday and the shoulders today, and both are already in his Mo history. He missed the morning slot Tufi proposed, and the pitch starts when Tufi's message reaches his phone: he is free now. There is no jump in time. (Until 27 Nov the circle was at the centre of the demo; it is hidden since D-053.)

Opening line (draft, reworded on 27 Nov for the new reason, D-043; "eleven" since D-065): "Every few weeks my neck and shoulders lock up from sitting at my desk. Mo knew, and Tufi gave me a short routine at eleven this morning. I missed it. One in ten people who try Mo come back every week, and I was about to be one of the other nine."

Naming: Tufi is the one that speaks and acts on every demo screen. Mo is named only as the source of the member's history and in the engagement figure.

| Beat | On stage | On screen | What runs behind |
| --- | --- | --- | --- |
The beats below are the main session's redraft of 28 Nov for the demo without the circle (D-053 to D-057). Jessica has not reviewed the stage words.

| Beat | On stage | On screen | What runs behind |
| --- | --- | --- | --- |
| 1. The missed slot | Nicolas says the opening line | A "From your Mo history" card: tight neck reported Wednesday, tight shoulders reported today. Since D-066 nothing on screen mentions the missed morning slot. The routine, marked "Validated by Alan's medical team" | Rule: the history entries select the routine. The history is sample data |
| 2. The nudge | His phone buzzes. "Tufi did not wait for me to open the app." | The message, on the phone and as a small note at the top of the screen: "Tufi: you're free and with energy right now. Ten minutes?" (D-066). Tufi's headline: "Now it is a good moment! Let's start. You are available and have energy!" The slot card says he is free now, "Free and with energy", with one button, "Start now". The week shows busy times, low-energy hours and each day's planned nudge | Rule: the calendar gives the free times, and a fixed rule over his nights gives the low-energy hours. Fixed message with no health content, sent by WhatsApp. The model writes Tufi's sentence. The nights are sample data |
| 3. The session | Nicolas taps "Start now", does the routine and does one rep wrong | Camera view with the skeleton drawn over him, a counter of the reps that met the form, the deviating joint highlighted and one cue | Thresholds checked in the browser. The cue comes from the cue library |
| 4. The proof | "Tufi now knows I did it, and how well." | Per exercise: reps detected, reps that met the form, and the programme's target | Counts from the session log |
| 5. Berries and the close | Nicolas compares today with earlier days, says the earlier days are sample data, and gives the closing line | Today beside earlier days, and the berries earned. Below them, a card: "Log for a physician: ready", with a send button that Nicolas does not tap | Berry rule stored as data. The model writes two sentences comparing today with earlier days. The physician log is built from the events by fixed rules |

Closing line (draft, reworded by the main session for D-053; Jessica has not reviewed it): "Every session is a reason to open Mo, and Tufi comes to me at the moment I can do it. If I ever need a physician, the log is ready, and I decide whether to send it."

Stage notes:

- **Three exercises are built, and which stay live is decided after trying them.** With all three live, 18 reps take about a minute. The pitch is three minutes (D-022), so one or two will probably stay live.
- **No turn.** All three exercises are done facing the camera. Between exercises the screen shows the next one, and counting starts only when its starting position is seen.
- **The circle is hidden (D-053).** The demo runs with `CIRCLE_ENABLED=false`. With it shown, three people are in the circle, all three are asked after Nicolas agrees, and one accepts (D-038).
- **The nudge is sent by a button** on the `/demo` page, pressed by a teammate, because nothing runs on a schedule in this build. It is sent only while the calendar shows Nicolas free. The phone must have joined Twilio's WhatsApp sandbox and written to it within 24 hours. If WhatsApp does not take the message, it still shows at the top of the screen.
- **Reset after 11:10** (D-065: with the stage calendar the missed slot is 11:00). An earlier reset seeds no missed slot, and the nudge then has the everyday text.
- **Between 13:00 and 15:21 on 28 Nov** the fixture's nights give a low-energy window: the slot is still now, without "Free and with energy", and the nudge leaves those words out.
- **Earlier days are sample data**, labelled on screen and said aloud. Today's numbers are measured live.
- **Fallback:** a recording of each exercise with a correction.

Validation by Alan's medical team:

- **On the routine card:** "Personalised routine based on your Mo history. Review the exercises below and send them to Alan's medical team for validation."
- **In the story:** Nicolas reviewed and sent the routine this morning, when Tufi first proposed it. By the second slot the card reads "Validated by Alan's medical team", with the time.
- **On stage:** the validation is a seeded step, and Nicolas says so. A reviewer page exists and can be shown if a juror asks.
- **The rule:** validation is requested only when the member taps send. A routine that was not sent can still be done, and its card reads "Not reviewed".

## The three exercises

**Locked by Jessica on 27 Nov (D-040).** The exercises are chosen for faults a room can see (D-039), and Nicolas's reason for using Tufi is recurring tightness from desk work. All three are done on a chair, facing the camera, two of them with one elastic band. The squat is left out because the previous edition's winning demo used one. The chin tuck of the 26 Nov list is dropped: its fault is the hardest to see and to measure.

| Exercise | Reps | Mistakes to detect | What the camera measures | Support for the cue |
| --- | --- | --- | --- | --- |
| Lateral raise with a band | 6 | Shrugging; lifting above shoulder height; lowering too fast | Shoulder-to-ear distance, wrist height against the shoulder, tempo | Shrugging and lowering slowly: [The Prehab Guys](https://library.theprehabguys.com/vimeo-video/isometric-lateral-raise-band/). Above shoulder height: partly, three sources give shoulder level as the target and none calls higher a mistake. "Swinging" is dropped, no source was found |
| Band pull-apart | 6 | Shrugging; rushing | Shoulder-to-ear distance, wrist separation, tempo | Weak. No physio page among those read lists it. Shrugging is only in a question section of [Physitrack](https://www.physitrack.com/en-ie/exercise-library/how-to-perform-the-band-pull-aparts), and rushing only in [EliteFTS](https://elitefts.com/blogs/training/band-pull-aparts-dos-and-donts), a strength-training blog |
| Side tilt, ear towards shoulder | 3 each side | The opposite shoulder lifting; rushing the hold | Shoulder-to-ear distance on the opposite side, head tilt, hold time | The Chartered Society of Physiotherapy's neck video page names the shoulder lifting, and Arthritis UK lists the exercise. Details in `docs/research/0.4-exercise-list.md` |

What the research found, and what was decided against it: the physio pages list gentler exercises for a new ache (head turn, side tilt, unloaded arm raise), with 3 to 5 slow reps and a hold. Jessica chose visible faults instead and changed the reason to fit. The band pull-apart is the weakest of the three on sources, which is a likely question from a medical juror.

How the scorer is organised:

- **Exercises are data.** Each exercise is one file listing its checkpoints, thresholds, margins and cues, with the source of each cue. The [Sports Reflector exercise library](https://sportsreflector.com/exercises) describes exercises the same way, as named checkpoints.
- **Detectors are shared.** Shrugging and tempo serve both shoulder exercises, so the third exercise adds little code.
- **Build order:** lateral raise first, because shrugging is the fault the room sees most easily and its detector serves all three. Then the band pull-apart, then the side tilt.
- **One cue at a time**, in our own words, with the source named. No copied text and no embedded videos.
- **Two models.** MediaPipe's pose model measures shoulders and arms, and serves the two band exercises alone. For the side tilt, the shoulder is read by the pose model and the head tilt either by the Face Landmarker or by the line between the ears in the pose model. Task 3.0 measures both and picks one (D-023).
- **The video stays in the browser.** The server receives the result of each rep. It also receives the joint positions for a flagged rep, only when the member has opted in to keeping traces. No image is sent.

Limits: the mistakes come from general exercise guides and search results, and the source pages have not been read in full. No physio has reviewed the cues. Each cue is checked against its source during task 3.2. The exercise list itself is checked in task 0.4: public physio guidance for a new neck ache starts with gentle head turns, side tilts and nods, so one or two of the exercises above may be swapped for those.

## Berries

Tufi gives berries the way Alan Play does, so a session behaves like one of Play's daily challenges. The rules below follow [Alan Play's rules of play](https://alaninsurance.notion.site/Alan-Play-Rules-of-Play-EN-afc71e2dad8b47b2bf19af2cfff6ba3b), read in full on 26 Nov. Berries still count reps that met the form, so a correction is worth acting on.

How Alan Play gives berries today:

| Alan Play rule | Value |
| --- | --- |
| Daily challenge (walking, meditation, breathing, digital detox, fitness) | 10 to 100 berries a day |
| Steps | 25 berries per 2,500 steps, up to 100 at 10,000 |
| Other physical activity | Duration multiplied by intensity |
| Stopping a detox session early | No berries for that session; berries already earned are kept |
| Daily boost from a teammate | +10% berries for 24 hours |
| Challenges per day | Limited, one at first |
| Streak | One challenge a day; a 7-day streak doubles Monday's challenge |
| Exchange rate | 15,000 berries for a €5 voucher |

Tufi's rule, on the same scale:

| Event | Berries | Matches in Alan Play |
| --- | --- | --- |
| Showed up (at least one rep detected) | 10 | The minimum for a daily challenge |
| Reps that met the form | Up to 70: the reps that met the form, up to the target, divided by the routine’s target. Bad attempts never reduce this reward (D-249) | Reward grows with the activity done |
| Finished every set in the programme (the reps that met the form reached the target) | 20 | Completing the challenge |
| Someone from the circle joined | +10% on the session | The daily boost from a teammate |
| Opened the app yourself, not through Tufi's message | 2× the session | A bonus for coming back on your own |
| Missed day | 0 | Nothing is taken away |

Rules:

- **Capped at 100 a session before the boost**, the same ceiling as a daily challenge. Reps beyond the target earn nothing, so nobody is paid to do more than the programme asks.
- **One rewarded session a day**, like Play's limit on challenges. Further sessions are for the member's health only.
- **Doing less earns less.** A short session still earns the 10 for showing up.
- **A missed day earns zero** and nothing is taken away.
- **A session counts as the day's challenge for the Play streak.** Tufi does not keep a streak of its own.
- **The values are stored as data** and are starting points to adjust.

Bad attempts never lower the reward (D-249). A session the member opens in the app themselves, at any time and even after the slot was missed, earns twice. One started from Tufi's message earns the normal reward. The member should feel they are beating the system by coming back on their own.

Worked example (D-249): 3 exercises of 6 good reps give a target of 18. Whether they take 18, 19 or 21 attempts, the session earns 10 + 70 + 20 = 100 berries through Tufi's message, and 200 when the member opened the app themselves. The circle adds 10% before the doubling: 110 and 220. Tufi's message carries `?via=tufi` in its link; how a session was opened is stored when it starts. Berries already awarded stay unchanged.

## How it works

Each session day is a fixed sequence of states stored in the database. Every change of state is written as an event, and the event table is also the action log.

1. **Slot proposed.** A rule picks a free slot from the calendar. With the energy pick (D-054) a member who is free now is offered now, and a later slot is the first free one outside the low-energy hours.
2. **Slot skipped.** The slot passes, or, with the circle shown, the member declines. A rule picks the next free slot the same day.
3. **Circle suggested** and 4. **Circle invited:** only with the circle shown. With it hidden (D-053, D-056), the member starts the session from the proposed slot, without accepting it.
5. **Session.** The browser scores each rep and sends the result. With the circle shown, a circle member can send one fixed cheer.
6. **Scored.** Counts are totalled per exercise.
7. **Berries awarded.** The berry rule runs on the totals.

Before the first session, the routine itself goes through three states: drafted from the history and the exercise database, sent by the member to Alan's medical team, and validated or changed by a reviewer. No model is involved. Validation is optional: it starts only when the member taps send, and a routine that was not sent stays marked "Not reviewed".

Where a validation request goes:

- **In our build:** the tap writes a request to a queue table in our own database. A reviewer page, standing in for the medical team's tool, lists the queue and records approve or change. We have no access to Alan's systems, and the pitch says the reviewer is simulated.
- **If Alan adopted it:** the queue sits behind a validation channel adapter. Alan could connect in either of two ways: its clinicians use the reviewer page with their own sign-in, or Alan's medical chat reads requests and posts decisions through two API routes.
- **Two layers of review.** The exercise database is reviewed once by clinicians, so every routine is built from approved exercises. The per-member validation is an extra check the member can ask for, which keeps the medical team from reviewing every routine.

The log for a physician is kept ready after every session and is sent only if the member chooses to:

- **Contents:** the routine and who validated it, the sessions done and missed, and per exercise the reps detected, the reps that met the form, the faults and how far off each was. With the member's opt-in, it links to the replay of flagged reps.
- **Built by fixed rules** from the event log, with no model involved. It states what was measured and gives no opinion on the cause.
- **The member controls it.** Sending is a tap, it is recorded as an event, and nothing is shared before that.

Where a model is used:

| Step | Decided by | Model's role |
| --- | --- | --- |
| Proposing a slot | Rule over free and busy times | Writes Tufi's sentence proposing the slot |
| Low-energy hours and the planned slot | Fixed rule over the member's nights (D-053, D-054) | None. The model is told only that energy was considered |
| The nudge | Rule: free now, and whether a morning slot passed | None. Fixed message |
| Inviting the circle | The member's tap | None. Fixed message |
| Correcting a rep | Thresholds in the browser, one fault chosen by priority, cue from the cue library | None. Template |
| Totals and berries | Counts and the berry rule | None |
| Comparing today with earlier days | The numbers for each day | Writes two sentences interpreting them |

The contract for each model call:

- **Input:** a typed facts object produced by the rules, such as today's counts and the earlier days' counts.
- **Output:** text in a fixed schema.
- **Check:** code rejects any number or name that is not in the facts.
- **Fallback:** a template writes the sentence if the call fails, is slow or is rejected.
- **Recorded mode:** saved responses replay in tests and can replay on stage.

The correction on a rep stays a template because it appears while the room is watching, and a template is instant and reviewed in advance.

Data sources behind adapters:

- **Calendar:** free and busy times only, never titles or guests. The adapter has two drivers chosen by an environment variable: a fixture file, built first and kept as the fallback, and Google Calendar, reading a calendar that Jessica seeds for the demo.
- **Watch:** removed from the build on 26 Nov, and back on 27 Nov as a wearable adapter (D-053), after Thryve gave the hackathon a synthetic dataset. It reads the member's nights only, from a fixture, and serves one purpose: with `SLOT_PICK=energy` the slot rule prefers a free slot outside the member's low-energy hours, and the screen says "Free and with energy". `docs/wearable-preprocessing.md` records how the data was explored, cleaned and turned into those hours. The circle can be hidden with `CIRCLE_ENABLED=false` (D-053).

## Stack

The stack is one TypeScript web app in one container with a Postgres database, which is the form Qovery deploys.

| Part | Choice | Reason |
| --- | --- | --- |
| App | One Next.js app (App Router, TypeScript, Node 26, npm) serving the screens and the API | One language and one container |
| Screens | Responsive web in English, styled with Tailwind from one tokens file. The member's screen runs on the laptop, the circle member's page in a phone browser | The circle member joins from a link with nothing to install |
| Database | Postgres through Drizzle, with SQL migration files | Runs locally, on Qovery and on AWS. The tables are TypeScript, and the build needs no generate step (D-025) |
| Schemas | zod, for the contract, the API payloads and the facts objects | One definition checked at every boundary |
| Workflow | A transition table in code. Events are append-only in Postgres and are the single source of truth | Deterministic and testable without a workflow engine or agent framework |
| Camera scoring | MediaPipe pose and face models in the browser, rewritten in TypeScript from knee-scorer, with thresholds as data | No server GPU, and the video stays on the device |
| Live updates | Polling every second | Keeps the juror's phone and the mirrored frame in sync, and behaves predictably behind a hosting proxy |
| Model calls | One wrapper with the provider chosen by an environment variable | The provider can change without touching the workflow |
| Sign-in | Seeded demo accounts, and a link token for the circle member | No outside sign-in service to configure on the day |
| Tests | Vitest unit tests for the rules, and a Playwright browser test that runs the five beats | The browser test is the demo test |

Not used: Supabase (D-024). Lovable is used only to design the look of two or three screens if time is left, and the styling is copied in (D-026).

Data design:

- **The event log is the source of truth.** Events are never edited. Totals, berries and statuses are computed from them, so everything on screen can be recomputed by replaying the log, for example after a berry value changes.
- **Every number can be traced.** A "where this came from" view shows the events, the rule and the rule version behind a number. For a model sentence it shows the facts object and the check result.
- **Raw measurements are kept per rep:** the angle and duration, the verdict, and the threshold version used. A changed threshold re-judges past reps.
- **Each rep has an id**, so a repeated request cannot count twice.
- **Every model call is logged:** provider, model, facts, output and check result. The same facts can be replayed through another provider and compared.
- **The circle reads from its own projection** with no health columns, and a test proves it.

Left out on purpose: pipelines, a warehouse, streaming and a vector database. The data is a few hundred rows.

The model wrapper:

- **One interface:** `interpret(task, facts)` returns checked text. The workflow never calls a provider directly.
- **Three providers:** Anthropic for the pre-build, Bedrock for when AWS access arrives, and recorded for tests and the stage fallback.
- **Settings outside the code:** provider, model name and keys are environment variables.

Designed for Qovery:

- One Dockerfile, and a local setup that starts the app and the database together.
- All configuration in environment variables, including the database address and the port.
- A health endpoint. Migrations are a separate command, so on Qovery they run as a lifecycle job at deploy and several instances can start together.
- No state in the container, so it can restart or scale without losing a session.

To confirm in the trial build and the practice deployment: the camera works over HTTPS at the deployed address, and the Bedrock provider only needs credentials and a model name to switch on.

### At scale

The pose model runs in the member's browser, so the server never receives video and needs no GPU. Each member brings their own compute, and the backend only stores small rep results.

Built before Saturday:

- **Migrations as a lifecycle job** ([Qovery lifecycle jobs](https://www.qovery.com/docs/configuration/lifecycle-job)), so several instances can start at once.
- **One request per set.** Rep results are sent as a batch, and rep ids make a retry safe.
- **The pose model as a cached static file** with a versioned name. The browser downloads it once, and it can move to a CDN later.

Designed for, and not built:

- **Autoscaling on CPU.** The container holds no state, so this is a Qovery setting with a minimum and maximum number of instances ([Qovery autoscaling](https://www.qovery.com/docs/getting-started/guides/advanced-tutorials/hpa-vs-keda-autoscaling)).
- **Model calls off the request path.** A background worker writes the comparison sentence once per session and stores it, and the template shows until it arrives. The worker can scale on queue depth.
- **Less polling.** Per-second polling is fine for the demo. At scale it runs only while a session is live, then moves to a push channel.
- **Scheduled work as a cron job.** Slot proposals and reminders run outside the web app ([Qovery cron jobs](https://www.qovery.com/docs/configuration/cronjob)).
- **Slow devices.** The scorer picks a lighter pose model and a lower frame rate on a slow phone, and stores the frame rate with the session so a poor measurement can be told from a poor rep.
- **Thresholds as versioned data**, so the medical team can change one for everyone without a release.

Movement traces for a physio, designed for and not built beyond task 3.8:

- **What is kept:** the skeleton trace of each detected rep, meaning joint positions per frame. Video and images are never stored.
- **Why:** if the member later sees a physio, the physio can replay how they moved, see posture change over the weeks, and see what was already tried.
- **Opt-in and shared on request.** The member chooses to keep traces and can delete them. A physio gets access only when the member agrees to share.
- **Where:** encrypted object storage on AWS with a retention period, and only a pointer in the database. AWS holds the French HDS certification for hosting health data, including the Paris region ([AWS HDS](https://aws.amazon.com/compliance/hds/)).
- **Limit:** a certified host covers hosting only. Consent, a stated purpose, retention and access rules are still the product's job, and this needs legal review.

## Build defaults

The brief left these undefined. They were proposed on 27 Nov and approved as a set (D-030). Jessica has not reviewed each value, and any of them can be changed by a new decision entry. Values that are parameters are stored as data.

Demo operation:

- **Reset.** `npm run seed:demo` returns the database to the seeded start. It is run after the last rehearsal, because a finished session uses up the day's rewarded session.
- **Clock.** The rules take a clock as input. The seed is relative to today in Europe/Paris: tight neck on Wednesday, tight shoulders today, the 10:00 slot missed, the routine sent and validated this morning.
- **Devices.** The camera runs on the laptop on stage. The phone layout is for the circle member's page.
- **Signing in.** A `/demo` page has three links: the member, the circle member's token link, and the reviewer.
- **Configuration.** `.env.example` lists every variable: database address, port, model provider, model name, API key, calendar driver, and the Google client id and secret. Agents never read `.env`.

Slot rule:

- **Parameters:** a slot is 10 minutes, inside the member's hours for the day: Monday to Friday 09:00 to 17:00, Saturday and Sunday 07:00 to 22:00 (D-064; 07:00 to 23:00 every day before). If the calendar shows the member free now, the slot is now (D-035).
- **Energy (D-053, D-054):** with `SLOT_PICK=energy` and a wearable, free now is still the slot. A later slot, and each day's planned slot, is the first free one outside that day's low-energy windows: until an hour after waking, from 13:00 for 90 minutes plus the sleep debt, and from two hours before the usual bedtime. The parameters are in `data/energy-rules.json`.
- **Starting (D-055 to D-057):** with the circle hidden the card has one button, "Start now", and no accepting or skipping.
- **No slot left today:** the first free slot tomorrow.
- **Skipping:** nothing runs on a schedule in this build. The seed has a 10:00 slot that was missed, and declining a slot is a tap.
- **Accepting:** the member taps to accept the slot, and Tufi then suggests asking the circle (D-034).

Circle:

- **Delivery:** there is no SMS or push. Each circle member's phone has its token link open, and the page polls.
- **Size and expiry:** three circle members, seeded, each with their own link. All three are asked, and in the demo one accepts (D-038). A token expires at the end of the day.
- **Waiting:** Nicolas sees "asked, waiting" and can start without an answer.
- **Cheer:** the same fixed message, as often as the circle member taps, at most once every 5 seconds.
- **Boost:** applies when at least one circle member joined before the session ended. A cheer is not required.

Session and scorer:

- **Sets:** one set of 6 reps per exercise. The counter shows only the reps that met the form, and a set ends when they reach the target or on a "Finish set" tap, which keeps what was done (D-051).
- **Leaving early:** the session is scored on what was done. Camera refused or body not visible shows one fixed message and the fallback recording stays available.
- **Baseline:** shrugging is judged against the person's own shoulder-to-ear distance, captured in the starting position.
- **Met the form:** a rep with no fault.
- **Fault priority:** shrug, then range, then tempo. One cue is shown, for the highest.
- **Thresholds and cue texts:** none exists yet. They are written in tasks 3.2 to 3.5, and each threshold records how it was chosen.
- **Demo test:** the button stand-in stays behind a flag, so the browser test runs with nobody at the camera. Recorded clips test the scorer separately.

Routine and validation:

- **Programme:** the exercise database gives sets, reps and frequency per exercise, and the routine's target is their sum. For the demo: 3 exercises of 6 reps, once a day.
- **A reviewer's change:** the reviewer can remove an exercise or lower its reps, with a note. The member's card then reads "Changed by Alan's medical team" with the note.

Berries:

- **Rounding:** to the nearest whole berry at each step. 18 good reps toward a target of 18 gives 70 form berries, regardless of bad attempts (D-249).
- **Finished every set:** the reps that met the form reached the target (D-051; was: reps detected).
- **Day:** a day runs midnight to midnight in Europe/Paris.
- **Frozen once given:** berries already awarded do not change when a berry value changes. Resetting the demo starts them again (D-037).
- **Play streak:** shown as text only, since we have no access to Play.

Physician log and traces:

- **Send:** the tap writes an event and the card reads "Sent", to a simulated recipient. Nothing leaves the app.
- **Trace opt-in:** keeping the skeleton trace of flagged reps is a setting on the routine card, seeded as on for the demo. Without it, no joint positions are sent.

Model calls:

- **Limits:** a fast Claude model with a 2-second timeout. After that the template is shown.

Data, settled in the contract (task 0.2): the tables, event types, payloads and API routes; rule and threshold versions as a content hash of the data file plus a label; rep ids generated in the browser; the circle's read model as a database view; the Google token as one encrypted row.

## Build phases

Each phase ends in something that runs, and the product can be demonstrated from the end of phase 2. Later phases replace a stand-in with the real part behind the same interface. Each task is about an hour of agent work.

If time runs short, phases 0 to 3 are the core. Phase 4 is small because templates already cover every message.

Friday 27 Nov covers phases 0 to 5 (D-017). Jessica builds alone, supervising agents, with at most three builder lanes at once, each in its own git worktree (D-018). Tasks 0.1 to 0.3 come first and in order, and no lane starts before the contract (0.2) is approved.

| Lane | Tasks | Agent | Depends on |
| --- | --- | --- | --- |
| Exercise research | 0.4 | `exercise-researcher` | Nothing. Starts first, because phase 3 waits on it |
| Workflow and model layer | 1.1 to 1.10, 4.1 to 4.4 | `backend-builder` | The contract |
| Screens | 2.1 to 2.9 | `screen-builder` | The contract. Uses stubs until the workflow lands |
| Scorer | 3.0 to 3.8 | `scorer-builder` | The locked exercise list. Built in a standalone page, joined to the session screen last |
| Calendar, deployment, rehearsal | 4.5, 5.1 to 5.3 | Main session | The skeleton (0.3), then everything else |

If Friday runs out, the first tasks to move to Saturday are 4.5, 3.8 and 2.8, in that order.

Every task is run with the `task` skill, checked by `task-verifier`, logged in `docs/build-log.md` and committed on its own with its number at the start of the message (D-028).

### Phase 0: contract and skeleton

| Task | Builds | Done when |
| --- | --- | --- |
| 0.1 | Repository, `CLAUDE.md`, the decisions file and build log, the skills and agents in `.claude/`, and the commit hooks. Done on 27 Nov, except the first commit | An agent can state the conventions back from the files alone, and a task commit without a build-log entry is refused |
| 0.2 | Contract file `docs/contract.md`: states, events, tables, API routes, and the facts schema for each model call, with the "Build defaults" written in | Jessica has approved it |
| 0.3 | Next.js app, Postgres, Dockerfile, health endpoint, local start, migrations as a separate command, `.env.example`, and `npm run check` (typecheck, lint, unit tests). The lint includes the architecture rules of D-031: no model provider imported outside `src/model/`, no clock or database read inside `src/domain/`, no network call from `src/scorer/`. An install sets the hooks path | A clean machine starts the app and database with one command, `scripts/check.sh` passes, and a file that breaks each architecture rule fails the lint |
| 0.4 | Exercise database: one data file mapping each ache to the first exercises physios recommend, with a source link per exercise. Starts with neck and shoulder, from the Chartered Society of Physiotherapy, NHS and Versus Arthritis pages, read in full | Neck and shoulder each list three exercises with a source, and the three demo exercises are confirmed or swapped before phase 3 starts |

### Phase 1: workflow with no screens

| Task | Builds | Done when |
| --- | --- | --- |
| 1.1 | Database schema and migrations from the contract | Migrations run on an empty database |
| 1.2 | Transition table and append-only event log | An invalid transition is refused, and every valid one writes an event |
| 1.3 | Slot rule with a calendar fixture | A skipped slot produces the next free slot the same day |
| 1.4 | Circle invitation: link token, accept and decline | A token that has never signed in can accept |
| 1.5 | Session log: rep results in as one batch per set, each with a rep id, the raw measurements and the threshold version; totals per exercise out | Posting rep results produces the three counts (reps detected, reps that met the form, target), and posting the same rep twice counts it once |
| 1.6 | Berry rule and ledger, values as data | The worked example gives 97 (99 since berries-2, D-051), a missed day gives 0, berries already awarded stay as given after a value changes, and a replay command prints what each session would earn under the new value |
| 1.7 | Templates for every message, and seeded earlier days labelled as sample data | Every message in the five beats renders from a template, and every seeded day carries the sample-data label |
| 1.8 | Routine validation behind a channel adapter: drafted, sent on the member's tap to a queue table, validated or changed by a seeded reviewer account | Nothing is queued before the tap, an unsent routine reads "Not reviewed" and can still start, and validating a sent one writes an event |
| 1.9 | Circle projection: a separate read model with no health columns | A test shows the circle member's page cannot return a health field |
| 1.10 | Demo seed and reset command, a clock passed into the rules with the seed relative to today in Europe/Paris, and a script that runs the five beats | From a reset database the script runs the five beats end to end and passes, and resetting twice gives the same start |

### Phase 2: screens

| Task | Builds | Done when |
| --- | --- | --- |
| 2.1 | Shared layout and plain components, with no visual theme. Styling is kept in one place so the design can be done later | Every screen uses the same components |
| 2.2 | Slot screen: skipped slot, the new proposal, the suggestion to ask the circle | Tapping yes sends the invitation |
| 2.3 | Circle member's phone page with one fixed cheer button, and its mirrored frame on the main screen | A tap on the phone shows on the main screen within a second |
| 2.4 | Session screen with a stand-in scorer driven by buttons | Button presses log reps and finish a set |
| 2.5 | Scorecard: today's counts, earlier days, berries | A finished session appears without a reload |
| 2.6 | Browser demo test for the five beats | The test passes from a clean database |
| 2.7 | Routine card with the review text, the send button and the validation status, and a reviewer page with approve and change | Approving on the reviewer page changes the member's card to "Validated" without a reload |
| 2.8 | "Where this came from" view on the scorecard | Clicking the berry total shows the events and the rule version behind it |
| 2.9 | Log for a physician: a one-page view built from the events, a "ready" card on the scorecard, and a send button | The page shows today's and earlier days' numbers, tapping send writes an event, and nothing is shared before the tap |

### Phase 3: camera scorer

Tasks 3.3 to 3.5 name the exercises locked on 27 Nov (D-040).

| Task | Builds | Done when |
| --- | --- | --- |
| 3.0 | Spike: the frame rate of the pose model and of the Face Landmarker on Jessica's laptop, each alone and both together, and how steadily the face model reads head turn, tilt and nod | The measured frame rates are in the build log, and it is decided whether head exercises are done facing the camera |
| 3.1 | knee-scorer ported into the session screen, with the skeleton overlay and rep counter, and the pose model served as a cached, versioned static file | Six lateral raises are counted at the laptop camera |
| 3.2 | Exercise files and cue library, each cue checked against its source | Changing a row changes the cue on screen |
| 3.3 | Side tilt: one rep per side with a hold, the opposite shoulder lifting, and the head measure chosen in 3.0 | A rep with the shoulder lifted and a clean rep give different results on three run-throughs, on each side |
| 3.4 | Shrug and tempo detectors, and the lateral raise | A shrugged rep is flagged and a clean repeat is not |
| 3.5 | Band pull-apart, reusing the detectors | Six reps are counted and a shrugged rep is flagged |
| 3.6 | Transition between exercises: the next exercise is shown, and counting waits for its starting position | No rep is counted between exercises, for example while picking up the band |
| 3.7 | Recorded clips with known answers | The scorer's tests replay the clips with nobody at the camera |
| 3.8 | Skeleton trace for each flagged rep (joint positions per frame, no image), stored with the rep when the member has opted in, the opt-in setting on the routine card, and a stick-figure replay on the reviewer page | A flagged rep replays as a moving stick figure on the reviewer page, no image is stored, and with the opt-in off no joint positions are sent |

### Phase 4: model layer and calendar

| Task | Builds | Done when |
| --- | --- | --- |
| 4.1 | Wrapper with the Anthropic and recorded providers, and a log of every call | A test runs with no live model call |
| 4.2 | Slot sentence and the two-sentence comparison, each from its facts object | Changing the facts changes the sentence |
| 4.3 | Output check and template fallback | A response with an invented number is rejected and the template appears |
| 4.4 | Contract test that any provider must pass, and a replay command that runs logged facts through a chosen provider | The Anthropic and recorded providers pass the test, and the replay prints the outputs side by side |
| 4.5 | Google Calendar driver for the calendar adapter: sign-in with the free/busy permission only, a seeded demo calendar, the token kept server-side, and the fixture as fallback | Adding a busy event in the seeded calendar moves the proposed slot, no event title is stored or shown, and switching the variable back to the fixture still passes the demo test |

### Phase 5: deployment practice

| Task | Builds | Done when |
| --- | --- | --- |
| 5.1 | Practice deployment: the same container and Postgres run locally with Docker and exposed through a Cloudflare quick tunnel (`npm run tunnel`), done twice (D-021) | The demo test passes against the tunnel's HTTPS address, and the camera and the circle page work from a phone on mobile data. A host's build, environment variables and migration job are first seen on Qovery on Saturday |
| 5.2 | Fallback recordings of each exercise with a correction | Each recording plays from the session screen |
| 5.3 | Timed run-through of the five beats | The run fits the pitch slot, and the live exercises are chosen |

### Saturday

| Task | Builds | Done when |
| --- | --- | --- |
| S.1 | First Qovery deployment, with migrations as a lifecycle job, and the Qovery address added to the Google sign-in settings | The demo test passes at the Qovery address |
| S.2 | Bedrock provider written and switched on, if AWS access is given | It passes the contract test, and the replay compares it with Anthropic on the same facts |
| S.3 | Hooks for the announced challenges | Decided on the day |

## Open decisions and limits

Decisions still open:

- [ ] A check of the Danish trial on band lateral raises for office workers, cited in the earlier plan, before it is used in the pitch.
- [ ] Which exercises stay live on stage in a three-minute pitch, decided after trying them (task 5.3).
- [ ] Whether Tufi's berries would land in the member's real Alan Play balance. This is a question for an Alan mentor on Saturday.
- [ ] The line for the medical jurors on why the warning-sign questions are not in the demo.
- [ ] A named source for the three low-energy windows (D-053): read on 28 Nov (`docs/research/low-energy-windows.md`); the waking window is supported, the afternoon's debt extension is our estimate, the evening window is "close to bedtime", not lower energy. `energy-2` kept for the demo (D-065).
- [x] The seeded missed slot and the day's planned slot: both 11:00 with the stage calendar (D-065), and never shown to the member (D-066).
- [ ] The first WhatsApp nudge on a real phone (D-054): not yet sent.
- [ ] The stage words of the redrafted beats and the closing line, and the screen texts added on the night of 27 to 28 Nov.

Decided, and recorded in `docs/decisions.md`:

- [x] The exercise list and Nicolas's reason for using Tufi (D-039, D-040), and the contract (D-041).
- [x] The opening line, reworded for the new reason (D-043). Still a draft for Nicolas to say aloud and adjust.
- [x] The hackathon allows code built before Saturday (D-032).
- [x] The code is in a private GitHub repository shared with Nicolas (D-033).
- [x] Guards for a build by several agents: commit hooks, a command guard and architecture lint (D-031).
- [x] Berry values follow Alan Play's rules (D-010).
- [x] English only (D-020), a three-minute pitch (D-022), everything in phases 0 to 5 on Friday (D-017).
- [x] Drizzle, no Supabase, Lovable for the look only (D-024 to D-026).
- [x] MediaPipe pose and face models (D-023), and practice deployment through a tunnel (D-021).

Left out of the demo build, and kept in the earlier plan:

- The week-2 check and the offer to book a physio.
- The restart after missed days.
- The warning-sign questions before the programme starts.
- The watch's energy estimate as a number or a card on screen. Since D-053 the watch's nights choose the slot, and the screen shows only the low-energy hours and the words "Free and with energy".
- Asking the circle before the member agrees.

To ask a mentor on Saturday:

- A physio: are these cues right, and may Tufi give them?
- Can a non-member join anything in the Alan app from a link today?
- Could berries earned here count in Alan's existing berry balance?

* What hours does Alan's medical chat answer in France, and could that team validate an exercise routine? The only page found is for Belgium, where doctors answer in under 24 hours, from 9am to 9pm on weekdays ([Alan Belgium help](https://help.be.alan.com/en/articles/235214-talk-to-a-doctor-via-the-medical-chat-alan-clinic)).

- For Qovery: does everything deploy into our own AWS account, so that health data never passes through Qovery?

Limits:

- No reviewer has read this version, and its length on stage has not been timed.
- None of the three detectors exists yet. knee-scorer measures knee bend, and its pose model, overlay and rep counting are what gets reused. The studies found show neck and shoulder pain occurring together (Coggon et al., Pain 2016), without showing that one follows the other.
- The warning-sign questions were the safety step in the earlier plan. Leaving them out of the demo is worth a line in the pitch or a ready answer for the medical jurors.

## Sources

- [Alan Play rules of play](https://alaninsurance.notion.site/Alan-Play-Rules-of-Play-EN-afc71e2dad8b47b2bf19af2cfff6ba3b): berries as Alan's reward.
- [Sports Reflector exercise library](https://sportsreflector.com/exercises): checkpoints per exercise. Only the listing was read.
- [Paradigma](https://paradigma.dev/who-we-serve/yoga-pilates-studio-software-custom-ai-vision-for-connected-wellness-platforms/): correction against a template, and scorecards over time.
- Exercise cue sources are linked in the exercise table. They come from search results and the earlier plan, and are checked in task 3.2.

* [CSP neck pain](https://www.csp.org.uk/conditions/neck-pain) and [CSP shoulder pain exercises](https://www.csp.org.uk/publications/shoulder-pain-exercises): starting points for the exercise database in task 0.4. Only search results were read so far.
