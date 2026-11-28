// GET /api/member/calendar (D-051): the member's busy and free times for today and the next six days.
// Not polled. One calendar read, from today's window start to the seventh day's window end; the
// rule in src/domain/week.ts does the rest. Start and end only, parsed with the contract's strict
// schema before it leaves (D-127).
import { MemberCalendar, type CalendarReader, type Clock, type SlotRules } from "@/contract";
import { WEEK_DAYS, weekCalendar, weekRange } from "@/domain/week";
import { loadSlotRules, type Versioned } from "../data-files";
import { readEnergy, type EnergyDeps } from "./slot";

export type CalendarDeps = { clock: Clock; calendar: CalendarReader; slotRules?: Versioned<SlotRules> } & EnergyDeps;

export async function memberCalendar(deps: CalendarDeps, memberId: string): Promise<MemberCalendar> {
  const now = deps.clock.now();
  const rules = (deps.slotRules ?? loadSlotRules()).data;
  const range = weekRange(rules, now);
  const { busy, answeredBy } = await deps.calendar.readBusy(memberId, range.start, range.end);
  // Only with SLOT_PICK=energy (D-053): each day's low-energy windows. Today's from last night; a later day's from the usual night.
  const energy = await readEnergy(deps, memberId, now, WEEK_DAYS);
  const parsed = MemberCalendar.safeParse({ now, answeredBy, days: weekCalendar({ rules, now, busy, ...(energy && { lowEnergy: energy.windows }) }) });
  // Our own answer not fitting the contract is a fault of the server (500), not of the caller's body (422).
  if (!parsed.success) throw new Error(`The calendar answer does not fit MemberCalendar: ${parsed.error.issues.map((i) => i.path.join(".")).join(", ")}`);
  return parsed.data;
}
