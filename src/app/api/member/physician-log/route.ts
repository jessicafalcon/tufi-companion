// GET /api/member/physician-log: what was measured, built by fixed rules. Reading it shares nothing.
import { physicianLogFor } from "@/db/workflow/today";
import { requireMember } from "../../_lib/auth";
import { deps } from "../../_lib/deps";
import { respond } from "../../_lib/http";

export async function GET() {
  return respond(async () => {
    const member = await requireMember();
    return physicianLogFor(deps(), member.id);
  });
}
