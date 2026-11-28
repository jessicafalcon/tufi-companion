// GET /api/member/session: the session running now, or null (D-048). A read only: it writes nothing.
import { MemberSession } from "@/contract";
import { runningSession } from "@/db/workflow/session";
import { requireMember } from "../../_lib/auth";
import { deps } from "../../_lib/deps";
import { respond } from "../../_lib/http";

export async function GET() {
  return respond(async () => {
    const member = await requireMember();
    return MemberSession.parse(await runningSession(deps(), member.id));
  });
}
