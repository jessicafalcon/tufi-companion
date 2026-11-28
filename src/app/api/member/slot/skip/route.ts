// POST /api/member/slot/skip: `slot_skipped`, then the next `slot_proposed`, in one request.
import { skipSlot } from "@/db/workflow/slot";
import { requireMember } from "../../../_lib/auth";
import { deps } from "../../../_lib/deps";
import { respond } from "../../../_lib/http";

export async function POST() {
  return respond(async () => {
    const member = await requireMember();
    const day = await skipSlot(deps(), member.id);
    return { state: day.state, proposedSlot: day.proposedSlot && { start: day.proposedSlot.start, end: day.proposedSlot.end } };
  });
}
