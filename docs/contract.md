# Tufi contract

**Status: approved by Jessica on 27 Nov 2026 (D-041).** It changes only through the `contract-change` skill.

This file is what every lane builds against: the states, the events, the tables, the API routes, the data files and the facts each model call receives. `docs/brief.md` says what is built and why; this file says the exact shapes. Task 0.3 turns the shapes below into zod schemas in `src/contract/`, and those are then the definition.

Types are written in TypeScript notation. `Day` is a date in Europe/Paris as `YYYY-MM-DD`. `Instant` is an ISO 8601 time in UTC. Ids are UUIDs unless stated.

## 1. People

| Role | Who | Signs in by |
| --- | --- | --- |
| `member` | Nicolas, seeded | The `/demo` page asks for the demo key; the server sets a signed cookie. With `MEMBER_OPEN=true`, opening any member page without a valid cookie sets the same cookie with no key (D-062) |
| `circle` | Three circle members, seeded. In the demo one of them accepts | A link token in the address, one per person, no account |
| `reviewer` | Stands in for Alan's medical team, seeded | The same, as the reviewer |

## 2. States and transitions

A transition is valid only if it is in these tables. An invalid one is refused with `409` and writes nothing. Every valid one writes exactly one event.

### The session day (one per member per day)

| Event | From | To | Written when |
| --- | --- | --- | --- |
| `slot_proposed` | `no_slot`, `slot_skipped` | `slot_proposed` | The slot rule picks a free slot |
| `slot_skipped` | `slot_proposed` | `slot_skipped` | The member declines. The next `slot_proposed` is written in the same request |
| `slot_accepted` | `slot_proposed` | `circle_suggested` | The member accepts the slot. Tufi then offers to ask the circle |
| `circle_invited` | `circle_suggested` | `circle_invited` | The member taps yes |
| `session_started` | `slot_proposed`, `circle_suggested`, `circle_invited`, `berries_awarded` | `session_active` | The member starts, with or without the circle. From `slot_proposed` the member starts without accepting the slot (D-055): the slot stays as proposed, no `slot_accepted` is written, and the screen offers it when the proposed slot is not now. From `berries_awarded` it is a further session, unrewarded unless every earlier session of the day was scored with no rep (D-121) |
| `session_scored` | `session_active` | `scored` | The member finishes or leaves. If at least one rep was detected, `showed_up` is written in the same request |
| `berries_awarded` | `scored` | `berries_awarded` | The berry rule runs, in the same request as `session_scored` |

Two events need `session_active` and do not change the state: `set_recorded` and `cheer_sent`. `showed_up` is written by the system with `session_scored` and changes no state.

### The invitation (one per session day)

One invitation goes to every circle member at once. It has no stream of its own: its events are written to the day's stream, with the circle member who acted as the event's `actorId`, and each circle member's status is folded from them. `circle_invited` is one event that moves the day and invites all three. The boost applies when at least one of them joined before `session_scored`.

| Event | From | To |
| --- | --- | --- |
| `circle_invited` | none | `invited` |
| `circle_joined` | `invited` | `joined` |
| `circle_declined` | `invited` | `declined` |
| `circle_expired` | `invited` | `expired` (end of the day) |

### The routine

| Event | From | To |
| --- | --- | --- |
| `routine_drafted` | none | `drafted` (card reads "Not reviewed") |
| `routine_sent` | `drafted` | `sent` |
| `routine_validated` | `sent` | `validated` |
| `routine_changed` | `sent` | `changed` (the reviewer removed an exercise or lowered reps, with a note) |

A session can start in any routine state. A `changed` routine uses the reviewer's exercise list.

### Events with no state

`history_entry_recorded`, `trace_opt_in_set`, `physician_log_sent`.

`nudge_sent` (D-054) is written to the day's stream in any state and changes none.

## 3. Events

One table, append-only. The database refuses `UPDATE` and `DELETE` on it with a trigger.

```ts
type Event = {
  seq: number            // bigserial, gives the order
  id: string
  stream: 'day' | 'routine' | 'member'
  streamId: string       // day: `${memberId}:${Day}`; others: the entity's id
  type: EventType
  payload: object        // by type, below
  actor: 'member' | 'circle' | 'reviewer' | 'system' | 'seed'
  actorId: string | null
  occurredAt: Instant
  isSample: boolean      // true for seeded earlier days; shown as "sample data"
}
```

A transition reads the stream's events, checks the table in section 2 and inserts, inside one transaction that locks the stream. Payloads may gain optional fields later; they never lose or rename one.

| Type | Payload |
| --- | --- |
| `history_entry_recorded` | `{ ache: 'neck' \| 'shoulder', reportedOn: Day }` |
| `routine_drafted` | `{ routineId, exercises: RoutineExercise[], databaseVersion }` |
| `routine_sent` | `{ routineId, requestId }` |
| `routine_validated` | `{ routineId, requestId, reviewerId }` |
| `routine_changed` | `{ routineId, requestId, reviewerId, exercises: RoutineExercise[], note }` |
| `slot_proposed` | `{ start: Instant, end: Instant, ruleVersion, reason?: 'free' \| 'free_and_energy', energyRuleVersion?: string }`. The two optional fields are written only with `SLOT_PICK=energy` (D-053) |
| `slot_skipped` | `{ start: Instant, reason: 'declined' \| 'passed' }` |
| `slot_accepted` | `{ start: Instant }` |
| `circle_invited` | `{ invitationId }` |
| `circle_joined`, `circle_declined`, `circle_expired` | `{ invitationId }` |
| `cheer_sent` | `{ invitationId, sessionId }` (the sender is the event's `actorId`) |
| `session_started` | `{ sessionId, routineId, scorer: 'camera' \| 'standin', rewarded: boolean, openedByMember?: boolean }`. `openedByMember` is true unless the start came through the nudge's link (`via: 'tufi'`); absent before D-249, read as false |
| `set_recorded` | `{ sessionId, exerciseId, setIndex, repIds: string[], frameRate: number \| null }` |
| `session_scored` | `{ sessionId, reason: 'completed' \| 'ended_early' }` |
| `showed_up` | `{ sessionId }` |
| `berries_awarded` | `{ sessionId, breakdown: BerryBreakdown, ruleVersion }` |
| `nudge_sent` | `{ kind: 'daily' \| 'missed', energy: boolean, channel: 'page' \| 'whatsapp', delivered: boolean }`. No text, no phone number (D-054) |
| `trace_opt_in_set` | `{ enabled: boolean }` |
| `physician_log_sent` | `{ recipient: 'simulated' }` |

```ts
type RoutineExercise = { exerciseId: string; sets: number; reps: number }
type ExerciseTotal = { exerciseId: string; detected: number; metForm: number; target: number }
type BerryBreakdown = {
  showedUp: number; form: number; finished: number
  base: number          // capped
  boost: number         // berries added by the circle
  total: number
  rewarded: boolean     // false for a further session the same day: every number is 0
}
```

Berries are frozen once given. `berries_awarded` stores the breakdown and the rule version, and the scorecard and the balance show those stored numbers. Changing a berry value afterwards does not change berries already awarded. A replay command recomputes what each session would earn under the current rules and prints it beside what was awarded, without writing anything (task 1.6). Resetting the demo removes the day's events, so the berries start again.

`ExerciseTotal` is not stored in an event. It is computed on every read from the `reps` rows and the exercise files.

No event that the circle's view reads carries an ache, an exercise, a count or a berry number.

## 4. Tables

Statuses, totals and berries are not stored. They are computed by folding a stream's events in `src/domain/`.

| Table | Columns | Notes |
| --- | --- | --- |
| `accounts` | `id`, `role`, `first_name` | Seeded |
| `circle_links` | `id`, `member_id`, `circle_account_id`, `token_hash`, `expires_at` | The token itself is never stored |
| `events` | As in section 3 | Append-only, by trigger |
| `reps` | `id` (from the browser), `session_id`, `exercise_id`, `set_index`, `rep_index`, `duration_ms`, `measurements` (json), `browser_faults` (json), `exercise_version`, `trace` (json, null unless opted in and flagged), `received_at` | Insert-only. A repeated `id` is ignored, so a retry cannot count twice |
| `validation_requests` | `id`, `routine_id`, `status`, `requested_at`, `decided_at`, `reviewer_id`, `note` | The queue behind the validation adapter. Nothing is inserted before the member taps send |
| `model_calls` | `id`, `task`, `facts_hash`, `provider`, `model`, `facts` (json), `output`, `check_passed`, `check_reason`, `used_template`, `latency_ms`, `created_at` | Every call, including rejected ones |
| `calendar_tokens` | `id`, `member_id`, `encrypted_token` | Only for the Google driver |

One view:

- `circle_view`: per circle member, the member's first name, that circle member's own status, whether a session has started, whether it finished, whether `showed_up` exists, and the time of the last cheer. It finds today's day stream through `circle_links`, selects events of the types `circle_*`, `cheer_sent`, `session_started`, `session_scored` and `showed_up`, and reads only their type, time and `actorId`, never a payload. A circle member does not see who else was asked or who answered. It does not touch `reps`. The circle's routes read this view and nothing else. Task 1.9's test asserts that its columns contain no health field.

## 5. Data files

Each file has a `version` label. Its version id, stored with every result it produced, is the label plus the first 8 characters of the file's SHA-256, for example `berries-1@3fa9c1d2`.

### `data/berry-rules.json`

```ts
type BerryRules = {
  version: string
  showedUp: 10; formMax: 70; finished: 20; cap: 100
  circleBoost: 0.10
  openedByMemberMultiplier?: 2
  rewardedSessionsPerDay: 1
}
```

The rule, in order:

1. `showedUp` if at least one rep was detected, else the session earns 0.
2. `form = round(formMax × Σ min(metForm, target) / Σ target)`, over the whole routine, each sum taken per exercise. Bad reps do not reduce the reward; only good reps up to the target count (D-249).
3. `finished` if, for every exercise, the reps that met the form reached the target (D-051).
4. `base = min(cap, showedUp + form + finished)`.
5. `total = round(base × (1 + circleBoost))` if the invitation was `joined` before `session_scored`, else `base`. Then, if the session's `openedByMember` is true, `total = round(total × openedByMemberMultiplier)` (D-249). `boost` is `total − base`; `openedByMemberBonus` is the part of it from the multiplier, absent when none.
6. Only the first scored session of a `Day` in which at least one rep was detected is rewarded. A session scored with no rep earns 0 and leaves the day's rewarded session for the next one (D-121).

`round` is to the nearest whole number. Check (berries-3, D-249): 3 exercises of 6 reps, 3 reps done wrong and redone, so 21 detected and 18 met the form, every set finished: 10 + 70 + 20 = 100 through Tufi's link, 110 with the circle. Opened by the member themselves: 200, and 220 with the circle. A session ended early with 8 of 10 met the form: 10 + round(70 × 8 / 18) = 10 + 31 = 41, or 82 opened by the member. A missed day is 0.

### `data/slot-rules.json`

```ts
type SlotRules = {
  version: string                     // 'slot-2' since D-064
  lengthMinutes: 10; earliest: '07:00'; latest: '23:00'
  gridMinutes: 5; timezone: 'Europe/Paris'
  hours?: {                           // D-064: the member's hours for exercise, per weekday
    mon?: Hours; tue?: Hours; wed?: Hours; thu?: Hours; fri?: Hours; sat?: Hours; sun?: Hours
  }
}
type Hours = { earliest: TimeOfDay; latest: TimeOfDay }   // earliest before latest, at least lengthMinutes apart
```

**A day's hours (D-064).** A day's window runs from its weekday's `hours` entry, in Europe/Paris, when there is one, and from `earliest` to `latest` otherwise. Without `hours` every day is `earliest` to `latest`, as before. Wherever this section and section 7 say `earliest` or `latest`, they mean the window of the day concerned: today's for the "now" slot, a candidate's own day for a later slot (tomorrow's for a slot tomorrow), the day's own for the planned slot, today's for the seeded missed slot, and each day's for `MemberCalendar.days[].window`. For the demo (`slot-2`): Monday to Friday 09:00 to 17:00, Saturday and Sunday 07:00 to 22:00.

The rule reads the calendar's busy times. If the member is free now for `lengthMinutes`, the slot starts now, and Tufi says he is available now. Otherwise it returns the first free interval of `lengthMinutes` that starts on the grid and ends by `latest`. If today has none, the first one tomorrow.

**Two ways to pick (D-053)**, chosen by `SLOT_PICK`:

- `now`, the default: the rule above. The wearable is not read, and no `reason` is written.
- `energy` (as changed by D-054): the rule first reads the low-energy windows of today and tomorrow (below). A slot touches a window when it starts before the window ends and ends after the window starts.
  1. **Free now is the slot, always.** A member who opens Tufi is never sent to a later time. The reason is `'free_and_energy'` when the slot touches no window of today, and `'free'` when it touches one or today has no windows.
  2. **Not free now:** the candidates are each free start on the grid today, then tomorrow, as above. The first one that touches no window of its day is proposed, with `'free_and_energy'`. When none passes, or the first candidate's day has no windows, the slot is the first candidate, with `'free'`.

  `energyRuleVersion` is written on every proposal in this mode.

**The planned slot (D-054).** In `energy` mode each day that has windows also has a planned slot: the first free start on the grid inside that day's window (`earliest` to `latest`) whose slot touches no low-energy window. It is the time at which Tufi would send the nudge. For today it is computed over the whole day, so it may lie in the past. It is never an event: it is computed on every read.

For the demo, the seed writes a morning slot as proposed and then skipped (`reason: 'passed'`). Its time comes from the calendar (D-052): the seed reads the member's busy times, before the reset's transaction opens, through the same calendar adapter. The slot is the first free one of `lengthMinutes` on the grid that starts at or after `missedSlot.start` of `data/seed.json` (10:00) and has ended by the time of the reset. When there is none (a reset before 10:10, or a morning busy until then), the seed writes no missed slot, and the day starts at `no_slot`. The second slot is computed live from the calendar when the member's screen is opened, so it is "now" whenever the pitch happens, provided the calendar is free at that moment.

### `data/energy-rules.json` (D-053)

```ts
type EnergyRules = {
  version: string                     // 'energy-2' since D-054
  baselineNights: 28; minValidNights: 14
  wakeLowMinutes: 60
  dipStart: '13:00'; dipMinutes: 90; dipMaxExtraMinutes: 90
  eveningLowMinutesBeforeBedtime: 120
  fixtureShiftWeeks: 52
}
type Night = { day: Day; start: Instant; end: Instant; minutesAsleep: number }   // `day` is the day the night ends on
```

The rule is a pure function in `src/domain/`: the member's nights, the rules and a `Day` in; that day's low-energy windows out, as `Interval[]` in time order. For a day D:

1. The baseline is the nights whose `day` is one of the `baselineNights` days before D. The night of D itself is not in it. With fewer than `minValidNights` of them, the day has no windows.
2. Usual sleep is the median of the baseline's `minutesAsleep`. The usual bedtime is the median of the baseline's start times as Europe/Paris clock times, counted in minutes from 12:00 noon. The usual wake time is the median of its end times as clock times. A median of an even count is the lower of the two middle values.
3. Last night is the night of D. When there is none, it is the usual night: the usual wake time on D and the usual sleep. Nothing else is ever filled in.
4. The debt is the usual sleep minus last night's `minutesAsleep`, never below 0.
5. Three windows on D: from D's first midnight until `wakeLowMinutes` after last night's wake time, so no slot is planned before the member wakes (D-054; before `energy-2` it began at the wake time); from `dipStart` for `dipMinutes` plus the debt, the debt counted up to `dipMaxExtraMinutes`; from `eveningLowMinutesBeforeBedtime` before the usual bedtime until D's midnight, left out when that start is at or past midnight.

Check, on the fixture: *(Removed from the public copy: the dataset's licence forbids passing on anything built from it.)*

### `data/fixtures/wearable.json` (D-053)

Built by `scripts/wearable/preprocess.py` from one synthetic user of the Thryve hackathon dataset. It was git-ignored at first, because the dataset's licence forbids passing it on; since D-058 it is committed while the repository is private, and must leave the repository and its history before the repository is made public. `{ version, nights: { day, start, end, minutesAsleep }[], ... }`, with the dataset's own 2025 dates and local clock times without a zone. The fixture driver reads them as Europe/Paris and answers for a day with the night of the day `fixtureShiftWeeks` weeks earlier. When the file is absent the driver returns no nights.

### `data/exercises/<id>.json`

```ts
type Exercise = {
  id: string; name: string; version: string
  model: 'pose' | 'face'
  facing: 'front' | 'side'
  equipment: string | null
  start: { description: string; measure: string; min?: number; max?: number; holdMs: number }
  repSignal: { measure: string; enter: number; exit: number }   // one rep = crossing enter, then back past exit
  checkpoints: Checkpoint[]
  target: { sets: number; reps: number }
}
type Checkpoint = {
  id: string                    // 'shrug', 'range', 'tempo', ...
  measure: string               // a named output of a detector, for example 'shrugRatio'
  limit: 'max' | 'min'
  threshold: number; margin: number
  chosenBy: string              // 'source' or 'measured on clip <name>'
  priority: number              // 1 is shown first
  cue: { text: string; sourceName: string; sourceUrl: string }
}
```

A rep has a fault when a checkpoint's measure passes its threshold by more than the margin. A rep met the form when it has no fault. The function that judges a rep from its measurements and an exercise file is pure code in `src/domain/judge.ts`, used by the browser and by the server, so a changed threshold can re-judge stored reps. The server's judgement of the stored measurements is the one that counts. The browser's own `faults` and `metForm` choose the cue on screen and are kept only for comparison.

### Others

- `data/exercise-database.json`: ache to exercises with sources (task 0.4).
- `data/fixtures/calendar.json`: busy intervals relative to today, for today and the next six days (D-051).
- `data/seed.json`: the accounts, the history entries, the earlier sample days and the starting berry balance.

## 6. What the browser sends per rep

```ts
type RepResult = {
  repId: string                 // generated in the browser
  exerciseId: string; setIndex: number; repIndex: number
  durationMs: number
  measurements: Record<string, number>   // peak or mean of each measure over the rep
  faults: { checkpointId: string; value: number; threshold: number; offBy: number }[]
  metForm: boolean
  exerciseVersion: string
  trace?: { fps: number; frames: { t: number; points: [number, number][] }[] }
}
```

`trace` is present only when the member has opted in and the rep has a fault. It holds joint positions. No image, and no video, is ever sent.

**When a set ends (D-051).** The session screen counts only the reps that met the form, in the browser's judgement (`metForm`), against the set's `reps`. The set ends when that count reaches it, or when the member taps "Finish set". Every rep, met the form or not, is sent with the set and stored, so `detected` may be higher than the target. The server's judgement is the one that counts: if it finds fewer reps that met the form than the screen did, the set is not finished for the berries, and the scorecard shows the server's numbers.

## 7. API

All routes are under `/api`, take and return JSON, and validate both with zod. Errors are `{ error: { code, message } }`: `401` not signed in, `404`, `409` invalid transition (and `not_free_now` from `POST /demo/nudge`, D-055), `422` invalid body, `500` an unexpected server error (`server_error`). The screens poll the two routes marked "polled" once a second.

### Member

| Route | Does |
| --- | --- |
| `GET /member/today` (polled) | Returns `MemberToday` |
| `POST /member/slot/accept` | `slot_accepted`. The member's tap; Tufi then suggests asking the circle |
| `POST /member/slot/skip` | `slot_skipped`, then the next `slot_proposed` |
| `POST /member/circle/invite` | `circle_invited`, to all three. Nothing reaches the circle before this |
| `POST /member/routine/send` | `routine_sent`, and inserts the validation request |
| `POST /member/trace-opt-in` `{ enabled }` | `trace_opt_in_set` |
| `POST /member/session/start` `{ scorer, via?: 'tufi' }` | `session_started`. `via: 'tufi'` when the member came in through the nudge's link, carried in the page's query (D-249). Returns `{ sessionId, exercises: Exercise[] }` |
| `GET /member/session` | Returns `MemberSession`: the session running now, or `null`. Read when the session screen opens, so a reloaded screen carries on at the first set not yet recorded. Reps of an unfinished set that were only in the browser are lost |
| `POST /member/session/sets` `{ sessionId, exerciseId, setIndex, frameRate, reps: RepResult[] }` | Inserts the reps, ignoring repeated ids, and writes `set_recorded`. Safe to retry |
| `POST /member/session/finish` `{ sessionId, reason }` | `session_scored`, then `berries_awarded`. Returns `Scorecard` |
| `GET /member/calendar` | Returns `MemberCalendar`: the member's busy and free times for today and the next six days. Not polled: read when the slot screen opens and after a skip (D-051) |
| `GET /member/scorecard` | Returns `Scorecard` for today |
| `GET /member/provenance?subject=berries\|totals\|slot\|comparison` | Returns `{ events: Event[], rule: { name, versionId } \| null, modelCall: ModelCall \| null }` |
| `GET /member/physician-log` | Returns `PhysicianLog` |
| `POST /member/physician-log/send` | `physician_log_sent` |
| `GET /member/flagged-reps` | The member's own flagged reps that have a trace, as `FlaggedRep[]` (the same shape as the reviewer's route), only while the member is opted in to traces (D-061) |
| `GET /member/reps/[repId]/trace` | The trace of one of the member's own flagged reps, as the reviewer's route returns it. `404` when the rep is another member's, has no trace, or the member is not opted in (D-061) |

```ts
type MemberToday = {
  member: { firstName: string }
  history: { ache: 'neck' | 'shoulder'; reportedOn: Day }[]
  day: {
    state: 'no_slot' | 'slot_proposed' | 'slot_skipped' | 'circle_suggested'
         | 'circle_invited' | 'session_active' | 'scored' | 'berries_awarded'
    skippedSlots: { start: Instant }[]
    proposedSlot: { start: Instant; end: Instant; reason?: 'free' | 'free_and_energy' } | null   // reason only with SLOT_PICK=energy; 'free_and_energy' is shown as "Free and with energy" (D-053)
    slotSentence: Sentence | null
  }
  routine: {
    id: string
    status: 'drafted' | 'sent' | 'validated' | 'changed'
    decidedAt: Instant | null
    note: string | null
    exercises: { exerciseId: string; name: string; sets: number; reps: number }[]
    traceOptIn: boolean
  }
  circle: { firstName: string; status: 'none' | 'invited' | 'joined' | 'declined' | 'expired' }[]   // three people; empty when CIRCLE_ENABLED=false (D-053)
  session: { id: string; lastCheer: { at: Instant; fromFirstName: string } | null } | null
  nudge?: { text: string; at: Instant; channel: 'page' | 'whatsapp'; delivered: boolean } | null   // today's last nudge, absent when NUDGE_DRIVER=none (D-054)
  demo: { circlePageUrls: string[] } | null   // only when DEMO_RESET_ENABLED: the main screen shows the first one, the juror's phone page, in a frame
}
type Sentence = { text: string; source: 'model' | 'template'; callId: string | null }

type MemberCalendar = {
  now: Instant
  answeredBy: 'fixture' | 'google'   // 'fixture' is shown as sample data, also when Google could not answer
  days: {                           // seven: today in Europe/Paris first
    day: Day
    window: Interval                // that day's hours from data/slot-rules.json (D-064), else earliest to latest
    busy: Interval[]                // clipped to the window
    free: Interval[]                // the rest of the window after now, in gaps of at least lengthMinutes
    lowEnergy?: Interval[]          // only with SLOT_PICK=energy and a day that has windows: clipped to the window (D-053)
    plannedSlot?: Interval          // only with SLOT_PICK=energy and a day that has windows and such a slot (D-054)
  }[]
}
type Interval = { start: Instant; end: Instant }   // start and end only: no title, guest, place or calendar name

type MemberSession = {
  sessionId: string
  scorer: 'camera' | 'standin'
  exercises: Exercise[]
  recordedSets: { exerciseId: string; setIndex: number }[]
} | null

type Scorecard = {
  today: { totals: ExerciseTotal[]; berries: BerryBreakdown; circleJoined: boolean } | null
  earlierDays: { day: Day; detected: number; metForm: number; target: number; berries: number; isSample: boolean }[]
  berryBalance: number
  comparison: Sentence | null
  physicianLogReady: boolean
  physicianLogSentAt: Instant | null
}

type PhysicianLog = {
  routine: { exercises: RoutineExercise[]; status: string; validatedBy: string | null }
  days: {
    day: Day; isSample: boolean; done: boolean
    exercises: { exerciseId: string; detected: number; metForm: number; target: number
                 faults: { checkpointId: string; count: number; meanOffBy: number }[] }[]
  }[]
  flaggedRepIds: string[]       // only when the member has opted in to traces
}
```

The physician log states what was measured. It contains no sentence about a cause, and no model writes any of it.

### Circle

The token in the address is the only credential. These routes read `circle_view` only.

| Route | Does |
| --- | --- |
| `GET /circle/[token]` (polled) | Returns `CircleView` |
| `POST /circle/[token]/accept` | `circle_joined` |
| `POST /circle/[token]/decline` | `circle_declined` |
| `POST /circle/[token]/cheer` | `cheer_sent`. Refused if this person has not joined, if no session is active, or within 5 seconds of their last one |

```ts
type CircleView = {
  memberFirstName: string
  invitation: 'none' | 'invited' | 'joined' | 'declined' | 'expired'
  session: 'not_started' | 'started' | 'finished'
  showedUp: boolean             // the session finished with at least one rep
  canCheer: boolean
}
```

The fixed texts the circle sees, and nothing else:

- Invitation: "Free for ten minutes with Nicolas?"
- Under the invitation, a button: "Not now". It declines, and the page then shows nothing.
- After accepting: "You joined. Jessica will see you are there." (D-070; it said "… you are with him." until D-067 made the member Jessica)
- The cheer button: "Cheer", which shows on the member's screen as "[first name] is cheering you on."
- After the session: "Nicolas showed up today."

### The nudge (D-054)

One message to the member's own phone, when it is time for the session. Fixed texts, chosen by rule, with no ache, exercise, count, sleep time or number:

| Kind | When | Text |
| --- | --- | --- |
| `daily` | No slot passed this morning | "Tufi: you're free and with energy right now. Ten minutes? [link]" |
| `missed` | Not chosen since D-066: `nudgeFor` always gives `daily`. The kind stays for events already stored | "Tufi: this morning slipped by. You're free and with energy now. Ten minutes? [link]" |

The words "and with energy" are left out (`energy: false`) unless the day's proposed slot has the reason `'free_and_energy'`: "Tufi: you're free right now. Ten minutes? [link]" and "Tufi: this morning slipped by. You're free now. Ten minutes? [link]". The link is `NUDGE_LINK_URL`, or the address the request came from, with `via=tufi` added to its query (D-249). The member's phone number is read from `NUDGE_TO` when the message is sent, and is never stored, logged or returned. `MemberToday.nudge.text` is rebuilt from the stored `kind` and `energy`.

### Starting without accepting (D-055)

When the proposed slot is not now, the member's slot screen also offers a button, "Start now", which calls `POST /member/session/start` from `slot_proposed`. **With the circle hidden (`MemberToday.circle` empty) there is no "Accept this slot" button at all (D-056):** Tufi tells the member the slot, and "Start now" is the way forward for a "now" slot and for a later one alike. There is no "Skip this slot" button either (D-057): the card says the slot and offers "Start now", nothing else. `POST /member/slot/accept` stays, and the screen uses it only when the circle is shown, where accepting is what leads to asking the circle. When the calendar shows the member busy at this moment (the screen reads it from `MemberCalendar`: `now` lies inside one of today's `busy` intervals), the screen says above the button: "Looks like you have something on right now. If you are free after all, you can still do your exercises." Outside a busy time the button stands alone.

### Reviewer

| Route | Does |
| --- | --- |
| `GET /reviewer/queue` (polled by the reviewer page) | Returns the validation requests with each routine's exercises |
| `POST /reviewer/queue/[id]/approve` | `routine_validated` |
| `POST /reviewer/queue/[id]/change` `{ exercises, note }` | `routine_changed`. May only remove an exercise or lower its reps |
| `GET /reviewer/flagged-reps` | The flagged reps that have a trace: id, exercise, checkpoint, how far off, and the checkpoint's cue from the current exercise file (`FlaggedRep.cue`, absent when the file no longer has that checkpoint; D-051) |
| `GET /reviewer/reps/[repId]/trace` | The trace of a flagged rep, if the member opted in |

### Other

| Route | Does |
| --- | --- |
| `GET /health` | `200` when the app can reach the database |
| `GET /demo` (a page) | Asks for the demo key once, then offers: the member, each of the three circle members, the reviewer |
| `POST /demo/sign-in` `{ key, role: 'member' \| 'reviewer' }` | Sets the sign-in cookie `tufi_account`, the account id followed by an HMAC-SHA256 signature made with `DEMO_KEY` (HttpOnly, SameSite=Lax, 12 hours), and returns `{ role, firstName }`. Every member and reviewer route refuses a cookie without a valid signature with `401`. `404` when `DEMO_RESET_ENABLED` is not true or `DEMO_KEY` is empty, `403` for a wrong key |
| `POST /demo/accounts` `{ key? }` | Returns `{ member: { firstName }, reviewer: { firstName }, circle: { firstName, url }[] }`. Same refusals. Replaces the open `GET`. With `MEMBER_OPEN=true` the key may be left out (D-074); a key that is given must still be right |
| `POST /demo/nudge` `{ key }` | Sends today's nudge to the member (D-054) and writes `nudge_sent`. Returns `{ kind, energy, channel, delivered, text }`. Same refusals as the reset; `404` also when `NUDGE_DRIVER` is `none`. In the product the nudge goes out by itself at the planned slot; nothing runs on a schedule in this build, so the `/demo` page has a button. `409` with the code `not_free_now` when the day's proposed slot is not a "now" slot (D-055): the texts say "free now", so nothing is sent and no event is written |
| `GET /demo/open-member?next=<path>` | With `MEMBER_OPEN=true` (and `DEMO_RESET_ENABLED=true`, `DEMO_KEY` set): sets the member's signed cookie as `POST /demo/sign-in` does for `member`, and answers `303` to `next`, a path inside the app starting with a single `/` (anything else, or none: `/`). `404` when `MEMBER_OPEN` is not true. The member's pages send a visitor with no valid cookie here before drawing, and a `401` on a member route goes here instead of `/demo` (D-062) |
| `POST /demo/reset` `{ key? }` | Returns the database to the seeded start. Works only when `DEMO_RESET_ENABLED=true` and `DEMO_KEY` is set, and the key equals `DEMO_KEY`. With `MEMBER_OPEN=true` the key may be left out (D-074); a key that is given must still be right |
| `GET /calendar/google/start`, `GET /calendar/google/callback` | Google sign-in with the free/busy permission only (task 4.5). The token is stored encrypted, server-side |

## 8. Interfaces between lanes

```ts
// src/model/ — the only way to call a model
interpret(task: 'slot_sentence', facts: SlotFacts): Promise<Sentence>
interpret(task: 'day_comparison', facts: ComparisonFacts): Promise<Sentence>

// Calendar adapter. Driver chosen by CALENDAR_DRIVER: 'fixture' | 'google'
getBusy(memberId: string, from: Instant, to: Instant): Promise<{ start: Instant; end: Instant }[]>
// The same, saying which driver answered: 'fixture' when the fixture is the driver or stood in for Google (D-051)
readBusy(memberId: string, from: Instant, to: Instant): Promise<{ busy: { start: Instant; end: Instant }[]; answeredBy: 'fixture' | 'google' }>

// Wearable adapter (D-053). Driver chosen by WEARABLE_DRIVER: 'none' | 'fixture'. 'none' returns no nights
readNights(memberId: string, from: Day, to: Day): Promise<Night[]>   // the nights whose day is from `from` to `to`, both included

// Nudge channel (D-054). Driver chosen by NUDGE_DRIVER: 'none' | 'page' | 'whatsapp'
sendNudge(memberId: string, text: string): Promise<{ channel: 'page' | 'whatsapp'; delivered: boolean }>
// 'page': nothing leaves the app; the message is read from MemberToday.nudge. 'whatsapp': the text and the phone number of NUDGE_TO go to the provider WHATSAPP_PROVIDER names: 'meta' (Meta's WhatsApp Cloud API, the default), 'twilio' or 'callmebot' (D-077).
// A failed or refused send returns { channel: 'page', delivered: false } and never throws: the message still shows in the app.

// Validation channel adapter. One driver: the validation_requests table
requestValidation(routineId: string): Promise<{ requestId: string }>
listRequests(): Promise<ValidationRequest[]>
decide(requestId: string, decision: { kind: 'approve' } | { kind: 'change'; exercises: RoutineExercise[]; note: string }): Promise<void>

// The scorer, as the session screen sees it. Two implementations: 'standin' (buttons) and 'camera'
interface Scorer {
  start(exercise: Exercise, on: {
    status(s: 'loading' | 'waiting_for_start_position' | 'counting' | 'not_visible' | 'camera_refused' | 'failed'): void
    rep(rep: RepResult): void
    cue(cue: { checkpointId: string; text: string } | null): void
  }): Promise<void>
  stop(): void
}
// 'failed': the scorer itself broke (a model file did not load, or frames keep failing). 'camera_refused' is only the camera being refused or missing.

// Clock, passed into every rule. Rules never read the time themselves
type Clock = { now(): Instant }
```

## 9. Model calls

Each call: typed facts in, text out, checked by code, with a template that writes the same sentence when the call fails, takes more than 2 seconds or is rejected. Every call is a row in `model_calls`.

A sentence is written once. `interpret` looks up `model_calls` by task and the hash of the facts, and returns the stored sentence when one exists. The polled route `GET /member/today` therefore calls a model at most once per change of facts, never once per second. `/member/today` never waits for a model: it returns the template sentence until the stored one exists.

```ts
type SlotFacts = {
  memberFirstName: string
  aches: { ache: 'neck' | 'shoulder'; reportedDayLabel: string }[]   // 'Wednesday', 'today'
  skippedSlotLabel: string | null       // always null since D-066: Tufi's sentence never mentions a missed slot
  proposedSlotLabel: string             // '16:10'
  exerciseCount: number
  minutes: number
  validated: boolean
  energy?: true                         // only when the slot's reason is 'free_and_energy'. No sleep time or number is ever a fact (D-053)
}
// Output: { text: string }, one or two sentences, at most 240 characters.
// D-066: for a "now" slot the template says, after the aches and the first name: "Now it is a good moment! Let's start. You are available and have energy!"
// ("and have energy" only with `energy`). A later slot: "Your next free slot is <label>[, at a time when you usually have energy]: <n> exercises, <m> minutes."
// A sentence stored before D-066 is not reused.

type ComparisonFacts = {
  today: { detected: number; metForm: number; target: number; berries: number; circleJoined: boolean }
  earlierDays: { dayLabel: string; detected: number; metForm: number; target: number; isSample: boolean }[]
}
// Output: { sentences: [string, string] }, at most 280 characters in all.
```

The check rejects an output when:

- a number in it is not a number in the facts;
- a capitalised name in it is not the member's first name, "Tufi", "Mo", "Alan" or a day label from the facts;
- it is longer than the limit, or not in English;
- it contains a word from a short block list of medical claims (for example "diagnosis", "injury", "heal", "cure", "treat").

Providers, chosen by `MODEL_PROVIDER`: `anthropic`, `bedrock`, `recorded`. `recorded` replays saved outputs keyed by task and facts, and is what the tests and the demo test use.

## 10. Environment variables

`DATABASE_URL`, `PORT`, `MODEL_PROVIDER`, `MODEL_NAME`, `ANTHROPIC_API_KEY`, `AWS_REGION` (Bedrock), `CALENDAR_DRIVER`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `TOKEN_ENCRYPTION_KEY`, `DEMO_RESET_ENABLED`, `DEMO_KEY`, `SCORER_DEFAULT` (`camera` or `standin`), `SLOT_PICK` (`now`, the default, or `energy`), `WEARABLE_DRIVER` (`none`, the default, or `fixture`), `CIRCLE_ENABLED` (`true`, the default, or `false`), `NUDGE_DRIVER` (`none`, the default, `page` or `whatsapp`), `WHATSAPP_PROVIDER` (`meta`, the default, `twilio` or `callmebot`; D-077), `META_WHATSAPP_TOKEN`, `META_PHONE_NUMBER_ID`, `META_GRAPH_VERSION`, `CALLMEBOT_APIKEY`, `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`, `NUDGE_TO`, `NUDGE_LINK_URL`, `MEMBER_OPEN` (`false`, the default, or `true`; D-062).

**`CIRCLE_ENABLED=false` (D-053)** hides the circle and removes nothing. `MemberToday.circle` and `MemberToday.demo.circlePageUrls` are empty, `POST /demo/accounts` returns no circle member, `POST /member/circle/invite` answers `404`, and every `/circle/[token]` route answers `404`. The states are unchanged: after `slot_accepted` the day is `circle_suggested`, and the member's screen offers to start the session without mentioning the circle. The boost is never earned.

## 11. Decided by Jessica on 27 Nov

- **A tap accepts the slot** (`slot_accepted`), and Tufi then suggests the circle (D-034). With the circle hidden the screen has no such tap (D-056).
- **The slot comes from the calendar and is "now"** when the member is free. The seed has a 10:00 slot that was missed (D-035).
- **All three exercises are in the routine and the demo.** Which stay live is chosen later by how they look (D-036).
- **Berries are frozen once given**, and resetting the demo starts them again (D-037).
- **Three people are in the circle**, all are asked, and one accepts in the demo (D-038).

## 12. Accepted as drafted, with the approval

Jessica approved these five without changing them. Any of them can be changed through `contract-change`.

1. **The circle's fixed texts** in section 7, including the two the brief did not give.
2. **"Showed up"** is told to the circle only when at least one rep was detected.
3. **A reviewer's change** may remove an exercise or lower reps, never add one.
4. **The block list** in section 9.
5. **A further session the same day** earns 0 berries, and is not built for the demo.

The exercises were locked separately (D-040): lateral raise with a band, band pull-apart, side tilt.

## 13. Changed after the approval

Each through `contract-change`, agreed by Jessica.

- **27 Nov (D-048):** `GET /member/session` and `MemberSession`, so a reloaded session screen resumes; the scorer status `failed`; the error code `server_error` with `500`.
- **27 Nov (D-121):** berry rule 6: a session scored with no rep does not use up the day's rewarded session. Agreed by Jessica.
- **27 Nov (D-049):** the circle's page gains the button "Not now"; the sign-in cookie is signed and set by `POST /demo/sign-in`; the demo accounts are behind the demo key (`POST /demo/accounts`). Agreed by Jessica.
- **27 Nov (D-051):** only reps that met the form are counted on screen, and a set ends when they reach the target or on "Finish set"; berry rules 2 and 3 (the form share over reps attempted, "finished" on reps that met the form); `GET /member/calendar` and `MemberCalendar`; the calendar adapter's `readBusy`; `FlaggedRep.cue`. Agreed by Jessica.
- **27 Nov (D-052):** the seeded missed slot is placed from the calendar instead of a fixed 10:00, and is left out when no free slot has passed. Agreed by Jessica.
- **27 Nov (D-053):** the slot can be picked by energy (`SLOT_PICK`): `data/energy-rules.json`, the wearable adapter and its fixture, `slot_proposed.reason` and `energyRuleVersion`, `proposedSlot.reason`, `MemberCalendar.days[].lowEnergy`, `SlotFacts.energy`; the circle can be hidden (`CIRCLE_ENABLED`). Agreed by Jessica.
- **27 Nov (D-054):** with `SLOT_PICK=energy`, free now is always the slot, and energy picks only a later slot and the planned slot (`MemberCalendar.days[].plannedSlot`); the first low-energy window starts at midnight (`energy-2`); the nudge: `nudge_sent`, `POST /demo/nudge`, `MemberToday.nudge`, the nudge channel with a WhatsApp driver, its fixed texts. Agreed by Jessica.
- **28 Nov (D-055):** a session can start from `slot_proposed`, without accepting the slot; the slot screen's "Start now" and its line for a busy calendar; `POST /demo/nudge` answers `409` `not_free_now` when the proposed slot is not now. Agreed by Jessica.
- **28 Nov (D-056):** with the circle hidden, the slot screen has no "Accept this slot"; "Start now" starts the session from `slot_proposed`. No shape changes. Jessica's decision.
- **28 Nov (D-057):** with the circle hidden, the slot screen has no "Skip this slot" either. No shape changes. Jessica's decision.
- **28 Nov (D-061):** two read-only member routes, `GET /member/flagged-reps` and `GET /member/reps/[repId]/trace`, so the physician log can replay the member's own flagged reps. No new type, event or table. Agreed by Jessica.
- **28 Nov (D-062):** `MEMBER_OPEN` and `GET /demo/open-member`: opening the app signs the visitor in as the member, with no `/demo` step. Off by default. Agreed by Jessica.
- **28 Nov (D-058):** `data/fixtures/wearable.json` is committed while the repository is private. No shape changes. Jessica's decision.
- **28 Nov (D-064):** `data/slot-rules.json` gains optional hours per weekday (`slot-2`: Monday to Friday 09:00 to 17:00, Saturday and Sunday 07:00 to 22:00); the slot, the planned slot, the seeded missed slot and `MemberCalendar.days[].window` use the day's own hours. No route, event or table changes; `MemberCalendar`'s shape is unchanged. Agreed by Jessica.
- **28 Nov (D-066):** nothing the member sees mentions a missed slot: `SlotFacts.skippedSlotLabel` is always null, the slot sentence's template has Jessica's words for a "now" slot, sentences stored before the change are not reused, and the nudge is always `daily`. The seed still writes the missed slot's events, and `MemberToday.day.skippedSlots` is unchanged; the screens no longer show it. No shape changes. Agreed by Jessica.
- **28 Nov (D-070):** the circle's text after accepting is "You joined. <first name> will see you are there." (was "… will see you are with him."), since the member is Jessica (D-067). No shape changes. Jessica's decision.
- **28 Nov (D-074):** with `MEMBER_OPEN=true`, `POST /demo/reset` and `POST /demo/accounts` take no key, so the `/demo` page asks for none. Agreed by Jessica.
- **28 Nov (D-249):** berries-3. The form share is the good reps (up to each target) over the routine's target, so bad reps lower nothing. A session the member opened themselves is doubled (`BerryRules.openedByMemberMultiplier: 2`, applied after the circle's boost); one started through the nudge's link earns the normal reward. The nudge's link gains `?via=tufi`; `POST /member/session/start` takes `via?: 'tufi'`; `session_started` gains `openedByMember?: boolean`; `BerryBreakdown` gains `openedByMemberBonus?`. All additive: stored events stay valid, and sessions started before read as not opened by the member. Replaces PR #3's first-entry tracking (D-247), which never reached main. Agreed by Jessica.
