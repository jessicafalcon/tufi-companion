// STUB: replace with fetch when the backend lane lands.
// An in-memory fake of the routes in docs/contract.md section 7, so the screens work on their own (D-200).
// Everything in this file is stub data and stub logic: the real rules live in src/domain/ and the real
// exercises, cues and berry values in data/. Delete this folder and src/app/stub-api/ when /api exists.
import {
  CHEER_INTERVAL_SECONDS,
  CircleView,
  DemoAccounts,
  DemoAccountsBody,
  DemoResetBody,
  DemoSignInBody,
  DemoSignInResponse,
  FlaggedRep,
  MemberCalendar,
  MemberSession,
  MemberToday,
  NudgeResult,
  nudgeText,
  PhysicianLog,
  Provenance,
  ProvenanceSubject,
  ReviewerChangeBody,
  Scorecard,
  SessionFinishBody,
  SessionSetBody,
  SessionStartBody,
  SessionStartResponse,
  TIMEZONE,
  Trace,
  TraceOptInBody,
  ValidationRequest,
  type ApiError,
  type BerryBreakdown,
  type Clock,
  type DayState,
  type Event,
  type EventType,
  type Exercise,
  type ExerciseTotal,
  type InvitationStatus,
  type RepResult,
  type RoutineStatus,
} from "@/contract";
import { z } from "zod";

/** `setCookie` is a Set-Cookie header for the route to send: only the stub's sign-ins give one. `location`: a 303's address. */
export type StubResponse = { status: number; body: unknown; setCookie?: string; location?: string };

/** `next` as the contract takes it (D-062): a path inside the app starting with one `/`, else `/`. */
export const safeNext = (next: string | null): string => (next && next.startsWith("/") && !next.startsWith("//") && !next.startsWith("/\\") ? next : "/");

/** The three link tokens of the fake circle. The first is the juror's phone. */
export const STUB_CIRCLE_TOKENS = ["stub-circle-1", "stub-circle-2", "stub-circle-3"] as const;

/** The stub's demo key. The real one is the DEMO_KEY variable, known to the server only. */
export const STUB_DEMO_KEY = "stub";
/** The sign-in cookie's name in the contract (section 7). */
export const STUB_ACCOUNT_COOKIE = "tufi_account";
const STUB_REVIEWER_NAME = "Reviewer";
const MEMBER = "Jessica";
const MEMBER_ID = "00000000-0000-4000-8000-000000000001";
const CIRCLE_IDS = ["00000000-0000-4000-8000-0000000000c1", "00000000-0000-4000-8000-0000000000c2", "00000000-0000-4000-8000-0000000000c3"];
// Stub version ids, in the contract's form: a label, then the first 8 characters of the data file's hash.
const BERRY_RULE_VERSION = "berries-stub@00000000";
const SLOT_RULE_VERSION = "slot-stub@00000000";
const ENERGY_RULE_VERSION = "energy-stub@00000000";
const SLOT_CALL_ID = "00000000-0000-4000-8000-0000000000f1";
const REVIEWER_ID = "00000000-0000-4000-8000-00000000000a";
/** Stub only: what a reset may ask for besides the seeded start. */
const StubResetOptions = z.object({
  stub: z
    .object({
      routine: z.literal("drafted").optional(),
      /** Tufi's comparison on the scorecard: the template for ever, the model at once, or the model from the nth read after the session (D-210). */
      comparison: z.union([z.literal("template"), z.literal("model"), z.number().int().positive()]).optional(),
      /** The fake's SLOT_PICK=energy (D-053, D-054, D-225): the slot is still "now", with a reason; the week has low-energy hours and planned slots. */
      slotPick: z.literal("energy").optional(),
      /** The fake's CIRCLE_ENABLED=false (D-053, D-224): empty lists to the member, 404 on the circle's routes and on the invitation. */
      circle: z.literal(false).optional(),
      /** The instant the fake's clock shows from this reset on (D-225). For the browser checks: a grid as at 16:00, whatever the hour. */
      at: z.iso.datetime().optional(),
      /** The fake's NUDGE_DRIVER (D-054, D-226). Nothing is sent anywhere: the answer only says where it would have gone. */
      nudge: z.enum(["page", "whatsapp", "whatsapp_failed"]).optional(),
      /** The fake's calendar is busy around the reset's instant, so the slot is not "now" (D-055, D-228). */
      busyNow: z.literal(true).optional(),
    })
    .optional(),
});
type StubOptions = NonNullable<z.infer<typeof StubResetOptions>["stub"]>;
const CIRCLE_NAMES = ["Camille", "Sofia", "Fabricio"];
const SLOT_MINUTES = 10;
// Stub copy of data/berry-rules.json, berries-2 (contract, section 5; D-051).
const BERRIES = { showedUp: 10, formMax: 70, finished: 20, cap: 100, circleBoost: 0.1 };
// Stub copy of a calendar fixture (D-220): busy times by day, 0 being today in Paris, as clock times in Paris.
// Today's two are those of data/fixtures/calendar.json. The fake's slot rule does not read them: it proposes "now".
const STUB_BUSY = [
  { dayOffset: 0, start: "07:30", end: "08:15" },
  { dayOffset: 0, start: "09:00", end: "09:45" },
  { dayOffset: 1, start: "09:00", end: "10:00" },
  { dayOffset: 2, start: "12:30", end: "13:30" },
  { dayOffset: 3, start: "14:00", end: "15:30" },
  { dayOffset: 4, start: "08:30", end: "09:30" },
  { dayOffset: 4, start: "17:00", end: "18:00" },
  { dayOffset: 5, start: "10:00", end: "11:00" },
  { dayOffset: 6, start: "16:00", end: "17:00" },
];
// Stub copy of data/slot-rules.json's hours for exercise per weekday, as in slot-2 (D-064, D-244): Monday to
// Friday 09:00 to 17:00, Saturday and Sunday 07:00 to 22:00. Indexed by the day's getUTCDay(), Sunday first.
const WEEKDAY_HOURS = { earliest: "09:00", latest: "17:00" };
const WEEKEND_HOURS = { earliest: "07:00", latest: "22:00" };
const STUB_HOURS = [WEEKEND_HOURS, WEEKDAY_HOURS, WEEKDAY_HOURS, WEEKDAY_HOURS, WEEKDAY_HOURS, WEEKDAY_HOURS, WEEKEND_HOURS];
// Stub data, not the energy rule (D-053): the same three low-energy windows every day, as clock times in Paris.
// The real windows come from data/energy-rules.json and the member's nights.
// The first starts at midnight and the last ends at midnight, as the real rule's do since D-054.
const STUB_LOW_ENERGY = [
  { start: "00:00", end: "08:30" },
  { start: "13:00", end: "15:00" },
  { start: "21:00", end: "24:00" },
];
/** The link in the fake's nudge. The real one is NUDGE_LINK_URL or the address the request came from. */
const STUB_NUDGE_LINK = "https://tufi.example";
const START_BALANCE = 154;

function stubExercise(id: string, name: string, model: "pose" | "face", equipment: string | null): Exercise {
  return {
    id,
    name,
    version: "stub-1",
    model,
    facing: "front",
    equipment,
    start: { description: "Placeholder starting position (stub data)", measure: "placeholder", holdMs: 500 },
    repSignal: { measure: "placeholder", enter: 1, exit: 0 },
    checkpoints: [
      {
        id: "shrug",
        measure: "shrugRatio",
        limit: "max",
        threshold: 0.2,
        margin: 0.05,
        chosenBy: "stub value, not measured",
        priority: 1,
        // The real cue texts are written and sourced in task 3.2. This is not one of them.
        cue: { text: "Placeholder cue for shrugging (stub data)", sourceName: "placeholder", sourceUrl: "https://example.com/placeholder" },
      },
    ],
    target: { sets: 1, reps: 6 },
  };
}

const EXERCISES: Exercise[] = [
  stubExercise("lateral-raise-band", "Lateral raise with a band", "pose", "elastic band"),
  stubExercise("band-pull-apart", "Band pull-apart", "pose", "elastic band"),
  stubExercise("side-tilt", "Side tilt, ear towards shoulder", "face", null),
];

function parisDay(instant: string): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TIMEZONE }).format(new Date(instant));
}

function addDays(day: string, n: number): string {
  return new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** The instant at which the clock in Paris shows `time` on `day`. */
function parisInstant(day: string, time: string): string {
  const guess = new Date(`${day}T${time}:00Z`);
  const wall = new Date(`${guess.toLocaleString("sv-SE", { timeZone: TIMEZONE }).replace(" ", "T")}Z`);
  return new Date(guess.getTime() - (wall.getTime() - guess.getTime())).toISOString();
}

/** STUB of the rule's slot label (src/domain/time.ts): "this afternoon at 16:45", "tomorrow at 07:00", "on Monday at 09:00". */
function stubSlotLabel(instant: string, today: string): string {
  const time = new Intl.DateTimeFormat("en-GB", { timeZone: TIMEZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(instant));
  const day = parisDay(instant);
  if (day !== today) return `${day === addDays(today, 1) ? "tomorrow" : `on ${new Intl.DateTimeFormat("en-GB", { timeZone: TIMEZONE, weekday: "long" }).format(new Date(instant))}`} at ${time}`;
  const hour = Number(time.slice(0, 2));
  return `this ${hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening"} at ${time}`;
}

/** The stub's window on a Paris day (D-064, D-244): that weekday's hours, as instants. */
function windowOn(day: string): { start: string; end: string } {
  const hours = STUB_HOURS[new Date(`${day}T12:00:00Z`).getUTCDay()];
  return { start: parisInstant(day, hours.earliest), end: parisInstant(day, hours.latest) };
}

/**
 * The first start at or after `from` whose ten minutes lie inside a day's hours (D-244): `from` itself when
 * it does, else the start of the hours later that day, else of the next day's. Stub of the rule's use of the hours.
 */
function intoHours(from: string): string {
  let day = parisDay(from);
  for (let n = 0; n < 8; n++, day = addDays(day, 1)) {
    const w = windowOn(day);
    const start = Math.max(Date.parse(from), Date.parse(w.start));
    if (start + SLOT_MINUTES * 60_000 <= Date.parse(w.end)) return new Date(start).toISOString();
  }
  return from;
}

/** The most recent Wednesday before `day`. */
function lastWednesday(day: string): string {
  for (let n = 1; n <= 7; n++) {
    const d = addDays(day, -n);
    if (new Date(`${d}T00:00:00Z`).getUTCDay() === 3) return d;
  }
  return addDays(day, -2);
}

type State = {
  day: string;
  dayState: DayState;
  skipped: { start: string }[];
  proposed: { start: string; end: string; reason?: "free" | "free_and_energy" } | null;
  /** Stub only: "energy" is the fake's SLOT_PICK=energy (D-053). */
  slotPick: "now" | "energy";
  /** Stub only: false is the fake's CIRCLE_ENABLED=false (D-053). */
  circleEnabled: boolean;
  /** Stub only: the fake's NUDGE_DRIVER, and today's last nudge (D-054). */
  nudgeDriver: "none" | "page" | "whatsapp" | "whatsapp_failed";
  /** Stub only: a busy time around the reset's instant (D-055), or none. */
  busyNow: { start: string; end: string } | null;
  nudge: { kind: "daily"; energy: boolean; at: string; channel: "page" | "whatsapp"; delivered: boolean } | null;
  circle: InvitationStatus[];
  routine: {
    id: string;
    status: RoutineStatus;
    decidedAt: string | null;
    note: string | null;
    /** The exercises of the routine: the reviewer's list once it is `changed`. */
    exercises: Exercise[];
    traceOptIn: boolean;
  };
  /** Stub only: how the comparison sentence behaves, and how often the scorecard was read since the session. */
  comparison: "template" | "model" | number | null;
  scorecardReads: number;
  requests: ValidationRequest[];
  /** The fake's event log, in the contract's shape. Only the "where this came from" view reads it. */
  events: Event[];
  invitationId: string;
  session: { id: string; lastCheer: { at: string; fromFirstName: string } | null } | null;
  /** What GET /member/session answers besides the exercises: the scorer the session was started with, and the sets sent so far. */
  sessionScorer: "camera" | "standin";
  recordedSets: { exerciseId: string; setIndex: number }[];
  lastCheerAt: (number | null)[];
  reps: Map<string, RepResult>;
  awarded: { totals: ExerciseTotal[]; berries: BerryBreakdown; circleJoined: boolean } | null;
  physicianLogSentAt: string | null;
};

function error(status: number, code: ApiError["error"]["code"], message: string): StubResponse {
  return { status, body: { error: { code, message } } satisfies ApiError };
}

/** The fake's answer, checked against the contract so the fake cannot drift from it. */
function ok<T>(schema: z.ZodType<T>, value: T): StubResponse {
  return { status: 200, body: schema.parse(value) };
}

const done: StubResponse = { status: 200, body: {} };

/** `memberOpen`: the server's MEMBER_OPEN (D-062), read when the open-member route is asked. */
export function createStubBackend(realClock: Clock, settings: { memberOpen?: () => boolean } = {}) {
  const memberOpen = () => settings.memberOpen?.() ?? false;
  // Stub only (D-225): a reset may set the fake's clock; it then runs on from that instant.
  let clockShiftMs = 0;
  const clock: Clock = { now: () => new Date(Date.parse(realClock.now()) + clockShiftMs).toISOString() };
  let s = fresh();

  /** `routine: "drafted"` is a stub-only option: the seeded start has the routine sent and validated this morning. */
  function fresh(options: StubOptions = {}): State {
    const day = parisDay(clock.now());
    const drafted = options.routine === "drafted";
    const state: State = {
      day,
      dayState: "slot_skipped",
      skipped: [{ start: parisInstant(day, "10:00") }],
      proposed: null,
      slotPick: options.slotPick ?? "now",
      circleEnabled: options.circle !== false,
      nudgeDriver: options.nudge ?? "none",
      busyNow: options.busyNow ? { start: new Date(Date.parse(clock.now()) - 15 * 60_000).toISOString(), end: new Date(Date.parse(clock.now()) + 45 * 60_000).toISOString() } : null,
      nudge: null,
      circle: ["none", "none", "none"],
      routine: {
        id: crypto.randomUUID(),
        status: drafted ? "drafted" : "validated",
        decidedAt: drafted ? null : parisInstant(day, "09:40"),
        note: null,
        exercises: EXERCISES,
        traceOptIn: true,
      },
      comparison: options.comparison ?? null,
      scorecardReads: 0,
      requests: [],
      events: [],
      invitationId: crypto.randomUUID(),
      session: null,
      sessionScorer: "standin",
      recordedSets: [],
      lastCheerAt: [null, null, null],
      reps: new Map(),
      awarded: null,
      physicianLogSentAt: null,
    };
    // What the seed wrote this morning: the routine, and the 10:00 slot that passed.
    const seed = (stream: Event["stream"], streamId: string, type: EventType, payload: Record<string, unknown>, at: string) =>
      append(state, stream, streamId, type, payload, "seed", null, at);
    const lines = EXERCISES.map((e) => ({ exerciseId: e.id, sets: e.target.sets, reps: e.target.reps }));
    seed("routine", state.routine.id, "routine_drafted", { routineId: state.routine.id, exercises: lines, databaseVersion: "stub" }, parisInstant(day, "09:30"));
    if (!drafted) {
      const requestId = crypto.randomUUID();
      seed("routine", state.routine.id, "routine_sent", { routineId: state.routine.id, requestId }, parisInstant(day, "09:31"));
      seed("routine", state.routine.id, "routine_validated", { routineId: state.routine.id, requestId, reviewerId: REVIEWER_ID }, parisInstant(day, "09:40"));
    }
    const morning = parisInstant(day, "10:00");
    seed("day", `${MEMBER_ID}:${day}`, "slot_proposed", { start: morning, end: parisInstant(day, "10:10"), ruleVersion: SLOT_RULE_VERSION }, parisInstant(day, "09:31"));
    seed("day", `${MEMBER_ID}:${day}`, "slot_skipped", { start: morning, reason: "passed" }, parisInstant(day, "10:10"));
    return state;
  }

  function append(state: State, stream: Event["stream"], streamId: string, type: EventType, payload: Record<string, unknown>, actor: Event["actor"], actorId: string | null, at: string) {
    state.events.push({ seq: state.events.length + 1, id: crypto.randomUUID(), stream, streamId, type, payload, actor, actorId, occurredAt: at, isSample: false });
  }

  /** Writes one event to today's stream. */
  function emit(type: EventType, payload: Record<string, unknown>, actor: Event["actor"] = "member", actorId: string | null = MEMBER_ID) {
    append(s, "day", `${MEMBER_ID}:${s.day}`, type, payload, actor, actorId, clock.now());
  }
  function emitRoutine(type: EventType, payload: Record<string, unknown>, actor: Event["actor"], actorId: string) {
    append(s, "routine", s.routine.id, type, { routineId: s.routine.id, ...payload }, actor, actorId, clock.now());
  }

  /** The fake's busy times on the day `offset` days after today, as instants. */
  function busyOn(offset: number) {
    const day = addDays(parisDay(clock.now()), offset);
    const fixture = STUB_BUSY.filter((b) => b.dayOffset === offset).map((b) => ({ start: parisInstant(day, b.start), end: parisInstant(day, b.end) }));
    // The busy time a reset asked for (D-055), on the day it starts.
    const extra = s.busyNow && parisDay(s.busyNow.start) === day ? [s.busyNow] : [];
    return [...fixture, ...extra].sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
  }

  /** The fake's low-energy windows on that day. */
  function lowEnergyOn(offset: number) {
    const day = addDays(parisDay(clock.now()), offset);
    const at = (time: string) => (time === "24:00" ? parisInstant(addDays(day, 1), "00:00") : parisInstant(day, time));
    return STUB_LOW_ENERGY.map((w) => ({ start: at(w.start), end: at(w.end) }));
  }

  const touches = (start: number, end: number, blocks: { start: string; end: string }[]) => blocks.some((b) => start < Date.parse(b.end) && end > Date.parse(b.start));

  /**
   * Stub of the planned slot (D-054, D-225): the first ten minutes of that day's window that touch no
   * low-energy window and no busy time of the fake, or none. Computed over the whole day. Not the real rule.
   */
  function plannedOn(offset: number): { start: string; end: string } | undefined {
    const length = SLOT_MINUTES * 60_000;
    const day = addDays(parisDay(clock.now()), offset);
    const taken = [...lowEnergyOn(offset), ...busyOn(offset)].map((b) => ({ start: Date.parse(b.start), end: Date.parse(b.end) })).sort((x, y) => x.start - y.start);
    const window = windowOn(day);
    let t = Date.parse(window.start);
    for (const b of taken) if (t < b.end && t + length > b.start) t = b.end;
    return t + length <= Date.parse(window.end) ? { start: new Date(t).toISOString(), end: new Date(t + length).toISOString() } : undefined;
  }

  /**
   * The fake's member is always free at the asked start. With the fake's SLOT_PICK=energy (D-054) the slot
   * is still that start: the reason says whether it touches one of the fake's low-energy windows.
   */
  function propose(from: string) {
    // Only the busy time a reset asked for (D-055) moves the slot: the first ten minutes after it. The fixture's busy times do not.
    const blocked = s.busyNow !== null && Date.parse(from) < Date.parse(s.busyNow.end) && Date.parse(from) + SLOT_MINUTES * 60_000 > Date.parse(s.busyNow.start);
    // Then into the day's hours (D-064, D-244): a start before them, or too late for ten minutes, moves to the next hours.
    const start = intoHours(blocked && s.busyNow ? s.busyNow.end : from);
    const energy = s.slotPick === "energy";
    const end = new Date(Date.parse(start) + SLOT_MINUTES * 60_000).toISOString();
    const offset = Math.round((Date.parse(`${parisDay(start)}T00:00:00Z`) - Date.parse(`${parisDay(clock.now())}T00:00:00Z`)) / 86_400_000);
    const reason = touches(Date.parse(start), Date.parse(end), lowEnergyOn(offset)) ? ("free" as const) : ("free_and_energy" as const);
    s.proposed = { start, end, ...(energy ? { reason } : {}) };
    s.dayState = "slot_proposed";
    emit("slot_proposed", { ...s.proposed, ruleVersion: SLOT_RULE_VERSION, ...(energy ? { energyRuleVersion: ENERGY_RULE_VERSION } : {}) }, "system", null);
  }

  /**
   * STUB of the slot sentence's facts after D-066 (D-245): never a missed slot; "now" once the slot's start has
   * come, else its start in Paris; `energy` only with the reason 'free_and_energy'.
   */
  function slotWords(): { proposedSlotLabel: string; energy: boolean } {
    const now = Date.parse(clock.now());
    const slot = s.proposed ?? { start: clock.now(), end: clock.now() };
    const isNow = Date.parse(slot.start) <= now && now < Date.parse(slot.end);
    return { proposedSlotLabel: isNow ? "now" : stubSlotLabel(slot.start, parisDay(clock.now())), energy: s.proposed?.reason === "free_and_energy" };
  }

  /** STUB of the template's slot sentence (contract section 9, D-066), with the stub's own opening. */
  function slotSentenceText(): string {
    const { proposedSlotLabel, energy } = slotWords();
    const opening = `Your neck and shoulders are tight again, ${MEMBER}.`;
    if (proposedSlotLabel === "now") return `${opening} Now it is a good moment! Let's start. You are available${energy ? " and have energy" : ""}!`;
    return `${opening} Your next free slot is ${proposedSlotLabel}${energy ? ", at a time when you usually have energy" : ""}: ${s.routine.exercises.length} exercises, ${SLOT_MINUTES} minutes.`;
  }

  function routineLines() {
    return s.routine.exercises.map((e) => ({ exerciseId: e.id, name: e.name, sets: e.target.sets, reps: e.target.reps }));
  }

  function today(): MemberToday {
    // As in the contract: the second slot is computed when the member's screen is opened. The fake's calendar is always free.
    if (s.dayState === "no_slot" || s.dayState === "slot_skipped") propose(clock.now());
    return {
      member: { firstName: MEMBER },
      history: [
        { ache: "neck", reportedOn: lastWednesday(s.day) },
        { ache: "shoulder", reportedOn: s.day },
      ],
      day: {
        state: s.dayState,
        skippedSlots: s.skipped,
        proposedSlot: s.proposed,
        slotSentence: {
          text: slotSentenceText(),
          source: "template",
          callId: SLOT_CALL_ID,
        },
      },
      routine: {
        id: s.routine.id,
        status: s.routine.status,
        decidedAt: s.routine.decidedAt,
        note: s.routine.note,
        exercises: routineLines(),
        traceOptIn: s.routine.traceOptIn,
      },
      // Both lists are empty when the circle is hidden (contract, section 10).
      circle: s.circleEnabled ? CIRCLE_NAMES.map((firstName, i) => ({ firstName, status: s.circle[i] })) : [],
      session: s.session,
      demo: { circlePageUrls: s.circleEnabled ? STUB_CIRCLE_TOKENS.map((token) => `/circle/${token}`) : [] },
      // Absent when the nudge is switched off; the text is rebuilt from the kind and the energy (contract, section 7).
      ...(s.nudgeDriver === "none"
        ? {}
        : { nudge: s.nudge ? { text: nudgeText(s.nudge.kind, s.nudge.energy, STUB_NUDGE_LINK), at: s.nudge.at, channel: s.nudge.channel, delivered: s.nudge.delivered } : null }),
    };
  }

  /** Stub of src/domain/judge.ts: a fault is a measure past its threshold by more than the margin. */
  function metForm(rep: RepResult, exercise: Exercise): boolean {
    return exercise.checkpoints.every((c) => {
      const value = rep.measurements[c.measure];
      if (value === undefined) return true;
      return c.limit === "max" ? value <= c.threshold + c.margin : value >= c.threshold - c.margin;
    });
  }

  function totals(): ExerciseTotal[] {
    const reps = [...s.reps.values()];
    return s.routine.exercises.map((e) => {
      const mine = reps.filter((r) => r.exerciseId === e.id);
      return { exerciseId: e.id, detected: mine.length, metForm: mine.filter((r) => metForm(r, e)).length, target: e.target.sets * e.target.reps };
    });
  }

  /** Stub of the berry rule in the contract, section 5, as berries-2 (D-051): the form share over the reps attempted. */
  function berries(t: ExerciseTotal[], circleJoined: boolean): BerryBreakdown {
    const detected = t.reduce((n, x) => n + x.detected, 0);
    if (detected === 0) return { showedUp: 0, form: 0, finished: 0, base: 0, boost: 0, total: 0, rewarded: true };
    const attempted = t.reduce((n, x) => n + Math.max(x.detected, x.target), 0);
    const met = t.reduce((n, x) => n + Math.min(x.metForm, x.target), 0);
    const form = Math.round((BERRIES.formMax * met) / attempted);
    const finished = t.every((x) => x.metForm >= x.target) ? BERRIES.finished : 0;
    const base = Math.min(BERRIES.cap, BERRIES.showedUp + form + finished);
    const total = circleJoined ? Math.round(base + base * BERRIES.circleBoost) : base;
    return { showedUp: BERRIES.showedUp, form, finished, base, boost: total - base, total, rewarded: true };
  }

  /**
   * Stub of GET /member/calendar (D-051, D-220): seven days from the stub's clock, today first. A stub
   * copy of the rule of D-127: busy as in the fixture, free the gaps of the window after now of at
   * least the slot's length.
   */
  function calendar(): MemberCalendar {
    const now = clock.now();
    const nowMs = Date.parse(now);
    const first = parisDay(now);
    const days = Array.from({ length: 7 }, (_, offset) => {
      const day = addDays(first, offset);
      const window = windowOn(day);
      // Clipped to the day's window, as the contract says (D-244): a busy time outside the hours is left out.
      const busy = busyOn(offset)
        .map((b) => ({ start: b.start < window.start ? window.start : b.start, end: b.end > window.end ? window.end : b.end }))
        .filter((b) => b.start < b.end);
      const free: { start: string; end: string }[] = [];
      let cursor = Date.parse(window.start);
      for (const b of [...busy, { start: window.end, end: window.end }]) {
        const start = Math.max(cursor, nowMs);
        if (Date.parse(b.start) - start >= SLOT_MINUTES * 60_000) free.push({ start: new Date(start).toISOString(), end: b.start });
        cursor = Math.max(cursor, Date.parse(b.end));
      }
      // The fake's SLOT_PICK=energy (D-053, D-223): its windows, clipped to the day's window. Otherwise no field.
      const lowEnergy = lowEnergyOn(offset)
        .map((w) => ({ start: w.start < window.start ? window.start : w.start, end: w.end > window.end ? window.end : w.end }))
        .filter((w) => w.start < w.end);
      const plannedSlot = s.slotPick === "energy" ? plannedOn(offset) : undefined;
      return { day, window, busy, free, ...(s.slotPick === "energy" ? { lowEnergy } : {}), ...(plannedSlot ? { plannedSlot } : {}) };
    });
    return { now, answeredBy: "fixture", days };
  }

  /** Stub of the comparison sentence: none unless a reset asked for one. */
  function comparison(): Scorecard["comparison"] {
    if (s.comparison === null || s.awarded === null) return null;
    const byModel = s.comparison === "model" || (typeof s.comparison === "number" && s.scorecardReads >= s.comparison);
    return byModel
      ? { text: "Stub comparison, written by the model.", source: "model", callId: null }
      : { text: "Stub comparison, written by the template.", source: "template", callId: null };
  }

  function scorecard(): Scorecard {
    return {
      today: s.awarded,
      earlierDays: [
        // berries-2 (D-051): these sets read as ended with "Finish set", so not finished.
        { day: addDays(s.day, -3), detected: 18, metForm: 11, target: 18, berries: 53, isSample: true },
        { day: addDays(s.day, -2), detected: 0, metForm: 0, target: 18, berries: 0, isSample: true },
        { day: addDays(s.day, -1), detected: 18, metForm: 13, target: 18, berries: 61, isSample: true },
      ],
      berryBalance: START_BALANCE + (s.awarded?.berries.total ?? 0),
      comparison: comparison(),
      physicianLogReady: s.awarded !== null,
      physicianLogSentAt: s.physicianLogSentAt,
    };
  }

  /** Stub of GET /member/physician-log: what was measured, per day and exercise. No sentence, no cause. */
  function physicianLog(): PhysicianLog {
    const reps = [...s.reps.values()];
    const sample = (day: string, met: number[], shrugs: number[]) => ({
      day,
      isSample: true,
      done: met.length > 0,
      exercises: EXERCISES.map((e, i) => ({
        exerciseId: e.id,
        detected: met.length > 0 ? 6 : 0,
        metForm: met[i] ?? 0,
        target: 6,
        faults: shrugs[i] ? [{ checkpointId: "shrug", count: shrugs[i], meanOffBy: 0.08 }] : [],
      })),
    });
    const today = {
      day: s.day,
      isSample: false,
      done: s.awarded !== null,
      exercises: totals().map((t) => {
        const exercise = s.routine.exercises.find((e) => e.id === t.exerciseId)!;
        const mine = reps.filter((r) => r.exerciseId === t.exerciseId);
        const faults = exercise.checkpoints.flatMap((c) => {
          const past = mine
            .map((r) => r.measurements[c.measure])
            .filter((v): v is number => v !== undefined && (c.limit === "max" ? v > c.threshold + c.margin : v < c.threshold - c.margin))
            .map((v) => Math.abs(v - c.threshold));
          return past.length > 0 ? [{ checkpointId: c.id, count: past.length, meanOffBy: past.reduce((a, b) => a + b, 0) / past.length }] : [];
        });
        return { ...t, faults };
      }),
    };
    const decided = s.routine.status === "validated" || s.routine.status === "changed";
    return {
      routine: { exercises: routineLines().map(({ exerciseId, sets, reps: n }) => ({ exerciseId, sets, reps: n })), status: s.routine.status, validatedBy: decided ? "Alan's medical team" : null },
      days: [sample(addDays(s.day, -3), [4, 3, 4], [2, 3, 2]), sample(addDays(s.day, -2), [], []), sample(addDays(s.day, -1), [5, 4, 4], [1, 2, 2]), today],
      // Only when the member has opted in to traces.
      flaggedRepIds: s.routine.traceOptIn ? reps.filter((r) => !metForm(r, s.routine.exercises.find((e) => e.id === r.exerciseId) ?? EXERCISES[0])).map((r) => r.repId) : [],
    };
  }

  /** Stub of GET /member/provenance: the events, the rule and the model call behind one thing on screen. */
  function provenance(subject: z.infer<typeof ProvenanceSubject>): Provenance {
    const of = (...types: EventType[]) => s.events.filter((e) => types.includes(e.type));
    switch (subject) {
      case "berries":
        return {
          events: of("circle_joined", "session_started", "set_recorded", "session_scored", "showed_up", "berries_awarded"),
          rule: { name: "Berry rule", versionId: BERRY_RULE_VERSION },
          modelCall: null,
        };
      case "totals":
        return { events: of("session_started", "set_recorded", "session_scored"), rule: { name: "Rep judgement, per exercise file", versionId: EXERCISES[0].version }, modelCall: null };
      case "slot": {
        const sentence = today().day.slotSentence;
        return {
          events: of("slot_proposed", "slot_skipped", "slot_accepted"),
          rule: { name: "Slot rule", versionId: SLOT_RULE_VERSION },
          // The fake calls no model. This is what a call that fell back to the template looks like.
          modelCall: {
            id: SLOT_CALL_ID,
            task: "slot_sentence",
            provider: "stub",
            model: "none",
            facts: {
              memberFirstName: MEMBER,
              aches: [
                { ache: "neck", reportedDayLabel: "Wednesday" },
                { ache: "shoulder", reportedDayLabel: "today" },
              ],
              // D-066: Tufi's sentence never mentions a missed slot.
              skippedSlotLabel: null,
              proposedSlotLabel: slotWords().proposedSlotLabel,
              exerciseCount: s.routine.exercises.length,
              minutes: SLOT_MINUTES,
              validated: s.routine.status === "validated",
              ...(slotWords().energy ? { energy: true as const } : {}),
            },
            output: sentence?.text ?? null,
            checkPassed: false,
            checkReason: "The stub calls no model, so the template wrote the sentence.",
            usedTemplate: true,
            latencyMs: null,
            createdAt: s.events[0]?.occurredAt ?? clock.now(),
          },
        };
      }
      case "comparison":
        return { events: of("session_scored", "berries_awarded"), rule: null, modelCall: null };
    }
  }

  function circleView(i: number): CircleView {
    const finished = s.dayState === "scored" || s.dayState === "berries_awarded";
    return {
      memberFirstName: MEMBER,
      invitation: s.circle[i],
      session: s.dayState === "session_active" ? "started" : finished ? "finished" : "not_started",
      showedUp: finished && s.reps.size > 0,
      canCheer: canCheer(i),
    };
  }

  function canCheer(i: number): boolean {
    const last = s.lastCheerAt[i];
    const waited = last === null || Date.parse(clock.now()) - last >= CHEER_INTERVAL_SECONDS * 1000;
    return s.circle[i] === "joined" && s.dayState === "session_active" && waited;
  }

  function invalid(what: string): StubResponse {
    return error(409, "invalid_transition", `${what} is not possible in the state ${s.dayState}.`);
  }

  function handle(method: "GET" | "POST", path: string[], body: unknown, query: URLSearchParams = new URLSearchParams()): StubResponse {
    const route = `${method} /${path.join("/")}`;

    if (path[0] === "circle" && path[1]) {
      if (!s.circleEnabled) return error(404, "not_found", "Not found.");
      const i = STUB_CIRCLE_TOKENS.indexOf(path[1] as (typeof STUB_CIRCLE_TOKENS)[number]);
      if (i < 0) return error(404, "not_found", "Unknown link.");
      const action = path[2];
      if (method === "GET" && !action) return ok(CircleView, circleView(i));
      if (method === "POST" && (action === "accept" || action === "decline")) {
        if (s.circle[i] !== "invited") return error(409, "invalid_transition", "There is no open invitation.");
        s.circle[i] = action === "accept" ? "joined" : "declined";
        emit(action === "accept" ? "circle_joined" : "circle_declined", { invitationId: s.invitationId }, "circle", CIRCLE_IDS[i]);
        return done;
      }
      if (method === "POST" && action === "cheer") {
        if (!canCheer(i) || !s.session) return error(409, "refused", "A cheer is not possible now.");
        s.lastCheerAt[i] = Date.parse(clock.now());
        s.session = { ...s.session, lastCheer: { at: clock.now(), fromFirstName: CIRCLE_NAMES[i] } };
        emit("cheer_sent", { invitationId: s.invitationId, sessionId: s.session.id }, "circle", CIRCLE_IDS[i]);
        return done;
      }
      return error(404, "not_found", route);
    }

    if (path[0] === "reviewer" && path[1] === "queue" && path[2]) {
      const request = s.requests.find((r) => r.id === path[2]);
      if (!request) return error(404, "not_found", "Unknown request.");
      if (method !== "POST" || (path[3] !== "approve" && path[3] !== "change")) return error(404, "not_found", route);
      if (request.status !== "pending") return error(409, "invalid_transition", "This request is already decided.");
      if (path[3] === "approve") {
        request.status = "approved";
        s.routine.status = "validated";
        emitRoutine("routine_validated", { requestId: request.id, reviewerId: REVIEWER_ID }, "reviewer", REVIEWER_ID);
      } else {
        const parsed = ReviewerChangeBody.safeParse(body);
        if (!parsed.success) return error(422, "invalid_body", parsed.error.message);
        // A reviewer may only remove an exercise or lower its reps, and something has to change.
        const before = new Map(s.routine.exercises.map((e) => [e.id, e]));
        const kept = parsed.data.exercises;
        const allowed = kept.every((k) => {
          const was = before.get(k.exerciseId);
          return was !== undefined && k.sets === was.target.sets && k.reps <= was.target.reps;
        });
        const distinct = new Set(kept.map((k) => k.exerciseId)).size === kept.length;
        const changed = allowed && (kept.length < before.size || kept.some((k) => k.reps < before.get(k.exerciseId)!.target.reps));
        if (!allowed || !distinct || !changed || kept.length === 0) return error(422, "invalid_body", "A change may only remove an exercise or lower its reps.");
        s.routine.exercises = kept.map((k) => ({ ...before.get(k.exerciseId)!, target: { sets: k.sets, reps: k.reps } }));
        s.routine.status = "changed";
        s.routine.note = parsed.data.note;
        request.status = "changed";
        request.note = parsed.data.note;
        request.exercises = routineLines();
        emitRoutine("routine_changed", { requestId: request.id, reviewerId: REVIEWER_ID, exercises: kept, note: parsed.data.note }, "reviewer", REVIEWER_ID);
      }
      request.decidedAt = clock.now();
      request.reviewerId = REVIEWER_ID;
      s.routine.decidedAt = request.decidedAt;
      return done;
    }

    // STUB (task 3.8): the trace of a flagged rep, only while the member is opted in, as the real route.
    // STUB (D-061): the member's own route answers the same; the fake has one member, so every rep is theirs.
    if (method === "GET" && path.length === 4 && (path[0] === "reviewer" || path[0] === "member") && path[1] === "reps" && path[3] === "trace") {
      const rep = s.reps.get(path[2]);
      if (!rep?.trace || !s.routine.traceOptIn) return error(404, "not_found", "There is no trace for this rep.");
      return ok(Trace, rep.trace);
    }

    switch (route) {
      // STUB (D-061): the member's own flagged reps, the reviewer's list for the fake's one member.
      case "GET /member/flagged-reps":
      case "GET /reviewer/flagged-reps": {
        // STUB (task 3.8): the reps kept with a trace, while the member is opted in. The real route judges
        // the measurements again; the fake takes the fault the browser sent.
        // The cue is the checkpoint's in the fake's own exercises, absent when they have no such checkpoint (D-051).
        const kept = s.routine.traceOptIn ? [...s.reps.values()].filter((r) => r.trace && r.faults[0]) : [];
        const cueOf = (exerciseId: string, checkpointId: string) =>
          (s.routine.exercises.find((e) => e.id === exerciseId) ?? EXERCISES.find((e) => e.id === exerciseId))?.checkpoints.find((c) => c.id === checkpointId)?.cue.text;
        return ok(
          z.array(FlaggedRep),
          kept.map((r) => {
            const cue = cueOf(r.exerciseId, r.faults[0].checkpointId);
            return { repId: r.repId, exerciseId: r.exerciseId, checkpointId: r.faults[0].checkpointId, offBy: r.faults[0].offBy, ...(cue === undefined ? {} : { cue }) };
          }),
        );
      }

      case "POST /member/routine/send":
        // Nothing is queued before this tap.
        if (s.routine.status !== "drafted") return error(409, "invalid_transition", "The routine was already sent.");
        s.routine.status = "sent";
        s.requests.push({ id: crypto.randomUUID(), routineId: s.routine.id, status: "pending", requestedAt: clock.now(), decidedAt: null, reviewerId: null, note: null, exercises: routineLines() });
        emitRoutine("routine_sent", { requestId: s.requests.at(-1)!.id }, "member", MEMBER_ID);
        return done;

      case "POST /member/trace-opt-in": {
        const parsed = TraceOptInBody.safeParse(body);
        if (!parsed.success) return error(422, "invalid_body", parsed.error.message);
        s.routine.traceOptIn = parsed.data.enabled;
        append(s, "member", MEMBER_ID, "trace_opt_in_set", { enabled: parsed.data.enabled }, "member", MEMBER_ID, clock.now());
        return done;
      }

      case "GET /reviewer/queue":
        return ok(z.array(ValidationRequest), s.requests);

      case "GET /demo/open-member": {
        // STUB (D-062, D-239): with MEMBER_OPEN the member's cookie, as the sign-in gives it, and a 303 to `next`.
        if (!(settings.memberOpen?.() ?? false)) return error(404, "not_found", "Not found.");
        return { status: 303, body: null, location: safeNext(query.get("next")), setCookie: `${STUB_ACCOUNT_COOKIE}=${MEMBER_ID}.stub-signature; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200` };
      }

      case "GET /member/today":
        return ok(MemberToday, today());

      case "POST /member/slot/accept":
        if (s.dayState !== "slot_proposed") return invalid("Accepting a slot");
        s.dayState = "circle_suggested";
        emit("slot_accepted", { start: s.proposed?.start });
        return done;

      case "POST /member/slot/skip":
        if (s.dayState !== "slot_proposed" || !s.proposed) return invalid("Skipping a slot");
        s.skipped = [...s.skipped, { start: s.proposed.start }];
        emit("slot_skipped", { start: s.proposed.start, reason: "declined" });
        propose(s.proposed.end);
        return done;

      case "POST /member/circle/invite":
        if (!s.circleEnabled) return error(404, "not_found", "Not found.");
        if (s.dayState !== "circle_suggested") return invalid("Asking the circle");
        s.dayState = "circle_invited";
        s.circle = ["invited", "invited", "invited"];
        emit("circle_invited", { invitationId: s.invitationId });
        return done;

      case "POST /member/session/start": {
        if (!SessionStartBody.safeParse(body).success) return error(422, "invalid_body", "Expected { scorer }.");
        // A further session the same day (from berries_awarded) is not built in the fake.
        // From slot_proposed the member starts without accepting: no slot_accepted is written (D-055).
        if (s.dayState !== "slot_proposed" && s.dayState !== "circle_suggested" && s.dayState !== "circle_invited") return invalid("Starting a session");
        s.dayState = "session_active";
        s.session = { id: crypto.randomUUID(), lastCheer: null };
        s.sessionScorer = SessionStartBody.parse(body).scorer;
        s.recordedSets = [];
        emit("session_started", { sessionId: s.session.id, routineId: s.routine.id, scorer: s.sessionScorer, rewarded: true });
        return ok(SessionStartResponse, { sessionId: s.session.id, exercises: s.routine.exercises });
      }

      case "GET /member/session":
        // The session running now, or null (D-048). STUB: the real route is the backend lane's.
        if (s.dayState !== "session_active" || !s.session) return ok(MemberSession, null);
        return ok(MemberSession, { sessionId: s.session.id, scorer: s.sessionScorer, exercises: s.routine.exercises, recordedSets: s.recordedSets });

      case "POST /member/session/sets": {
        const parsed = SessionSetBody.safeParse(body);
        if (!parsed.success) return error(422, "invalid_body", parsed.error.message);
        if (s.dayState !== "session_active" || parsed.data.sessionId !== s.session?.id) return invalid("Recording a set");
        // A repeated rep id is ignored, so a retry cannot count twice.
        // A trace is kept only for a flagged rep of a member who opted in, as the real route does.
        for (const { trace, ...rep } of parsed.data.reps)
          if (!s.reps.has(rep.repId)) s.reps.set(rep.repId, s.routine.traceOptIn && rep.faults.length > 0 && trace ? { ...rep, trace } : rep);
        if (!s.recordedSets.some((r) => r.exerciseId === parsed.data.exerciseId && r.setIndex === parsed.data.setIndex))
          s.recordedSets = [...s.recordedSets, { exerciseId: parsed.data.exerciseId, setIndex: parsed.data.setIndex }];
        emit("set_recorded", { sessionId: parsed.data.sessionId, exerciseId: parsed.data.exerciseId, setIndex: parsed.data.setIndex, repIds: parsed.data.reps.map((r) => r.repId), frameRate: parsed.data.frameRate });
        return done;
      }

      case "POST /member/session/finish": {
        const parsed = SessionFinishBody.safeParse(body);
        if (!parsed.success) return error(422, "invalid_body", parsed.error.message);
        if (s.dayState !== "session_active" || parsed.data.sessionId !== s.session?.id) return invalid("Finishing a session");
        const t = totals();
        const circleJoined = s.circle.includes("joined");
        s.awarded = { totals: t, berries: berries(t, circleJoined), circleJoined };
        s.dayState = "berries_awarded";
        emit("session_scored", { sessionId: parsed.data.sessionId, reason: parsed.data.reason });
        if (s.reps.size > 0) emit("showed_up", { sessionId: parsed.data.sessionId }, "system", null);
        emit("berries_awarded", { sessionId: parsed.data.sessionId, breakdown: s.awarded.berries, ruleVersion: BERRY_RULE_VERSION }, "system", null);
        return ok(Scorecard, scorecard());
      }

      case "GET /member/scorecard":
        if (s.awarded !== null) s.scorecardReads += 1;
        return ok(Scorecard, scorecard());

      case "GET /member/physician-log":
        return ok(PhysicianLog, physicianLog());

      case "POST /member/physician-log/send":
        // Nothing leaves the app: the recipient is simulated, and the send is one recorded event.
        s.physicianLogSentAt = clock.now();
        append(s, "member", MEMBER_ID, "physician_log_sent", { recipient: "simulated" }, "member", MEMBER_ID, clock.now());
        return done;

      case "GET /member/calendar":
        return ok(MemberCalendar, calendar());

      case "GET /member/provenance": {
        const subject = ProvenanceSubject.safeParse(query.get("subject"));
        if (!subject.success) return error(422, "invalid_body", "subject must be berries, totals, slot or comparison.");
        return ok(Provenance, provenance(subject.data));
      }

      case "POST /demo/accounts": {
        // D-049: behind the demo key, and no account id. The open GET is gone.
        const asked = DemoAccountsBody.safeParse(body);
        if (!asked.success) return error(422, "invalid_body", "Expected { key }.");
        // D-074: no key needed while MEMBER_OPEN is on; a key that is given must still be right.
        if (asked.data.key === undefined ? !memberOpen() : asked.data.key !== STUB_DEMO_KEY) return error(403, "refused", "The key was not accepted.");
        return ok(DemoAccounts, {
          member: { firstName: MEMBER },
          reviewer: { firstName: STUB_REVIEWER_NAME },
          circle: s.circleEnabled ? CIRCLE_NAMES.map((firstName, i) => ({ firstName, url: `/circle/${STUB_CIRCLE_TOKENS[i]}` })) : [],
        });
      }

      case "POST /demo/sign-in": {
        // D-049: the server sets the cookie. The stub's "signature" is a fixed word: the stub's member
        // and reviewer routes do not check who is calling, so this cookie only shows the browser's side.
        const asked = DemoSignInBody.safeParse(body);
        if (!asked.success) return error(422, "invalid_body", "Expected { key, role }.");
        if (asked.data.key !== STUB_DEMO_KEY) return error(403, "refused", "The key was not accepted.");
        const { role } = asked.data;
        const signedIn = ok(DemoSignInResponse, { role, firstName: role === "member" ? MEMBER : STUB_REVIEWER_NAME });
        return { ...signedIn, setCookie: `${STUB_ACCOUNT_COOKIE}=${role === "member" ? MEMBER_ID : REVIEWER_ID}.stub-signature; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200` };
      }

      case "POST /demo/nudge": {
        // STUB (D-054, D-226): the real route sends through the nudge channel. The fake sends nothing.
        const key = DemoResetBody.safeParse(body);
        if (!key.success) return error(422, "invalid_body", "Expected { key }.");
        if (key.data.key !== STUB_DEMO_KEY) return error(409, "refused", "The key was not accepted.");
        if (s.nudgeDriver === "none") return error(404, "not_found", "Not found.");
        today(); // the day's slot is proposed when the day is read, as for the member's screen
        // D-055: both texts say "free now", so a slot that is not now is refused: nothing sent, stored or written.
        if (s.proposed && Date.parse(s.proposed.start) > Date.parse(clock.now())) return error(409, "not_free_now", "The member is not free now.");
        // D-066: always the everyday text; the `missed` kind stays in the schema for events already stored.
        const kind = "daily" as const;
        const energy = s.proposed?.reason === "free_and_energy";
        const went = s.nudgeDriver === "whatsapp" ? { channel: "whatsapp" as const, delivered: true } : { channel: "page" as const, delivered: s.nudgeDriver === "page" };
        s.nudge = { kind, energy, at: clock.now(), ...went };
        emit("nudge_sent", { kind, energy, ...went }, "system", null);
        return ok(NudgeResult, { kind, energy, ...went, text: nudgeText(kind, energy, STUB_NUDGE_LINK) });
      }

      case "POST /demo/reset": {
        const key = DemoResetBody.safeParse(body);
        if (!key.success) return error(422, "invalid_body", "Expected { key }.");
        // D-074: no key needed while MEMBER_OPEN is on (403 otherwise); a key that is given must still be right.
        if (key.data.key === undefined && !memberOpen()) return error(403, "refused", "The key was not accepted.");
        if (key.data.key !== undefined && key.data.key !== STUB_DEMO_KEY) return error(409, "refused", "The key was not accepted.");
        const options = StubResetOptions.safeParse(body);
        const stub = options.success ? (options.data.stub ?? {}) : {};
        clockShiftMs = stub.at ? Date.parse(stub.at) - Date.parse(realClock.now()) : 0;
        s = fresh(stub);
        return done;
      }

      default:
        return error(404, "not_found", `The stub has no route ${route}.`);
    }
  }

  /** For tests: the fake's event log. */
  const events = (): readonly Event[] => s.events;
  return { handle, events };
}

export type StubBackend = ReturnType<typeof createStubBackend>;
