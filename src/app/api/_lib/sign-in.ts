// The sign-in cookie (D-049). Its value is `<account id>.<signature>`, where the signature is
// base64url(HMAC-SHA256(DEMO_KEY, "tufi-account:" + account id)). Only the server can make one,
// because only the server holds DEMO_KEY; an account id alone signs nobody in.
// Nothing here reads the environment or the database: the key is passed in.
import { createHmac, timingSafeEqual } from "node:crypto";
import { Id } from "@/contract";

export const ACCOUNT_COOKIE = "tufi_account";
/** How long the browser keeps the cookie: twelve hours. */
export const SIGN_IN_SECONDS = 12 * 60 * 60;

/** Equal or not, in a time that does not depend on where two strings of the same length differ. */
export function sameText(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export const signatureFor = (accountId: string, key: string): string =>
  createHmac("sha256", key).update(`tufi-account:${accountId}`).digest("base64url");

/** The cookie's value for an account. */
export const signedAccount = (accountId: string, key: string): string => `${accountId}.${signatureFor(accountId, key)}`;

/**
 * The account id a cookie value was signed for, or null: no value, no key on the server, no
 * signature, an id that is not an id, or a signature that is not this id's under this key.
 */
export function verifiedAccountId(value: string | undefined, key: string): string | null {
  if (!value || key === "") return null;
  const dot = value.indexOf(".");
  if (dot < 0) return null;
  const id = Id.safeParse(value.slice(0, dot));
  if (!id.success) return null;
  return sameText(value.slice(dot + 1), signatureFor(id.data, key)) ? id.data : null;
}

/** The Set-Cookie header. `Secure` only when the browser came over https (the tunnel, Qovery); not on http://localhost. */
export function signInCookie(value: string, secure: boolean): string {
  return `${ACCOUNT_COOKIE}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SIGN_IN_SECONDS}${secure ? "; Secure" : ""}`;
}
