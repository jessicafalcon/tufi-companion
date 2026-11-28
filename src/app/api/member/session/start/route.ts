// POST /api/member/session/start: `session_started`. Returns the session id and the exercise files.
import { SessionStartBody } from "@/contract";
import { startSession } from "@/db/workflow/session";
import { requireMember } from "../../../_lib/auth";
import { deps } from "../../../_lib/deps";
import { readBody, respond } from "../../../_lib/http";

export async function POST(request: Request) {
  return respond(async () => {
    const member = await requireMember();
    const { scorer, via } = await readBody(request, SessionStartBody);
    return startSession(deps(), member.id, scorer, via);
  });
}
