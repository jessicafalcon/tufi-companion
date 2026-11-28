// POST /api/demo/reset { key }: returns the database to the seeded start of the demo.
// Works only when DEMO_RESET_ENABLED=true and the key equals DEMO_KEY. Otherwise the route
// answers as if it did not exist (404), or refuses a wrong key (403). With MEMBER_OPEN=true the key may be
// left out (D-074).
import { DemoResetBody } from "@/contract";
import { resetDemo } from "@/db/seed";
import { deps } from "../../_lib/deps";
import { readBody, respond } from "../../_lib/http";
import { demoKeyOr404, requireKeyUnlessOpen } from "../_key";

export async function POST(request: Request) {
  return respond(async () => {
    const expected = demoKeyOr404();
    const { key } = await readBody(request, DemoResetBody);
    requireKeyUnlessOpen(key, expected);
    const { database, clock, calendar } = deps();
    // The calendar adapter places the missed slot; it is read before the reset's transaction (D-052).
    const { fingerprint } = await resetDemo(database, clock, calendar);
    return { reset: true, fingerprint };
  });
}
