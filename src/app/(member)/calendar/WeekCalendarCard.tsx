import type { MemberCalendar, MemberToday } from "@/contract";
import { WeekGrid, type WeekGridKind } from "@/components";
import { timeLabel } from "../../_lib/format";
import { withParam, withQuery } from "../../_lib/memberQuery";
import { SLOT_FREE_AND_ENERGY_LINES } from "../../_lib/texts";
import { BLOCK_WORDS, weekLayout, type BlockKind, type WeekBlock } from "./weekBlocks";

// The week (D-051, D-220, restyled in D-236): it shows what the route and /member/today returned. The
// blocks' places are worked out in weekBlocks.ts; this file gives each block its words and test id.

const TITLE = "Your week";

/** The suggested slot's word inside its block and in the legend when the slot is now (D-076). */
export const NOW_BLOCK_TEXT = "Now";

/** The words inside a block (D-236): its kind's word, and for the slots their start as drawn; "Now" for a slot that is now (D-076). */
function insideOf(block: WeekBlock, withEnergy: boolean, slotIsNow: boolean): string[] {
  switch (block.kind) {
    case "busy":
      return [BLOCK_WORDS.busy];
    case "lowEnergy":
      return [BLOCK_WORDS.lowEnergy];
    case "planned":
      return [block.label];
    case "suggested":
      return [slotIsNow ? NOW_BLOCK_TEXT : `Suggested ${timeLabel(block.start)}`, ...(withEnergy ? SLOT_FREE_AND_ENERGY_LINES : [])];
    case "free":
    case "offHours":
      return [];
  }
}

/**
 * The legend (D-075, D-076): Now (the suggested slot), Busy, Lower energy and Planned, in the grid's own
 * colours. No "Missed", as the missed slots are not drawn (D-066); "Free" and the hours outside the day are drawn but not named.
 */
const LEGEND: { kind: WeekGridKind; text: string }[] = [
  { kind: "suggested", text: NOW_BLOCK_TEXT },
  { kind: "busy", text: BLOCK_WORDS.busy },
  { kind: "lowEnergy", text: "Lower energy" },
  { kind: "planned", text: "Planned" },
];

const TEST_IDS: Record<BlockKind, string> = { offHours: "calendar-off-hours", busy: "calendar-busy", free: "calendar-free", lowEnergy: "calendar-low-energy", planned: "calendar-planned", suggested: "calendar-suggested" };

/**
 * Where a block leads (D-076, D-249): a planned slot to a session started through Tufi (`via=tufi`, 1×),
 * the suggested slot to the session as "Start now" does (the carried query, nothing added). Others: nowhere.
 */
export function blockHref(kind: BlockKind, query: string): string | undefined {
  if (kind === "planned") return withParam("/session", query, "via", "tufi");
  if (kind === "suggested") return withQuery("/session", query);
  return undefined;
}

export function WeekCalendarCard({ calendar, day, now, query = "" }: { calendar: MemberCalendar; day: MemberToday["day"]; now: string; query?: string }) {
  const { columns, hours } = weekLayout({ calendar, day, now });
  const withEnergy = day.proposedSlot?.reason === "free_and_energy";
  // The "now" slot: its start is not later than the screen's clock (the test of D-217).
  const slotIsNow = day.proposedSlot !== null && Date.parse(day.proposedSlot.start) <= Date.parse(now);
  return (
    <WeekGrid
      testId="week-calendar"
      label={TITLE}
      hours={hours}
      legend={LEGEND}
      columns={columns.map((column, i) => ({
        key: column.day,
        heading: column.heading,
        current: i === 0,
        testId: `calendar-day-${column.day}`,
        blocks: column.blocks.map((block, k) => ({
          key: `${block.kind}-${block.start}-${k}`,
          kind: block.kind,
          top: block.top,
          height: block.height,
          label: block.label,
          inside: insideOf(block, withEnergy, slotIsNow),
          testId: TEST_IDS[block.kind],
          href: blockHref(block.kind, query),
        })),
      }))}
    />
  );
}
