// GET /api/demo/open-member?next=<path> (D-062, D-137): with MEMBER_OPEN=true and the demo on, signs this browser
// in as the seeded member, with the same cookie as POST /api/demo/sign-in sets for the member, and answers 303 to
// `next` when it is a path inside the app, else to `/`. Otherwise 404 and no cookie. Never the reviewer.
import { redirectUri } from "@/db/google-calendar";
import { loadSeed } from "@/db/seed";
import { memberOpen } from "../../_lib/auth";
import { HttpError, respondWith } from "../../_lib/http";
import { safeNextPath } from "../../_lib/next-path";
import { signInCookie, signedAccount } from "../../_lib/sign-in";
import { demoKeyOr404 } from "../_key";

export async function GET(request: Request) {
  return respondWith(async () => {
    const key = demoKeyOr404();
    if (!memberOpen()) throw new HttpError("not_found", "Not found.");
    const member = loadSeed().member;
    // The protocol the browser used, read as POST /api/demo/sign-in reads it (x-forwarded-proto first).
    const secure = redirectUri(request).startsWith("https://");
    return new Response(null, {
      status: 303,
      headers: {
        location: safeNextPath(new URL(request.url).searchParams.get("next")),
        "set-cookie": signInCookie(signedAccount(member.id, key), secure),
        "cache-control": "no-store",
      },
    });
  });
}
