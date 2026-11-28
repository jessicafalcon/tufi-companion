// POST /api/member/session/finish: `session_scored`, then `berries_awarded`. Returns the scorecard.
import { SessionFinishBody } from "@/contract";
import { finishSession, scorecard } from "@/db/workflow/berries";
import { requireMember } from "../../../_lib/auth";
import { deps } from "../../../_lib/deps";
import { readBody, respond } from "../../../_lib/http";

export async function POST(request: Request) {
  return respond(async () => {
    const member = await requireMember();
    const body = await readBody(request, SessionFinishBody);
    await finishSession(deps(), member.id, body);
    // The one request that may wait for the model, up to the 2-second limit.
    return scorecard(deps(), member.id, { waitForModel: true });
  });
}
