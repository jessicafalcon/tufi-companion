// POST /api/member/trace-opt-in { enabled }: `trace_opt_in_set`.
import { TraceOptInBody } from "@/contract";
import { setTraceOptIn } from "@/db/workflow/routine";
import { requireMember } from "../../_lib/auth";
import { deps } from "../../_lib/deps";
import { readBody, respond } from "../../_lib/http";

export async function POST(request: Request) {
  return respond(async () => {
    const member = await requireMember();
    const { enabled } = await readBody(request, TraceOptInBody);
    await setTraceOptIn(deps(), member.id, enabled);
    return { traceOptIn: enabled };
  });
}
