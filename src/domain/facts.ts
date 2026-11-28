// The facts a sentence is written from (docs/contract.md, section 9). Pure.
// The rules produce the facts; a template or a model only puts them into words,
// and the output check later rejects any number or name that is not in them.
import type { Ache, ComparisonFacts, Day, Instant, Scorecard, SlotFacts, SlotReason } from "@/contract";
import type { DayView } from "./fold";
import { dayLabel, parisDay, slotLabel, toMillis } from "./time";

export type SlotFactsInput = {
  memberFirstName: string;
  history: readonly { ache: Ache; reportedOn: Day }[];
  /** `skippedSlots` is no longer read (D-066); it stays so the callers pass the day as they did. */
  day: Pick<DayView, "skippedSlots"> & { proposedSlot: { start: Instant; end: Instant; ruleVersion?: string; isNow?: boolean; reason?: SlotReason } | null };
  now: Instant;
  exerciseCount: number;
  /** The slot's length, from data/slot-rules.json. */
  minutes: number;
  validated: boolean;
};

/** Null when no slot is proposed: there is then nothing to say. */
export function slotFacts(input: SlotFactsInput): SlotFacts | null {
  const { proposedSlot } = input.day;
  if (!proposedSlot || input.exerciseCount < 1) return null;
  const today = parisDay(input.now);
  const now = toMillis(input.now);
  // A slot proposed as "now" stays "now" until the member answers it, also after its ten minutes (D-123).
  const isNow = proposedSlot.isNow === true || (toMillis(proposedSlot.start) <= now && now < toMillis(proposedSlot.end));
  return {
    memberFirstName: input.memberFirstName,
    aches: input.history.map((h) => ({ ache: h.ache, reportedDayLabel: dayLabel(h.reportedOn, today) })),
    // Tufi's sentence never mentions a missed or declined slot (D-066). The skipped slots stay in the day's events.
    skippedSlotLabel: null,
    proposedSlotLabel: isNow ? "now" : slotLabel(proposedSlot.start, today),
    exerciseCount: input.exerciseCount,
    minutes: input.minutes,
    validated: input.validated,
    // Only that energy was considered. No sleep time or number is ever a fact (D-053).
    // Absent otherwise, so the facts of a slot picked without energy are what they were.
    ...(proposedSlot.reason === "free_and_energy" && { energy: true as const }),
  };
}

/** Null until today has a scored session: there is then nothing to compare. */
export function comparisonFacts(card: Pick<Scorecard, "today" | "earlierDays">, today: Day): ComparisonFacts | null {
  if (!card.today) return null;
  const sum = card.today.totals.reduce(
    (s, t) => ({ detected: s.detected + t.detected, metForm: s.metForm + t.metForm, target: s.target + t.target }),
    { detected: 0, metForm: 0, target: 0 },
  );
  return {
    today: { ...sum, berries: card.today.berries.total, circleJoined: card.today.circleJoined },
    earlierDays: card.earlierDays.map((d) => ({
      dayLabel: dayLabel(d.day, today),
      detected: d.detected,
      metForm: d.metForm,
      target: d.target,
      isSample: d.isSample,
    })),
  };
}
