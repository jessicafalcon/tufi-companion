// POST /api/member/routine/send: `routine_sent`, and one row in the validation queue.
// Nothing is queued before this tap.
import { sendRoutine } from "@/db/workflow/routine";
import { requireMember } from "../../../_lib/auth";
import { deps } from "../../../_lib/deps";
import { respond } from "../../../_lib/http";

export async function POST() {
  return respond(async () => {
    const member = await requireMember();
    await sendRoutine(deps(), member.id);
    return { status: "sent" };
  });
}
