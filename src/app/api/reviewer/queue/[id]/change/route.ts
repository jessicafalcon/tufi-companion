// POST /api/reviewer/queue/[id]/change { exercises, note }: `routine_changed`.
// A reviewer may only remove an exercise or lower its reps.
import { Id, ReviewerChangeBody } from "@/contract";
import { validationChannel } from "@/db/workflow/routine";
import { requireReviewer } from "../../../../_lib/auth";
import { deps } from "../../../../_lib/deps";
import { HttpError, readBody, respond } from "../../../../_lib/http";

export async function POST(request: Request, context: RouteContext<"/api/reviewer/queue/[id]/change">) {
  return respond(async () => {
    const reviewer = await requireReviewer();
    const id = Id.safeParse((await context.params).id);
    if (!id.success) throw new HttpError("not_found", "There is no such validation request.");
    const { exercises, note } = await readBody(request, ReviewerChangeBody);
    await validationChannel(deps(), reviewer.id).decide(id.data, { kind: "change", exercises, note });
    return { status: "changed" };
  });
}
