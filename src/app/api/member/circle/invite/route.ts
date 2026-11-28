// POST /api/member/circle/invite: `circle_invited`, to every circle member at once.
// Nothing reaches the circle before this tap. With CIRCLE_ENABLED=false it answers 404 (D-053).
import { inviteCircle } from "@/db/workflow/circle";
import { requireMember } from "../../../_lib/auth";
import { circleOr404 } from "../../../_lib/circle";
import { deps } from "../../../_lib/deps";
import { respond } from "../../../_lib/http";

export async function POST() {
  return respond(async () => {
    circleOr404("The circle is not available.");
    const member = await requireMember();
    const day = await inviteCircle(deps(), member.id);
    return { state: day.state };
  });
}
