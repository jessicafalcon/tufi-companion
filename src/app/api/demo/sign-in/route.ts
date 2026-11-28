// POST /api/demo/sign-in { key, role }: signs this browser in as the seeded member or reviewer
// (D-049). Given the demo key, it sets the cookie `tufi_account` to the account's id and its
// signature, HttpOnly, for twelve hours, and answers { role, firstName }. 404 unless
// DEMO_RESET_ENABLED=true and DEMO_KEY is set, 403 for a wrong key, 422 for a bad body.
// This is the only way to sign in: with the demo off, nobody can.
import { DemoSignInBody, type DemoSignInResponse } from "@/contract";
import { redirectUri } from "@/db/google-calendar";
import { loadSeed } from "@/db/seed";
import { readBody, respondWith } from "../../_lib/http";
import { signInCookie, signedAccount } from "../../_lib/sign-in";
import { demoKeyOr404, requireKey } from "../_key";

export async function POST(request: Request) {
  return respondWith(async () => {
    const expected = demoKeyOr404();
    const { key, role } = await readBody(request, DemoSignInBody);
    requireKey(key, expected);
    const seed = loadSeed();
    const account = role === "member" ? seed.member : seed.reviewer;
    const body: DemoSignInResponse = { role, firstName: account.firstName };
    // The protocol the browser used, read as the Google routes read it (x-forwarded-proto first).
    const secure = redirectUri(request).startsWith("https://");
    return Response.json(body, {
      headers: { "set-cookie": signInCookie(signedAccount(account.id, expected), secure), "cache-control": "no-store" },
    });
  });
}
