// GET /api/circle/[token]: the circle member's page, polled once a second. It returns the
// contract's strict CircleView and nothing else. The token in the address is the only credential.
import { circleViewForToken } from "@/db/workflow/circle";
import { circleOr404, NO_SUCH_LINK } from "../../_lib/circle";
import { deps } from "../../_lib/deps";
import { respond } from "../../_lib/http";

export async function GET(_request: Request, context: RouteContext<"/api/circle/[token]">) {
  return respond(async () => {
    circleOr404(NO_SUCH_LINK);
    const { token } = await context.params;
    return circleViewForToken(deps(), token);
  });
}
