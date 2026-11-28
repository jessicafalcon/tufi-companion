// POST /api/circle/[token]/accept: `circle_joined`. The token in the address is the only credential.
import { answerInvitation } from "@/db/workflow/circle";
import { circleOr404, NO_SUCH_LINK } from "../../../_lib/circle";
import { deps } from "../../../_lib/deps";
import { respond } from "../../../_lib/http";

export async function POST(_request: Request, context: RouteContext<"/api/circle/[token]/accept">) {
  return respond(async () => {
    circleOr404(NO_SUCH_LINK);
    const { token } = await context.params;
    return answerInvitation(deps(), token, "accept");
  });
}
