// GET /api/reviewer/queue: the validation requests, each with its routine's exercises.
import { validationChannel } from "@/db/workflow/routine";
import { requireReviewer } from "../../_lib/auth";
import { deps } from "../../_lib/deps";
import { respond } from "../../_lib/http";

export async function GET() {
  return respond(async () => {
    const reviewer = await requireReviewer();
    return validationChannel(deps(), reviewer.id).listRequests();
  });
}
