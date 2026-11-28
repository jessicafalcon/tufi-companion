// Who is calling. The member and the reviewer are signed in by a cookie that the server sets in
// POST /api/demo/sign-in (D-049): the account's id and a signature made with DEMO_KEY. A cookie
// without a valid signature is refused before the database is asked. There is no password; this
// is a demo with seeded accounts. Circle members have no cookie: the token in their link is
// their only credential.
import { and, eq } from "drizzle-orm";
import { cookies } from "next/headers";
import { connection } from "next/server";
import type { Role } from "@/contract";
import { db } from "@/db/client";
import { accounts } from "@/db/schema";
import { demoEnabled } from "@/db/workflow/today";
import { HttpError } from "./http";
import { ACCOUNT_COOKIE, verifiedAccountId } from "./sign-in";

export { ACCOUNT_COOKIE };

export type Account = { id: string; role: Role; firstName: string };

async function requireRole(role: Role): Promise<Account> {
  const value = (await cookies()).get(ACCOUNT_COOKIE)?.value;
  const id = verifiedAccountId(value, process.env.DEMO_KEY ?? "");
  if (!id) throw new HttpError("not_signed_in", "Not signed in. Open /demo first.");
  const [account] = await db()
    .select()
    .from(accounts)
    .where(and(eq(accounts.id, id), eq(accounts.role, role)))
    .limit(1);
  if (!account) throw new HttpError("not_signed_in", `Not signed in as a ${role}. Open /demo first.`);
  return { id: account.id, role, firstName: account.firstName };
}

export const requireMember = () => requireRole("member");
export const requireReviewer = () => requireRole("reviewer");

/**
 * Whether opening the app signs the visitor in as the member (D-062): MEMBER_OPEN exactly `true`, with the demo
 * on (DEMO_RESET_ENABLED=true) and DEMO_KEY set, the three things GET /api/demo/open-member needs to answer.
 */
export const memberOpen = (): boolean => process.env.MEMBER_OPEN === "true" && demoEnabled() && (process.env.DEMO_KEY ?? "") !== "";

/**
 * For the member's pages, before drawing (D-062, D-137, D-138): whether a visitor should be sent through
 * GET /api/demo/open-member?next=<path> first. With the setting off it asks nothing, neither the cookie nor the
 * database, and answers `{ signedIn: true, memberOpen: false }`: draw the page; the member's routes answer for
 * the cookie with their own 401. With it on, `signedIn` is whether the cookie passes `requireMember()`, and an
 * error other than "not signed in" (the database down) is thrown.
 */
export async function memberAccess(): Promise<{ signedIn: boolean; memberOpen: boolean }> {
  // The settings are read when a page is asked for, never baked in when it is built (Next 16: `connection()`).
  await connection();
  if (!memberOpen()) return { signedIn: true, memberOpen: false };
  try {
    await requireMember();
    return { signedIn: true, memberOpen: true };
  } catch (error) {
    // By its code, not instanceof: the dev server can load a module twice (see respondWith).
    if ((error as { code?: unknown } | null)?.code !== "not_signed_in") throw error;
    return { signedIn: false, memberOpen: true };
  }
}
