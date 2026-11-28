// POST /api/demo/accounts { key }: what the /demo page offers, given the demo key (D-049): the
// member's and the reviewer's first names and each circle member's page address. No account id
// and no cookie name. 404 unless DEMO_RESET_ENABLED=true and DEMO_KEY is set, 403 for a wrong
// key. It reads the seed file, not the database. There is no GET.
// With CIRCLE_ENABLED=false it returns no circle member (D-053).
import { DemoAccounts, DemoAccountsBody } from "@/contract";
import { demoToken, loadSeed } from "@/db/seed";
import { circleEnabled } from "@/db/workflow/circle";
import { readBody, respond } from "../../_lib/http";
import { demoKeyOr404, requireKeyUnlessOpen } from "../_key";

export async function POST(request: Request) {
  return respond(async () => {
    const expected = demoKeyOr404();
    const { key } = await readBody(request, DemoAccountsBody);
    requireKeyUnlessOpen(key, expected);
    const seed = loadSeed();
    // Parsed with the contract's schema, which drops any field it does not name.
    return DemoAccounts.parse({
      member: { firstName: seed.member.firstName },
      reviewer: { firstName: seed.reviewer.firstName },
      circle: circleEnabled() ? seed.circle.map((c) => ({ firstName: c.firstName, url: `/circle/${demoToken(c.id)}` })) : [],
    });
  });
}
