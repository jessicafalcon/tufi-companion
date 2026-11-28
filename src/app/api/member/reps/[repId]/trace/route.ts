// GET /api/member/reps/[repId]/trace: the joint positions of one of the member's own flagged reps, while they are
// opted in (D-061). Another member's rep, a rep with no trace and an opted-out member all answer 404. Never an image.
import { Id } from "@/contract";
import { repTrace } from "@/db/workflow/today";
import { requireMember } from "../../../../_lib/auth";
import { deps } from "../../../../_lib/deps";
import { HttpError, respond } from "../../../../_lib/http";

export async function GET(_request: Request, context: RouteContext<"/api/member/reps/[repId]/trace">) {
  return respond(async () => {
    const member = await requireMember();
    const id = Id.safeParse((await context.params).repId);
    if (!id.success) throw new HttpError("not_found", "There is no trace for this rep.");
    return repTrace(deps(), id.data, member.id);
  });
}
