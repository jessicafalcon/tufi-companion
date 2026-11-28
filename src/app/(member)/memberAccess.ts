// Whether a member page may draw, with MEMBER_OPEN (D-062, D-239). Read on the server by the member layout.
import { cookies } from "next/headers";
import { ACCOUNT_COOKIE, memberAccess } from "../api/_lib/auth";

export type MemberAccess = { open: boolean; signedIn: boolean };

/** With the setting on and no valid member cookie, the page is not drawn: the visitor is signed in first. */
export function openMemberDecision(access: MemberAccess): "draw" | "open" {
  return access.open && !access.signedIn ? "open" : "draw";
}

/** The stub's cookie value ends with this word (src/app/_stub/backend.ts, its sign-ins). */
const STUB_SIGNATURE = ".stub-signature";

/** The screens lane's stub mode has no database: its own cookie counts as signed in. Pure, for the tests. */
export function stubAccessFrom({ memberOpen, cookie }: { memberOpen: string | undefined; cookie: string | undefined }): MemberAccess {
  return { open: memberOpen === "true", signedIn: cookie?.endsWith(STUB_SIGNATURE) ?? false };
}

/**
 * The backend's answer (`memberAccess` in src/app/api/_lib/auth.ts, D-062): a valid member cookie (not the
 * reviewer's, not a missing account), and the setting with the demo on and its key set. In the screens
 * lane's stub mode, the stub's own cookie and MEMBER_OPEN.
 */
export async function readMemberAccess(): Promise<MemberAccess> {
  if (process.env.NEXT_PUBLIC_API_BASE === "/stub-api") {
    return stubAccessFrom({ memberOpen: process.env.MEMBER_OPEN, cookie: (await cookies()).get(ACCOUNT_COOKIE)?.value });
  }
  const { signedIn, memberOpen } = await memberAccess();
  return { open: memberOpen, signedIn };
}
