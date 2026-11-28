// POST /api/demo/sign-in and POST /api/demo/accounts (D-049), through the route functions.
// The refusals need no database. The part that shows a member route accepting the cookie needs
// TEST_DATABASE_URL and is skipped without it. The sign-in check is the real one, reading a
// replaced cookie.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DemoAccounts, DemoSignInResponse } from "@/contract";
import { fixedClock } from "@/db/clock";
import { loadBerryRules } from "@/db/data-files";
import type { Database } from "@/db/event-store";
import { accounts } from "@/db/schema";
import { demoToken, loadSeed } from "@/db/seed";
import { closeTestDatabase, openTestDatabase } from "@/db/testing/database";
import { testExerciseFiles } from "@/db/testing/scenario";
import { signatureFor, signedAccount } from "../../_lib/sign-in";
import { GET as startGoogle } from "../../calendar/google/start/route";
import { GET as getSession } from "../../member/session/route";
import { GET as getQueue } from "../../reviewer/queue/route";
import * as accountsRoute from "../accounts/route";
import { POST as postAccounts } from "../accounts/route";
import { POST as signIn } from "./route";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

const testDeps = { database: test?.database as Database, clock: fixedClock("2026-11-28T15:00:00.000Z"), exercises: testExerciseFiles, berryRules: loadBerryRules() };
let cookie: string | undefined;

vi.mock("../../_lib/deps", () => ({ deps: () => testDeps }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (name === "tufi_account" && cookie ? { value: cookie } : undefined) }) }));
vi.mock("@/db/client", () => ({ db: () => testDeps.database }));

const KEY = "the-demo-key-of-this-test-file";
const seed = loadSeed();
const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  new Request(`http://localhost:3000/api/demo/${path}`, { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers: { host: "localhost:3000", ...headers } });
/** The value of the cookie a sign-in answer sets, as a browser would keep it. */
const cookieOf = (response: Response) => /^tufi_account=([^;]+);/.exec(response.headers.get("set-cookie") ?? "")?.[1];

// Everything the routes say: every answer's status line, headers and body, and every log line.
const said: string[] = [];
async function heard(response: Response): Promise<Response> {
  said.push(JSON.stringify([...response.headers]), await response.clone().text());
  return response;
}

beforeEach(() => {
  vi.stubEnv("DEMO_RESET_ENABLED", "true");
  vi.stubEnv("DEMO_KEY", KEY);
  cookie = undefined;
  for (const method of ["log", "info", "warn", "error", "debug"] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => void said.push(args.map(String).join(" ")));
  }
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("POST /api/demo/sign-in, without a database", () => {
  it("with the key: 200, { role, firstName }, and the signed cookie, HttpOnly, for twelve hours", async () => {
    for (const [role, person] of [["member", seed.member], ["reviewer", seed.reviewer]] as const) {
      const response = await heard(await signIn(post("sign-in", { key: KEY, role })));
      expect(response.status).toBe(200);
      expect(DemoSignInResponse.parse(await response.json())).toEqual({ role, firstName: person.firstName });
      expect(response.headers.get("set-cookie")).toBe(`tufi_account=${person.id}.${signatureFor(person.id, KEY)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200`);
      expect(response.headers.get("cache-control")).toBe("no-store");
    }
  });

  it("is Secure when the browser came over https (x-forwarded-proto), and not on http://localhost", async () => {
    const behindProxy = await signIn(post("sign-in", { key: KEY, role: "member" }, { "x-forwarded-proto": "https", "x-forwarded-host": "tufi.example" }));
    expect(behindProxy.headers.get("set-cookie")).toMatch(/; Max-Age=43200; Secure$/);
    const local = await signIn(post("sign-in", { key: KEY, role: "member" }));
    expect(local.headers.get("set-cookie")).not.toContain("Secure");
  });

  it("a wrong key is 403, and sets no cookie", async () => {
    for (const key of [`${KEY}x`, KEY.slice(0, -1), "x", KEY.toUpperCase()]) {
      const response = await heard(await signIn(post("sign-in", { key, role: "member" })));
      expect(response.status).toBe(403);
      expect((await response.json()).error.code).toBe("refused");
      expect(response.headers.get("set-cookie")).toBeNull();
    }
  });

  it("a bad body is 422: no key, an empty key, no role, the circle's role, not JSON", async () => {
    for (const body of [{ role: "member" }, { key: "", role: "member" }, { key: KEY }, { key: KEY, role: "circle" }, "not json"]) {
      const response = await heard(await signIn(post("sign-in", body)));
      expect(response.status).toBe(422);
      expect(response.headers.get("set-cookie")).toBeNull();
    }
  });

  it("is 404 when the demo is off or DEMO_KEY is empty, even with the right key or a bad body", async () => {
    vi.stubEnv("DEMO_RESET_ENABLED", "false");
    expect((await heard(await signIn(post("sign-in", { key: KEY, role: "member" })))).status).toBe(404);
    expect((await signIn(post("sign-in", "not json"))).status).toBe(404);
    expect((await heard(await postAccounts(post("accounts", { key: KEY })))).status).toBe(404);
    vi.stubEnv("DEMO_RESET_ENABLED", "true");
    vi.stubEnv("DEMO_KEY", "");
    const response = await signIn(post("sign-in", { key: "", role: "member" }));
    expect(response.status).toBe(404);
    expect(response.headers.get("set-cookie")).toBeNull();
    expect((await postAccounts(post("accounts", { key: "anything" }))).status).toBe(404);
  });
});

describe("POST /api/demo/accounts", () => {
  it("with the key: first names and the three circle addresses, and nothing else", async () => {
    const response = await heard(await postAccounts(post("accounts", { key: KEY })));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({
      member: { firstName: seed.member.firstName },
      reviewer: { firstName: seed.reviewer.firstName },
      circle: seed.circle.map((c) => ({ firstName: c.firstName, url: `/circle/${demoToken(c.id, KEY)}` })),
    });
    expect(DemoAccounts.parse(body).circle).toHaveLength(3);
    const text = JSON.stringify(body);
    for (const person of [seed.member, seed.reviewer, ...seed.circle]) expect(text).not.toContain(person.id);
    expect(text).not.toContain("tufi_account");
    expect(text).not.toMatch(/"id"|"cookie"/);
    expect(response.headers.get("set-cookie")).toBeNull();
  });

  it("refuses without the key: 403 for a wrong one or none, and it answers no GET", async () => {
    const wrong = await heard(await postAccounts(post("accounts", { key: `${KEY}-wrong` })));
    expect(wrong.status).toBe(403);
    expect(JSON.stringify(await wrong.json())).not.toContain("/circle/");
    expect((await heard(await postAccounts(post("accounts", {})))).status).toBe(403);
    expect((await postAccounts(post("accounts", "not json"))).status).toBe(422);
    expect(Object.keys(accountsRoute)).toEqual(["POST"]);
  });

  it("with MEMBER_OPEN=true (D-074): no key is needed, and a wrong key is still refused", async () => {
    vi.stubEnv("MEMBER_OPEN", "true");
    const open = await heard(await postAccounts(post("accounts", {})));
    expect(open.status).toBe(200);
    expect((await open.json()).member).toEqual({ firstName: seed.member.firstName });
    expect((await heard(await postAccounts(post("accounts", { key: `${KEY}-wrong` })))).status).toBe(403);
  });
});

describe.skipIf(!test)("the cookie on the member's and the reviewer's routes", () => {
  const google = () => new Request("http://localhost:3000/api/calendar/google/start", { headers: { host: "localhost:3000" } });
  const status = async (route: () => Promise<Response>) => (await heard(await route())).status;

  beforeEach(async () => {
    // The seeded member and reviewer, as the reset writes them. Left in place: tests never clean up.
    await testDeps.database
      .insert(accounts)
      .values([
        { id: seed.member.id, role: "member", firstName: seed.member.firstName },
        { id: seed.reviewer.id, role: "reviewer", firstName: seed.reviewer.firstName },
      ])
      .onConflictDoNothing({ target: accounts.id });
  });

  it("the cookie that the sign-in sets is accepted by the member's routes, the reviewer's by the reviewer's", async () => {
    cookie = cookieOf(await signIn(post("sign-in", { key: KEY, role: "member" })));
    const session = await heard(await getSession());
    expect(session.status).toBe(200);
    expect(await session.json()).toBeNull();
    // The Google route passes the sign-in check and then says Google is not set up here (404), not 401.
    for (const name of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "TOKEN_ENCRYPTION_KEY"]) vi.stubEnv(name, "");
    expect(await status(() => startGoogle(google()))).toBe(404);

    cookie = cookieOf(await signIn(post("sign-in", { key: KEY, role: "reviewer" })));
    expect(await status(getQueue)).toBe(200);
  });

  it("the reviewer's cookie cannot act as the member, nor the member's as the reviewer", async () => {
    cookie = cookieOf(await signIn(post("sign-in", { key: KEY, role: "reviewer" })));
    expect(await status(getSession)).toBe(401);
    expect(await status(() => startGoogle(google()))).toBe(401);
    cookie = cookieOf(await signIn(post("sign-in", { key: KEY, role: "member" })));
    expect(await status(getQueue)).toBe(401);
  });

  it("401: no cookie, a bare account id, a cookie signed with another key, an id with another account's signature, a signed id that is no account", async () => {
    const unknown = "99999999-9999-4999-8999-999999999999";
    const refused = [
      undefined,
      seed.member.id,
      `${seed.member.id}.`,
      signedAccount(seed.member.id, "another key"),
      `${seed.member.id}.${signatureFor(seed.reviewer.id, KEY)}`,
      signedAccount(unknown, KEY),
    ];
    for (const value of refused) {
      cookie = value;
      const response = await heard(await getSession());
      expect(response.status, String(value)).toBe(401);
      expect((await response.json()).error.code).toBe("not_signed_in");
      expect(await status(() => startGoogle(google()))).toBe(401);
      expect(await status(getQueue)).toBe(401);
    }
  });

  it("401 for a rightly signed cookie once the server has no DEMO_KEY, or another one", async () => {
    cookie = signedAccount(seed.member.id, KEY);
    expect(await status(getSession)).toBe(200);
    vi.stubEnv("DEMO_KEY", "");
    expect(await status(getSession)).toBe(401);
    vi.stubEnv("DEMO_KEY", "the key after a change");
    expect(await status(getSession)).toBe(401);
  });
});

// Last: it reads everything the tests above collected (with a database, the member's and reviewer's routes too).
describe("what the routes say", () => {
  it("no answer and no log line holds DEMO_KEY, and an answer holds a signature only in the Set-Cookie of that account's own sign-in", async () => {
    const memberSignature = signatureFor(seed.member.id, KEY);
    const reviewerSignature = signatureFor(seed.reviewer.id, KEY);
    const whole = async (r: Response) => JSON.stringify([...r.headers]) + (await r.text());
    const memberSignIn = await whole(await heard(await signIn(post("sign-in", { key: KEY, role: "member" }))));
    const reviewerSignIn = await whole(await heard(await signIn(post("sign-in", { key: KEY, role: "reviewer" }))));
    expect(memberSignIn).toContain(memberSignature);
    expect(memberSignIn).not.toContain(reviewerSignature);
    expect(reviewerSignIn).not.toContain(memberSignature);

    expect(said.length).toBeGreaterThan(20);
    const everything = said.join("\n");
    expect(everything).not.toContain(KEY);
    // A signature appears only in a Set-Cookie header, behind its own account's id.
    const withoutOwnCookies = everything.replaceAll(`tufi_account=${seed.member.id}.${memberSignature}`, "").replaceAll(`tufi_account=${seed.reviewer.id}.${reviewerSignature}`, "");
    expect(withoutOwnCookies).not.toContain(memberSignature);
    expect(withoutOwnCookies).not.toContain(reviewerSignature);
  });
});
