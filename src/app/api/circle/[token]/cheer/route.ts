// POST /api/circle/[token]/cheer: `cheer_sent`. Refused (403) if this person has not joined,
// if no session is active, or within five seconds of their last cheer.
import { sendCheer } from "@/db/workflow/circle";
import { circleOr404, NO_SUCH_LINK } from "../../../_lib/circle";
import { deps } from "../../../_lib/deps";
import { respond } from "../../../_lib/http";

export async function POST(_request: Request, context: RouteContext<"/api/circle/[token]/cheer">) {
  return respond(async () => {
    circleOr404(NO_SUCH_LINK);
    const { token } = await context.params;
    await sendCheer(deps(), token);
    return {};
  });
}
