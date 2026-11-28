// POST /api/demo/nudge { key }: sends today's nudge to the member and writes `nudge_sent` (D-054).
// The same refusals as the reset: 404 unless DEMO_RESET_ENABLED=true and DEMO_KEY is set, 403 for a
// wrong key. Also 404 when NUDGE_DRIVER is 'none': there is then no nudge. In the product the nudge
// goes out by itself at the planned slot; nothing runs on a schedule in this build.
// 409 with the code `not_free_now` when the day's proposed slot is not a "now" slot (D-055).
import { DemoResetBody, NudgeResult } from "@/contract";
import { requestOrigin } from "@/db/google-calendar";
import { nudgeChannel, nudgeLink } from "@/db/nudge";
import { loadSeed } from "@/db/seed";
import { NotFreeNowError, sendNudge } from "@/db/workflow/nudge";
import { deps } from "../../_lib/deps";
import { HttpError, readBody, respondWith } from "../../_lib/http";
import { demoKeyOr404, requireKey } from "../_key";

export async function POST(request: Request) {
  return respondWith(async () => {
    const expected = demoKeyOr404();
    const nudge = nudgeChannel();
    if (!nudge) throw new HttpError("not_found", "Not found.");
    const { key } = await readBody(request, DemoResetBody);
    requireKey(key, expected);
    try {
      // The demo has one member: the seed's.
      const result = await sendNudge({ ...deps(), nudge }, loadSeed().member.id, nudgeLink(requestOrigin(request)));
      // Parsed with the contract's schema, which drops any field it does not name.
      return Response.json(NudgeResult.parse(result));
    } catch (error) {
      // The code is read from the error itself, not with instanceof (see respondWith).
      if ((error as { code?: unknown } | null)?.code !== new NotFreeNowError().code) throw error;
      // `not_free_now` is the contract's code for this route (section 7); it is not one of the
      // codes of the contract's `ApiError` schema, so the answer is built here.
      return Response.json({ error: { code: "not_free_now", message: (error as Error).message } }, { status: 409 });
    }
  });
}
