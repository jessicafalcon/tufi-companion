// Where each block of the week grid goes (D-051, D-220, D-242). Presentation only: the busy and free times
// are the route's (the rule of D-127), the slot is /member/today's (its missed slots are not drawn, D-066), each day's window
// is the route's (D-064). This file only places them on the grid: one time axis for the seven columns, from
// the earliest window start to the latest window end, in clock minutes in Paris; each block's label; its order.
import type { DayState, MemberCalendar, MemberToday } from "@/contract";
import { parisClockMinutes, shortDayLabel, timeLabel } from "../../_lib/format";
import { LOW_ENERGY_BLOCK_TEXT, OFF_HOURS_TEXT, PLANNED_BLOCK_TEXT } from "../../_lib/texts";

/** The day states in which the week is shown. From `session_active` on it is not. */
export const WEEK_STATES: readonly DayState[] = ["slot_proposed", "circle_suggested", "circle_invited"];

export const weekShownIn = (state: DayState): boolean => WEEK_STATES.includes(state);

export type BlockKind = "offHours" | "busy" | "free" | "lowEnergy" | "planned" | "suggested";

/** The words of each block's label, and of the legend for the four kinds of D-220. */
export const BLOCK_WORDS: Record<BlockKind, string> = { offHours: OFF_HOURS_TEXT, busy: "Busy", free: "Available", lowEnergy: LOW_ENERGY_BLOCK_TEXT, planned: PLANNED_BLOCK_TEXT, suggested: "Suggested slot" };

export type WeekBlock = {
  kind: BlockKind;
  /** As drawn: clipped to the day's window. */
  start: string;
  end: string;
  /** Shares of the week's axis, from its start: 0 is the earliest window start of the week, 1 the latest window end (D-242). */
  top: number;
  height: number;
  /** "Busy 09:00 to 09:45". The hours of lower energy carry no clock time: "Lower energy" (D-223), nor the hours outside the day's window: "Outside your hours" (D-242). A planned slot carries its start: "Planned 08:30" (D-225). */
  label: string;
};

export type WeekColumn = { day: string; heading: string; blocks: WeekBlock[] };

/** The hour labels, every two hours from the axis start, each at its share of the axis (D-242). */
export type WeekHour = { label: string; at: number };

/** `offHours`: whether some day's window is shorter than the axis, so the grid draws hours outside it (D-242). */
export type WeekLayout = { columns: WeekColumn[]; hours: WeekHour[]; offHours: boolean };

const HOUR_STEP_MINUTES = 120;

type Span = { start: number; end: number };
/** The week's axis, in clock minutes in Paris from a day's midnight: 420 is 07:00 (D-242). */
type Axis = { from: number; to: number };

/** A span of instants as clock minutes in Paris from the midnight of `day`, so a clock change draws no gap. */
const clockSpan = (s: Span, day: string): Axis => ({ from: parisClockMinutes(new Date(s.start).toISOString(), day), to: parisClockMinutes(new Date(s.end).toISOString(), day) });

function labelOf(kind: BlockKind, startIso: string, endIso: string): string {
  if (kind === "lowEnergy" || kind === "offHours") return BLOCK_WORDS[kind];
  if (kind === "planned") return `${BLOCK_WORDS[kind]} ${timeLabel(startIso)}`;
  return `${BLOCK_WORDS[kind]} ${timeLabel(startIso)} to ${timeLabel(endIso)}`;
}

/** A block clipped to its day's window, at its place on the week's axis. */
function place(kind: BlockKind, span: Span, window: Span, day: string, axis: Axis): WeekBlock | null {
  const start = Math.max(span.start, window.start);
  const end = Math.min(span.end, window.end);
  if (end <= start) return null;
  const startIso = new Date(start).toISOString();
  const endIso = new Date(end).toISOString();
  const clock = clockSpan({ start, end }, day);
  const length = axis.to - axis.from;
  return { kind, start: startIso, end: endIso, top: (clock.from - axis.from) / length, height: (clock.to - clock.from) / length, label: labelOf(kind, startIso, endIso) };
}

/** The parts of the axis before the day's window and after it (D-242), drawn first, under everything. */
function offHoursOf(window: Span, day: string, axis: Axis): WeekBlock[] {
  const own = clockSpan(window, day);
  const length = axis.to - axis.from;
  const block = (from: number, to: number, start: number): WeekBlock => {
    const startIso = new Date(start).toISOString();
    const endIso = new Date(start + (to - from) * 60_000).toISOString();
    return { kind: "offHours", start: startIso, end: endIso, top: (from - axis.from) / length, height: (to - from) / length, label: labelOf("offHours", startIso, endIso) };
  };
  return [
    ...(own.from > axis.from ? [block(axis.from, own.from, window.start - (own.from - axis.from) * 60_000)] : []),
    ...(own.to < axis.to ? [block(own.to, axis.to, window.end)] : []),
  ];
}

/** The week's axis: the earliest window start to the latest window end, in clock minutes in Paris (D-242). */
export function weekAxis(calendar: MemberCalendar): Axis {
  const spans = calendar.days.map((d) => clockSpan(span(d.window), d.day));
  return { from: Math.min(...spans.map((s) => s.from)), to: Math.max(...spans.map((s) => s.to)) };
}

const clockLabel = (minutes: number): string => `${String(Math.floor(minutes / 60) % 24).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;

const span = (i: { start: string; end: string }): Span => ({ start: Date.parse(i.start), end: Date.parse(i.end) });

/**
 * The suggested slot as drawn. A slot whose start is not later than the screen's clock (the "now"
 * slot, the test of D-217) runs from the clock for the slot's length, so it never sits in the past.
 */
export function suggestedSpan(slot: { start: string; end: string } | null, now: string): Span | null {
  if (!slot) return null;
  const { start, end } = span(slot);
  const clock = Date.parse(now);
  return start > clock ? { start, end } : { start: clock, end: clock + (end - start) };
}

export function weekLayout({
  calendar,
  day,
  now,
}: {
  calendar: MemberCalendar;
  day: Pick<MemberToday["day"], "proposedSlot">;
  /** The screen's clock: the instant /member/today was last read. */
  now: string;
}): WeekLayout {
  const suggested = suggestedSpan(day.proposedSlot, now);

  const axis = weekAxis(calendar);
  const columns = calendar.days.map((d, i): WeekColumn => {
    const window = span(d.window);
    const at = (kind: BlockKind, s: Span) => place(kind, s, window, d.day, axis);
    const busy = d.busy.map((b) => at("busy", span(b)));
    const free = d.free.map((f) => at("free", span(f)));
    const lowEnergy = (d.lowEnergy ?? []).map((l) => at("lowEnergy", span(l)));
    const blocks = [
      // The hours outside the day's own window (D-064, D-242): first, under everything.
      ...offHoursOf(window, d.day, axis),
      // The hours of lower energy go over the free time and under the busy time (D-223). A day without
      // them keeps the order of D-220.
      ...(lowEnergy.length > 0 ? [...free, ...lowEnergy, ...busy] : [...busy, ...free]),
      // The planned slot (D-054, D-225), under the suggested slot. The missed slots are not drawn (D-066, D-245).
      d.plannedSlot ? at("planned", span(d.plannedSlot)) : null,
      suggested ? at("suggested", suggested) : null,
    ].filter((b): b is WeekBlock => b !== null);
    return { day: d.day, heading: i === 0 ? `Today ${Number(d.day.slice(8))}` : shortDayLabel(d.day), blocks };
  });

  const hours: WeekHour[] = [];
  for (let m = axis.from; m <= axis.to; m += HOUR_STEP_MINUTES) hours.push({ label: clockLabel(m), at: (m - axis.from) / (axis.to - axis.from) });
  return { columns, hours, offHours: columns.some((c) => c.blocks.some((b) => b.kind === "offHours")) };
}

/**
 * Whether the calendar shows the member busy at the moment it was read (D-055, D-228): `now` lies inside
 * one of today's busy intervals. With no calendar (not read, or the read failed) the member is not taken as busy.
 */
export function busyAtRead(calendar: MemberCalendar | null): boolean {
  if (!calendar) return false;
  const now = Date.parse(calendar.now);
  return (calendar.days[0]?.busy ?? []).some((b) => Date.parse(b.start) <= now && now < Date.parse(b.end));
}

/** Whether any day of the week has a planned slot. */
export const hasPlanned = (calendar: MemberCalendar): boolean => calendar.days.some((d) => d.plannedSlot !== undefined);

/** Whether any day of the week has hours of lower energy: the legend then says what the colour means. */
export const hasLowEnergy = (calendar: MemberCalendar): boolean => calendar.days.some((d) => (d.lowEnergy?.length ?? 0) > 0);
