// Which nudge is sent (docs/contract.md, section 7, "The nudge"; D-054). Pure: the day in, the kind
// and whether energy may be said out. The texts themselves are fixed, in the contract (`nudgeText`).
import type { NudgeKind } from "@/contract";
import type { DayView } from "./fold";

/**
 * - Always `daily` (D-066): the member is never reminded of a missed slot. The `missed` kind stays in the
 *   schema and in `nudgeText` for the `nudge_sent` events already stored with it.
 * - `energy` only when the day's proposed slot has the reason 'free_and_energy': the message must not
 *   claim energy when the rule did not find it. With no slot proposed (any later state) it is false.
 */
export function nudgeFor(day: Pick<DayView, "skippedSlots" | "proposedSlot">): { kind: NudgeKind; energy: boolean } {
  return { kind: "daily", energy: day.proposedSlot?.reason === "free_and_energy" };
}
