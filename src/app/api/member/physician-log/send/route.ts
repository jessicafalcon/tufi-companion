// POST /api/member/physician-log/send: `physician_log_sent`, to a simulated recipient. Nothing leaves the app.
import { sendPhysicianLog } from "@/db/workflow/today";
import { requireMember } from "../../../_lib/auth";
import { deps } from "../../../_lib/deps";
import { respond } from "../../../_lib/http";

export async function POST() {
  return respond(async () => {
    const member = await requireMember();
    return sendPhysicianLog(deps(), member.id);
  });
}
