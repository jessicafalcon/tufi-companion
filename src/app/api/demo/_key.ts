// The gate shared by the demo's routes (reset, sign-in, accounts): they exist only when
// DEMO_RESET_ENABLED=true and DEMO_KEY is set, and they act only for the right key.
import { demoEnabled } from "@/db/workflow/today";
import { memberOpen } from "../_lib/auth";
import { HttpError } from "../_lib/http";
import { sameText } from "../_lib/sign-in";

/** The server's demo key. Throws 404 when the demo is off or the key is empty. Call it before reading the body. */
export function demoKeyOr404(): string {
  const expected = process.env.DEMO_KEY ?? "";
  if (!demoEnabled() || expected === "") throw new HttpError("not_found", "Not found.");
  return expected;
}

/** Throws 403 unless the given key is the server's. A missing key is refused. */
export function requireKey(given: string | undefined, expected: string): void {
  if (given === undefined || !sameText(given, expected)) throw new HttpError("refused", "Wrong key.");
}

/** The reset and the accounts (D-074): with MEMBER_OPEN=true a missing key is let through; a given key must be right. */
export function requireKeyUnlessOpen(given: string | undefined, expected: string): void {
  if (given === undefined && memberOpen()) return;
  requireKey(given, expected);
}
