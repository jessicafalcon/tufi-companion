// GET /api/member/flagged-reps: the signed-in member's own flagged reps that have a trace, as the reviewer's list
// shows them, and only while the member is opted in to traces (D-061).
import { flaggedReps } from "@/db/workflow/today";
import { requireMember } from "../../_lib/auth";
import { deps } from "../../_lib/deps";
import { respond } from "../../_lib/http";

export async function GET() {
  return respond(async () => {
    const member = await requireMember();
    return flaggedReps(deps(), member.id);
  });
}
