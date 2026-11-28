# Wearable data: what was explored, cleaned and calculated

27 Nov 2026 · main session, with Jessica's decisions of that evening (D-053)

This file records every step between the dataset as received and the low-energy windows the slot rule reads. Each step can be run again with a command given here, and gives the same result.

## The dataset

- **What:** `hackathon_thryve_wearable_data_1k`, synthetic wearable data for the year 2025: 1,000 users, with daily values and interval values. The data type ids follow the Thryve API. Its README says no user is a real person and the folder holds no scores.
- **Licence:** for use within the hackathon only. It may not be passed on or published, and is deleted after the hackathon. The dataset itself is never committed. The fixture built from it, one user's cleaned nights, was git-ignored at first; since 28 Nov it is committed, on Jessica's decision, while the repository is private (D-058). "Deploying and publishing" below says what that requires later.
- **Which copy:** its `README.md` has the SHA-256 `2bf75c04d7189349c6686d586713ce7b1512ebc5777be890a09a02ad4d409126`. The fixture records the SHA-256 of the two files it was built from.

## What Tufi uses it for

One thing: choosing the slot. From the member's nights, a fixed rule gives the hours of a day in which the member is likely to have less energy. The slot rule then prefers a free slot outside those hours. Nothing else reads the data: not the routine, the reps, the berries, the physician log or the circle.

## Step 1: exploration

Three read-only scripts in `scripts/wearable/` explore the dataset. Their figures are not published here: the dataset's licence forbids passing on anything built from it.

## Step 2: what was decided from the exploration

- **Sleep comes from the interval files, never from the daily sleep rows**, which contradict themselves on part of the nights.
- **Only sleep is used.** Steps and heart rate showed no relation to the next day to build on.
- **The member is one synthetic user** of the dataset, chosen by age group, device and a full year of data.

## Step 3: cleaning (the fixture)

```
python3 -I scripts/wearable/preprocess.py <dataset> <user>
```

writes `data/fixtures/wearable.json`, the file that is committed. The steps, in order:

1. Read the in-bed periods (data type 2001) and the asleep intervals (2000) from `epoch/<user>.csv`.
2. A period belongs to the day on which it ends.
3. A day's night is its longest in-bed period. Equal lengths: the one that starts first.
4. The night is kept only if it lasts 180 to 840 minutes (3 to 14 hours).
5. Minutes asleep are the asleep intervals inside the night, clipped to it, rounded to a whole minute.
6. Every day of the user's span appears once: as a night, or as a day without one, with the reason (`no_period`, `too_short`, `too_long`).

Nothing is filled in at this step.

Its run output is not published here.

## Step 4: from 2025 to today

The fixture keeps the dataset's own dates. The wearable adapter's fixture driver answers for a day with the night of the day 52 weeks earlier, so weekdays line up: Saturday 28 Nov 2026 reads the night ending Saturday 29 Nov 2025. The dataset's times have no zone and are read as Europe/Paris. The number of weeks is `fixtureShiftWeeks` in `data/energy-rules.json`. On screen the nights are sample data.

## Step 5: the energy rule (when the app runs)

A pure function in `src/domain/`, with its parameters in `data/energy-rules.json` (`energy-2`). For a day D:

| Step | Calculation | Parameter |
| --- | --- | --- |
| Baseline | The kept nights of the 28 days before D. Last night, the night of D itself, is not part of it | `baselineNights` 28 |
| Enough data | Fewer than 14 baseline nights: no windows, and the slot rule picks the first free slot | `minValidNights` 14 |
| Usual sleep | The median of the baseline's minutes asleep | |
| Usual bedtime | The median of the baseline's start times, as a clock time counted from noon | |
| Usual wake time | The median of the baseline's end times, as a clock time | |
| Last night | The night of D. **If it is missing, it is taken as the usual night:** the usual wake time and the usual minutes. It is then marked as estimated | |
| Sleep debt | Usual sleep minus last night's minutes, never below 0 | |
| Window 1, until awake | From midnight until 60 minutes after last night's wake time, so no slot is planned before the member wakes (`energy-2`, D-054; `energy-1` began at the wake time) | `wakeLowMinutes` 60 |
| Window 2, afternoon | From 13:00, for 90 minutes plus the debt, the debt counted up to 90 | `dipStart`, `dipMinutes`, `dipMaxExtraMinutes` |
| Window 3, evening | From 120 minutes before the usual bedtime until midnight. None if that start is past midnight | `eveningLowMinutesBeforeBedtime` 120 |

- **Median:** of an even count, the lower of the two middle values.
- **Missing values:** a median is taken over the nights that exist. Filling a gap with the median first would not change it, so only last night is ever filled.
- **Tomorrow:** tomorrow's last night has not happened, so it is always the estimated, usual night.

Worked through on the fixture: *(Removed from the public copy: the dataset's licence forbids passing on anything built from it.)*

## Step 6: the slot

With `SLOT_PICK=energy` (as changed by D-054):

- **The member opens Tufi and is free now:** the slot is now, always. The screen says "Free and with energy" only when now touches no low-energy window.
- **Not free now:** the first free slot that touches no low-energy window.
- **The planned slot** of each day is the first free slot of the day that touches no low-energy window. It is when Tufi sends the nudge, and the week grid shows it.

With `SLOT_PICK=now`, the default, the wearable is not read and the rule is as before.

## Why the same input gives the same slot

- The exploration and the cleaning are scripts with no randomness, no clock and no network, and the cleaning writes its keys in a fixed order.
- The energy rule and the slot rule are pure functions: nights, parameters, busy times and a time in; windows and a slot out. No model takes part.
- Every tie has a rule: the longest period, then the earliest start; the lower median.
- The rule's version (`energy-2` plus the file's hash) is stored with each proposed slot.

Three things outside these rules still change a result: the calendar (Google's answer changes; the fixture's does not), the time at which the screen is opened, and the wording of the model's sentence (fixed with the recorded provider).

## Deploying and publishing

**This public copy does not hold the fixture:** `data/fixtures/wearable.json` is git-ignored. Build it with the command in step 3 if you have the dataset, or run with `WEARABLE_DRIVER=none`.

The fixture is in the repository only while the repository is private (D-058). The dataset's licence says: hackathon use only, do not pass it on or publish it, delete it after the hackathon.

### Deploying to Qovery

Qovery builds the image from the repository, and the Dockerfile copies `data/`, so the fixture is in the image with nothing more to do. To set on Qovery:

| Variable | Value |
| --- | --- |
| `SLOT_PICK` | `energy` |
| `WEARABLE_DRIVER` | `fixture` |
| `CIRCLE_ENABLED` | `false` |
| `NUDGE_DRIVER` | `whatsapp`, or `page` to show the message in the app only |
| `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`, `NUDGE_TO` | As secrets, only with `whatsapp` |
| `NUDGE_LINK_URL` | The Qovery address of the app |

- **Check after the first deployment:** `GET /api/member/calendar`, signed in as the member, lists `lowEnergy` for today. If it does not, the fixture is not in the image or one of the first two variables is not set. A mistyped `SLOT_PICK` or `WEARABLE_DRIVER` makes every route answer 500.
- **The other variables** (database, demo key, model, Google) are in `.env.example`, and the rest of the first deployment is task S.1 of `docs/brief.md`.
- **Qovery then holds a copy of the fixture** in its build and its image registry. Delete the environment, or at least its images, when the hackathon is over.

### Before the repository is made public

Deleting the file in a new commit is not enough: it stays in the history, and a public repository publishes its history. In this order:

1. **Remove the fixture from every commit**, for example with `git filter-repo --invert-paths --path data/fixtures/wearable.json`, or start the public repository from a fresh history. A rewritten history has to be force-pushed, which this project's guard refuses to an agent: Jessica does it herself, and every other clone, Nicolas's included, is cloned again afterwards.
2. **Put the ignore line back** in `.gitignore` (`data/fixtures/wearable.json`), and restore the hard rule in `CLAUDE.md` that nothing built from the dataset is committed.
3. **Take the quoted nights out of the documents.** The worked examples in this file, in `docs/contract.md` (section 5), in `docs/decisions.md` and in `docs/build-log.md` quote a few of the synthetic user's sleep times and minutes. The two logs are append-only by this project's rule, so this needs Jessica's decision: rewrite them for the public copy, or publish without them. The dataset-wide figures of the exploration (counts and shares over 1,000 users) are statistics about the dataset, and whether they may be published is a question for Thryve.
4. **Decide what the public copy runs on:** `WEARABLE_DRIVER=none` (the slot is "now", with no low-energy hours), made-up nights written for the purpose, or a Thryve driver behind the same adapter reading a real account. The tests already use made-up nights and pass without the fixture.
5. **Check the rest of the repository** as for any publication: no key or token in any commit (the commit hook has refused them since the first commit), the local demo key `local-demo-key` is a default and not a secret in use, and the Google and Twilio values exist only in the environment.

### After the hackathon, whether or not the repository is public

Delete the dataset folder, `data/fixtures/wearable.json` in every checkout and worktree, the Docker images built with it (`docker image rm tufi-app:local` and Qovery's), and the fixture from the repository's history as in step 1.

## Limits

- **The three windows have no named source yet.** They follow the common account of a dip after waking, a dip in the early afternoon that is deeper after a short night, and a decline before bedtime. A source is to be read and named before this is said to a medical juror as more than an estimate.
- **Nothing shows the windows are right for this user:** the data has no measure of tiredness.
- **One user, synthetic.** The other 999 were explored and not cleaned.
- **Naps count as nights** only when they are the longest period ending that day and last 3 hours or more.
