// The `state` of the Google sign-in. The start route makes a random value, sends it to Google
// and keeps it in a cookie of this browser; the callback accepts a code only when Google hands
// the same value back to the same browser. That stops a link made elsewhere from tying somebody
// else's calendar to the member.
import { randomBytes, timingSafeEqual } from "node:crypto";

export const STATE_COOKIE = "tufi_google_state";
const TEN_MINUTES = 600;

export const newState = () => randomBytes(32).toString("base64url");

/** `Secure` when the browser came over https (the tunnel, Qovery); not on http://localhost. */
export function stateCookie(value: string, redirectUri: string, maxAge = TEN_MINUTES): string {
  const secure = redirectUri.startsWith("https://") ? "; Secure" : "";
  return `${STATE_COOKIE}=${value}; Path=/api/calendar/google; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${secure}`;
}

export function sameState(fromCookie: string | undefined, fromGoogle: string | null): boolean {
  if (!fromCookie || !fromGoogle) return false;
  const a = Buffer.from(fromCookie);
  const b = Buffer.from(fromGoogle);
  return a.length === b.length && timingSafeEqual(a, b);
}
