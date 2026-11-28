// GET /api/calendar/google/start: sends the signed-in member to Google to allow Tufi to read
// free and busy times, and nothing else (task 4.5). Answers a redirect, not JSON.
import { authorizationUrl, googleConfig, redirectUri } from "@/db/google-calendar";
import { requireMember } from "../../../_lib/auth";
import { HttpError, respondWith } from "../../../_lib/http";
import { newState, stateCookie } from "../_state";

export async function GET(request: Request) {
  return respondWith(async () => {
    await requireMember();
    const config = googleConfig();
    if (!config) throw new HttpError("not_found", "Google sign-in is not set up on this server.");
    const redirect = redirectUri(request);
    const state = newState();
    return new Response(null, {
      status: 302,
      headers: {
        location: authorizationUrl({ clientId: config.clientId, redirectUri: redirect, state }),
        "set-cookie": stateCookie(state, redirect),
        "cache-control": "no-store",
      },
    });
  });
}
