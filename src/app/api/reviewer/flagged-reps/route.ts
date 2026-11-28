// GET /api/reviewer/flagged-reps: the flagged reps that have a trace: id, exercise, checkpoint, how far off, and the checkpoint's cue (D-051).
import { flaggedReps } from "@/db/workflow/today";
import { requireReviewer } from "../../_lib/auth";
import { deps } from "../../_lib/deps";
import { respond } from "../../_lib/http";

export async function GET() {
  return respond(async () => {
    await requireReviewer();
    return flaggedReps(deps());
  });
}
