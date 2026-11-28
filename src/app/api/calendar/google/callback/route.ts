// GET /api/calendar/google/callback: Google sends the member back here with a code. The code is
// exchanged for tokens, which are stored encrypted for this member (task 4.5), but only when the
// free/busy permission was granted (D-126). Then the member's screen is shown again. Nothing
// about the calendar is read here.
import { cookies } from "next/headers";
import { systemClock } from "@/db/clock";
import { db } from "@/db/client";
import type { Database } from "@/db/event-store";
import { exchangeCode, googleConfig, loadToken, redirectUri, saveToken } from "@/db/google-calendar";
import { requireMember } from "../../../_lib/auth";
import { HttpError, respondWith } from "../../../_lib/http";
import { STATE_COOKIE, sameState, stateCookie } from "../_state";

export async function GET(request: Request) {
  return respondWith(async () => {
    const member = await requireMember();
    const config = googleConfig();
    if (!config) throw new HttpError("not_found", "Google sign-in is not set up on this server.");

    const query = new URL(request.url).searchParams;
    const cookie = (await cookies()).get(STATE_COOKIE)?.value;
    if (!sameState(cookie, query.get("state"))) throw new HttpError("refused", "This sign-in did not start in this browser. Start it again.");
    // The member said no on Google's page, or Google refused: nothing is stored.
    if (query.get("error")) throw new HttpError("refused", "Google did not give access to the calendar's free and busy times.");
    const code = query.get("code");
    if (!code) throw new HttpError("invalid_body", "code: missing.");

    const database = db() as Database;
    const redirect = redirectUri(request);
    let previous = null;
    try {
      previous = await loadToken(database, member.id, config.encryptionKey);
    } catch {
      // An earlier row made with another key cannot be read; it is replaced.
    }
    let token;
    try {
      token = await exchangeCode({ config, code, redirectUri: redirect, clock: systemClock, previous });
    } catch (error) {
      // The member unticked the free/busy permission on Google's page (D-126): 403, nothing stored.
      // By name, not instanceof: the dev server can load a module twice (see respondWith).
      if ((error as Error | null)?.name === "ScopeNotGrantedError") console.info("calendar: google sign-in not stored, the free/busy permission was not granted");
      throw error;
    }
    await saveToken(database, member.id, token, config.encryptionKey);
    console.info(`calendar: google sign-in stored for the member (${token.refreshToken ? "with" : "without"} a refresh token)`);

    return new Response(null, {
      status: 302,
      // The member's screen. The state is used up.
      headers: { location: new URL("/", redirect).toString(), "set-cookie": stateCookie("", redirect, 0), "cache-control": "no-store" },
    });
  });
}
