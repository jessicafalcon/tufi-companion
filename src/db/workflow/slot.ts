// The slot steps of the day: propose, skip and accept. Each reads the calendar,
// runs the slot rule, and writes its events in one transaction on the day's stream.
import { dayStreamId, type CalendarAdapter, type Clock, type EnergyRules, type Interval, type SlotRules, type WearableAdapter } from "@/contract";
import { energyAhead, energyReadsFrom } from "@/domain/energy";
import { foldDay, type DayView } from "@/domain/fold";
import { nextSlot, slotHorizon } from "@/domain/slot";
import { parisDay, toMillis } from "@/domain/time";
import { loadEnergyRules, loadSlotRules, type Versioned } from "../data-files";
import { readStream, withStream, type Database, type OpenStream } from "../event-store";

export type SlotDeps = {
  database: Database;
  clock: Clock;
  calendar: CalendarAdapter;
  /** Defaults to data/slot-rules.json. */
  slotRules?: Versioned<SlotRules>;
} & EnergyDeps;

/** How the slot is picked (D-053). Left out, it is 'now': the wearable is not read and no reason is written. */
export type EnergyDeps = {
  slotPick?: SlotPick;
  /** Read only with `slotPick: 'energy'`. Left out, there are no nights. */
  wearable?: WearableAdapter;
  /** Defaults to data/energy-rules.json. */
  energyRules?: Versioned<EnergyRules>;
};
export type SlotPick = "now" | "energy";

/** SLOT_PICK: 'now' (the default, also when unset or empty) or 'energy'. */
export function slotPickFrom(env: Record<string, string | undefined> = process.env): SlotPick {
  const pick = env.SLOT_PICK || "now";
  if (pick !== "now" && pick !== "energy") throw new Error(`SLOT_PICK="${pick}" is not a way to pick. Use "now" or "energy".`);
  return pick;
}

/**
 * With `slotPick: 'energy'`: the low-energy windows of today and the days after it, `days` in all,
 * and the version of the rule that gave them. Null with 'now': neither the wearable nor the rules are read.
 */
export async function readEnergy(deps: EnergyDeps, memberId: string, now: string, days: number): Promise<{ windows: Interval[][]; versionId: string } | null> {
  if ((deps.slotPick ?? "now") !== "energy") return null;
  const rules = deps.energyRules ?? loadEnergyRules();
  const today = parisDay(now);
  const nights = deps.wearable ? await deps.wearable.readNights(memberId, energyReadsFrom(rules.data, today), today) : [];
  return { windows: energyAhead({ nights, rules: rules.data, today, days }).map((day) => day.windows), versionId: rules.versionId };
}

type Prepared = {
  now: string;
  rules: Versioned<SlotRules>;
  busy: Awaited<ReturnType<CalendarAdapter["getBusy"]>>;
  /** Only in energy mode. */
  energy: { today: Interval[]; tomorrow: Interval[]; versionId: string } | null;
};

/** Reads the calendar, and in energy mode the wearable, before the transaction opens, so no lock is held during a network call. */
async function prepare(deps: SlotDeps, memberId: string): Promise<Prepared> {
  const now = deps.clock.now();
  const rules = deps.slotRules ?? loadSlotRules();
  const busy = await deps.calendar.getBusy(memberId, now, slotHorizon(rules.data, now));
  const read = await readEnergy(deps, memberId, now, 2);
  return { now, rules, busy, energy: read && { today: read.windows[0], tomorrow: read.windows[1], versionId: read.versionId } };
}

/** Writes `slot_proposed` for the next free slot, if the rule finds one. */
async function propose(stream: OpenStream, { now, rules, busy, energy }: Prepared): Promise<void> {
  const slot = nextSlot({ rules: rules.data, now, busy, skipped: foldDay(stream.events).skippedSlots, ...(energy && { energy }) });
  if (!slot) return;
  await stream.append({
    type: "slot_proposed",
    payload: {
      start: slot.start,
      end: slot.end,
      ruleVersion: rules.versionId,
      // Only in energy mode (D-053): why this slot, and the version of the rule whose windows were read.
      ...(energy && { reason: slot.reason, energyRuleVersion: energy.versionId }),
    },
    actor: "system",
    actorId: null,
  });
}

const dayRef = (memberId: string, now: string) => ({ stream: "day" as const, streamId: dayStreamId(memberId, parisDay(now)) });

/** A slot proposed for a later time whose end has passed. A slot proposed as "now" never has (D-123). */
const hasPassed = (day: DayView, now: string): day is DayView & { proposedSlot: NonNullable<DayView["proposedSlot"]> } =>
  day.state === "slot_proposed" && day.proposedSlot !== null && !day.proposedSlot.isNow && toMillis(day.proposedSlot.end) <= toMillis(now);

/**
 * Makes sure the day has a current slot. Called when the member's screen is read.
 * - No slot yet, or the last one was skipped: proposes the next free one.
 * - A slot proposed for a later time whose end has passed: writes `slot_skipped` (reason 'passed') and proposes again.
 * - A slot proposed as "now" does not pass (D-123): it stays proposed until the member accepts or declines it.
 * - Any later state: writes nothing.
 */
export async function ensureSlot(deps: SlotDeps, memberId: string): Promise<DayView> {
  // The screen polls this once a second. Most reads have nothing to propose: they take no lock
  // and do not ask the calendar, which with the Google driver is a network call.
  const now = deps.clock.now();
  const current = foldDay(await readStream(deps.database, dayRef(memberId, now)));
  if (!hasPassed(current, now) && current.state !== "no_slot" && current.state !== "slot_skipped") return current;

  const prepared = await prepare(deps, memberId);
  return withStream(deps.database, dayRef(memberId, prepared.now), deps.clock, async (stream) => {
    const day = foldDay(stream.events);
    if (hasPassed(day, prepared.now)) {
      await stream.append({
        type: "slot_skipped",
        payload: { start: day.proposedSlot.start, reason: "passed" },
        actor: "system",
        actorId: null,
      });
      await propose(stream, prepared);
    } else if (day.state === "no_slot" || day.state === "slot_skipped") {
      await propose(stream, prepared);
    }
    return foldDay(stream.events);
  });
}

/** The member declines the proposed slot: `slot_skipped`, then the next `slot_proposed`, in one request. */
export async function skipSlot(deps: SlotDeps, memberId: string): Promise<DayView> {
  const prepared = await prepare(deps, memberId);
  return withStream(deps.database, dayRef(memberId, prepared.now), deps.clock, async (stream) => {
    const proposed = foldDay(stream.events).proposedSlot;
    await stream.append({
      type: "slot_skipped",
      // When no slot is proposed the transition check refuses; the start is then never stored.
      payload: { start: proposed?.start ?? prepared.now, reason: "declined" },
      actor: "member",
      actorId: memberId,
    });
    await propose(stream, prepared);
    return foldDay(stream.events);
  });
}

/** The member's tap on the proposed slot: `slot_accepted`. Tufi then suggests asking the circle (D-034). */
export async function acceptSlot(deps: Pick<SlotDeps, "database" | "clock">, memberId: string): Promise<DayView> {
  const now = deps.clock.now();
  return withStream(deps.database, dayRef(memberId, now), deps.clock, async (stream) => {
    const proposed = foldDay(stream.events).proposedSlot;
    await stream.append({
      type: "slot_accepted",
      payload: { start: proposed?.start ?? now },
      actor: "member",
      actorId: memberId,
    });
    return foldDay(stream.events);
  });
}
