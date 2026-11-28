import type { MemberToday } from "@/contract";
import { timeLabel } from "../_lib/format";

// The routine's words (task 2.7), shared by Today, the routine page and the physician log. Wording:
// brief, "Validation by Alan's medical team", and D-206. The card itself became the routine page (D-237).

export const ROUTINE_REVIEW_TEXT = "Personalised routine based on your Mo history. Review the exercises below and send them to Alan's medical team for validation.";

export function routineStatusText(routine: MemberToday["routine"]): string {
  const at = routine.decidedAt ? `, ${timeLabel(routine.decidedAt)}` : "";
  switch (routine.status) {
    case "drafted":
      return "Not reviewed";
    case "sent":
      return "Sent to Alan's medical team, waiting";
    case "validated":
      // D-075: Jessica's words, on Today, the routine and the physician log.
      return "Validated by Alan";
    case "changed":
      return `Changed by Alan's medical team${at}`;
  }
}
