// GET /api/member/scorecard: today's totals and berries, the earlier days and the balance.
import { scorecard } from "@/db/workflow/berries";
import { requireMember } from "../../_lib/auth";
import { deps } from "../../_lib/deps";
import { respond } from "../../_lib/http";

export async function GET() {
  return respond(async () => {
    const member = await requireMember();
    return scorecard(deps(), member.id);
  });
}
