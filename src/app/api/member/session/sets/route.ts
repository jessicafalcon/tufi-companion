// POST /api/member/session/sets: one set of rep results. Inserts the reps, ignoring
// repeated ids, and writes `set_recorded`. Safe to retry. Answers with the totals so far.
import { SessionSetBody } from "@/contract";
import { recordSet } from "@/db/workflow/session";
import { requireMember } from "../../../_lib/auth";
import { deps } from "../../../_lib/deps";
import { readBody, respond } from "../../../_lib/http";

export async function POST(request: Request) {
  return respond(async () => {
    const member = await requireMember();
    const body = await readBody(request, SessionSetBody);
    const { totals } = await recordSet(deps(), member.id, body);
    return { totals };
  });
}
