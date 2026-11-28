// GET /api/member/today: polled once a second. Reading it makes sure the day has a slot.
// It never waits for a model: the slot sentence is the template until a stored one exists.
import { requestOrigin } from "@/db/google-calendar";
import { memberToday } from "@/db/workflow/today";
import { requireMember } from "../../_lib/auth";
import { deps } from "../../_lib/deps";
import { respond } from "../../_lib/http";

export async function GET(request: Request) {
  return respond(async () => {
    const member = await requireMember();
    // The origin is the link of the nudge's text when NUDGE_LINK_URL is not set (D-054).
    return memberToday(deps(), member.id, requestOrigin(request));
  });
}
