// The sign-in cookie's signature (D-049): pure functions, no database.
import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { SIGN_IN_SECONDS, signInCookie, signatureFor, signedAccount, verifiedAccountId } from "./sign-in";

const key = "the server's demo key";
const member = "11111111-1111-4111-8111-111111111111";
const reviewer = "22222222-2222-4222-8222-222222222222";

describe("the signed sign-in cookie", () => {
  it("is the account id, a dot, and base64url(HMAC-SHA256(key, 'tufi-account:' + id))", () => {
    const expected = createHmac("sha256", key).update(`tufi-account:${member}`).digest("base64url");
    expect(signedAccount(member, key)).toBe(`${member}.${expected}`);
    expect(expected).toMatch(/^[\w-]{43}$/);
  });

  it("verifies to the id it was signed for", () => {
    expect(verifiedAccountId(signedAccount(member, key), key)).toBe(member);
  });

  it("refuses: nothing, a bare id, an empty signature, another key, another account's signature, a cut or longer signature, no key on the server", () => {
    expect(verifiedAccountId(undefined, key)).toBeNull();
    expect(verifiedAccountId("", key)).toBeNull();
    expect(verifiedAccountId(member, key)).toBeNull();
    expect(verifiedAccountId(`${member}.`, key)).toBeNull();
    expect(verifiedAccountId(signedAccount(member, "another key"), key)).toBeNull();
    expect(verifiedAccountId(`${member}.${signatureFor(reviewer, key)}`, key)).toBeNull();
    const signed = signedAccount(member, key);
    expect(verifiedAccountId(signed.slice(0, -1), key)).toBeNull();
    expect(verifiedAccountId(`${signed}A`, key)).toBeNull();
    expect(verifiedAccountId(`not-an-id.${signatureFor("not-an-id", key)}`, key)).toBeNull();
    // With no key on the server nothing verifies, not even a value signed with the empty key's stand-in.
    expect(verifiedAccountId(signed, "")).toBeNull();
  });

  it("is set HttpOnly, SameSite=Lax, for the whole site and twelve hours; Secure only over https", () => {
    expect(SIGN_IN_SECONDS).toBe(43200);
    expect(signInCookie("v", false)).toBe("tufi_account=v; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200");
    expect(signInCookie("v", true)).toBe("tufi_account=v; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200; Secure");
  });
});
