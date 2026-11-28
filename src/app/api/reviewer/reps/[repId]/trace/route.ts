// GET /api/reviewer/reps/[repId]/trace: the joint positions of a flagged rep, if the member opted in. Never an image.
import { Id } from "@/contract";
import { repTrace } from "@/db/workflow/today";
import { requireReviewer } from "../../../../_lib/auth";
import { deps } from "../../../../_lib/deps";
import { HttpError, respond } from "../../../../_lib/http";

export async function GET(_request: Request, context: RouteContext<"/api/reviewer/reps/[repId]/trace">) {
  return respond(async () => {
    await requireReviewer();
    const id = Id.safeParse((await context.params).repId);
    if (!id.success) throw new HttpError("not_found", "There is no trace for this rep.");
    return repTrace(deps(), id.data);
  });
}
