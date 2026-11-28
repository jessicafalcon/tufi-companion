// GET /api/member/calendar: the member's busy and free times for today and the next six days (D-051).
// Not polled: the slot screen reads it when it opens and after a skip.
import { memberCalendar } from "@/db/workflow/calendar";
import { requireMember } from "../../_lib/auth";
import { deps } from "../../_lib/deps";
import { respond } from "../../_lib/http";

export async function GET() {
  return respond(async () => {
    const member = await requireMember();
    return memberCalendar(deps(), member.id);
  });
}
