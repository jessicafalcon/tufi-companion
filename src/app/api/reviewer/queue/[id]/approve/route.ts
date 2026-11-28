// POST /api/reviewer/queue/[id]/approve: `routine_validated`.
import { Id } from "@/contract";
import { validationChannel } from "@/db/workflow/routine";
import { requireReviewer } from "../../../../_lib/auth";
import { deps } from "../../../../_lib/deps";
import { HttpError, respond } from "../../../../_lib/http";

export async function POST(_request: Request, context: RouteContext<"/api/reviewer/queue/[id]/approve">) {
  return respond(async () => {
    const reviewer = await requireReviewer();
    const id = Id.safeParse((await context.params).id);
    if (!id.success) throw new HttpError("not_found", "There is no such validation request.");
    await validationChannel(deps(), reviewer.id).decide(id.data, { kind: "approve" });
    return { status: "approved" };
  });
}
