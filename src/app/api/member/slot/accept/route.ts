// POST /api/member/slot/accept: the member's tap on the proposed slot (`slot_accepted`).
import { acceptSlot } from "@/db/workflow/slot";
import { requireMember } from "../../../_lib/auth";
import { deps } from "../../../_lib/deps";
import { respond } from "../../../_lib/http";

export async function POST() {
  return respond(async () => {
    const member = await requireMember();
    const day = await acceptSlot(deps(), member.id);
    return { state: day.state };
  });
}
