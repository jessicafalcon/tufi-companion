// GET /api/demo/open-member?next=<path> (D-062, D-137) and the member pages' helper `memberAccess`, through the
// route functions. The refusals need no database. The part that shows `requireMember` accepting the cookie needs
// TEST_DATABASE_URL and is skipped without it. The sign-in check is the real one, reading a replaced cookie.
import { sql } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/contract";
import { fixedClock } from "@/db/clock";
import type { Database } from "@/db/event-store";
import { accounts } from "@/db/schema";
import { loadSeed } from "@/db/seed";
import { closeTestDatabase, openTestDatabase } from "@/db/testing/database";
import { memberAccess, memberOpen, requireMember, requireReviewer } from "../../_lib/auth";
import { signatureFor } from "../../_lib/sign-in";
import { POST as signIn } from "../sign-in/route";
import { GET as openMember } from "./route";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

const testDeps = { database: test?.database as Database, clock: fixedClock("2026-11-28T15:00:00.000Z") };
let cookie: string | undefined;
// A database that is down, and a cookie store that must not be asked: each throws when set.
let brokenDatabase = false;
let brokenCookies = false;
const down = () => {
  throw new Error("the database is restarting");
};

vi.mock("../../_lib/deps", () => ({ deps: () => testDeps }));
vi.mock("next/headers", () => ({
  cookies: async () => (brokenCookies ? down() : { get: (name: string) => (name === "tufi_account" && cookie ? { value: cookie } : undefined) }),
}));
vi.mock("@/db/client", () => ({ db: () => (brokenDatabase ? down() : testDeps.database) }));
// Outside a request, Next's `connection()` throws; here it only counts its calls (D-138).
const { connection } = vi.hoisted(() => ({ connection: vi.fn(async () => {}) }));
vi.mock("next/server", async (original) => ({ ...(await original<typeof import("next/server")>()), connection }));

const KEY = "the-demo-key-of-the-open-member-test";
const seed = loadSeed();
const memberCookie = `tufi_account=${seed.member.id}.${signatureFor(seed.member.id, KEY)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=43200`;
const open = (query = "", headers: Record<string, string> = {}) =>
  openMember(new Request(`http://localhost:3000/api/demo/open-member${query}`, { headers: { host: "localhost:3000", ...headers } }));
const withNext = (next: string) => open(`?next=${encodeURIComponent(next)}`);
const signInAs = (role: string, headers: Record<string, string> = {}) =>
  signIn(new Request("http://localhost:3000/api/demo/sign-in", { method: "POST", body: JSON.stringify({ key: KEY, role }), headers: { host: "localhost:3000", ...headers } }));
/** The value of the cookie an answer sets, as a browser would keep it. */
const cookieOf = (response: Response) => /^tufi_account=([^;]+);/.exec(response.headers.get("set-cookie") ?? "")?.[1];

async function refused(response: Response) {
  expect(response.status).toBe(404);
  expect(ApiError.parse(await response.json()).error.code).toBe("not_found");
  expect(response.headers.get("set-cookie")).toBeNull();
  expect(response.headers.get("location")).toBeNull();
}

beforeEach(() => {
  vi.stubEnv("MEMBER_OPEN", "true");
  vi.stubEnv("DEMO_RESET_ENABLED", "true");
  vi.stubEnv("DEMO_KEY", KEY);
  cookie = undefined;
  brokenDatabase = false;
  brokenCookies = false;
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("GET /api/demo/open-member, without a database", () => {
  it("setting on: 303 to / with the member's cookie, the very header POST /demo/sign-in sets for the member, and no-store", async () => {
    for (const response of [await open(), await open("?next=")]) {
      expect(response.status).toBe(303);
      expect(response.headers.get("location")).toBe("/");
      expect(response.headers.get("set-cookie")).toBe(memberCookie);
      expect(response.headers.get("cache-control")).toBe("no-store");
      expect(await response.text()).toBe("");
    }
    const signedIn = await signInAs("member");
    expect(signedIn.headers.get("set-cookie")).toBe((await open()).headers.get("set-cookie"));
  });

  it("303 to a given path inside the app, with its query", async () => {
    expect((await withNext("/scorecard")).headers.get("location")).toBe("/scorecard");
    expect((await withNext("/physician-log?day=2026-11-28")).headers.get("location")).toBe("/physician-log?day=2026-11-28");
  });

  it("a next that leaves the app goes to /, still signed in as the member", async () => {
    for (const next of ["//evil.example", "https://evil.example/", "/\\evil", "javascript:alert(document.cookie)", "/\t/evil.example", "/.//evil.example", "scorecard"]) {
      const response = await withNext(next);
      expect(response.status, next).toBe(303);
      expect(response.headers.get("location"), next).toBe("/");
      expect(response.headers.get("set-cookie")).toBe(memberCookie);
    }
  });

  it("is Secure behind a proxy that says https, as the sign-in is, and not on http://localhost", async () => {
    const proxied = { "x-forwarded-proto": "https", "x-forwarded-host": "tufi.example" };
    const behindProxy = await open("?next=/scorecard", proxied);
    expect(behindProxy.headers.get("set-cookie")).toBe(`${memberCookie}; Secure`);
    expect(behindProxy.headers.get("set-cookie")).toBe((await signInAs("member", proxied)).headers.get("set-cookie"));
    // The location never names a host, not even the proxy's.
    expect(behindProxy.headers.get("location")).toBe("/scorecard");
    expect((await open()).headers.get("set-cookie")).not.toContain("Secure");
  });

  it("setting off or missing: 404 and no cookie", async () => {
    for (const value of ["false", "", "TRUE", "True", "1", "yes", " true"]) {
      vi.stubEnv("MEMBER_OPEN", value);
      await refused(await withNext("/scorecard"));
      expect(memberOpen()).toBe(false);
    }
    vi.stubEnv("MEMBER_OPEN", undefined);
    await refused(await open());
    expect(memberOpen()).toBe(false);
  });

  it("demo off or no key: 404 and no cookie, with the setting on", async () => {
    vi.stubEnv("DEMO_RESET_ENABLED", "false");
    await refused(await open());
    expect(memberOpen()).toBe(false);
    vi.stubEnv("DEMO_RESET_ENABLED", undefined);
    await refused(await open());
    vi.stubEnv("DEMO_RESET_ENABLED", "true");
    vi.stubEnv("DEMO_KEY", "");
    await refused(await open());
    expect(memberOpen()).toBe(false);
    vi.stubEnv("DEMO_KEY", undefined);
    await refused(await open());
  });

  it("memberOpen is on only with all three", () => {
    expect(memberOpen()).toBe(true);
  });

  it("memberAccess with the setting on and no valid cookie: not signed in", async () => {
    expect(await memberAccess()).toEqual({ signedIn: false, memberOpen: true });
    cookie = `${seed.member.id}.not-the-signature`;
    expect(await memberAccess()).toEqual({ signedIn: false, memberOpen: true });
  });

  it("memberAccess with the setting off asks neither the cookie nor the database: draw the page (D-138)", async () => {
    brokenDatabase = true;
    brokenCookies = true;
    cookie = `${seed.member.id}.${signatureFor(seed.member.id, KEY)}`;
    for (const [name, value] of [["MEMBER_OPEN", "false"], ["MEMBER_OPEN", undefined], ["DEMO_RESET_ENABLED", "false"], ["DEMO_KEY", ""]] as const) {
      vi.unstubAllEnvs();
      vi.stubEnv("MEMBER_OPEN", "true");
      vi.stubEnv("DEMO_RESET_ENABLED", "true");
      vi.stubEnv("DEMO_KEY", KEY);
      vi.stubEnv(name, value);
      connection.mockClear();
      expect(await memberAccess(), `${name}=${value}`).toEqual({ signedIn: true, memberOpen: false });
      // Read at request time, so a page is never built with the setting baked in.
      expect(connection).toHaveBeenCalledTimes(1);
    }
    // With the setting on, the same broken cookie store is still an error, as before (the database: below).
    vi.stubEnv("MEMBER_OPEN", "true");
    vi.stubEnv("DEMO_RESET_ENABLED", "true");
    vi.stubEnv("DEMO_KEY", KEY);
    await expect(memberAccess()).rejects.toThrow("the database is restarting");
  });
});

describe.skipIf(!test)("the cookie it sets, on the member's routes", () => {
  beforeEach(async () => {
    // The seeded member and reviewer, as the reset writes them. Left in place: tests never clean up.
    await testDeps.database
      .insert(accounts)
      .values([
        { id: seed.member.id, role: "member", firstName: seed.member.firstName },
        { id: seed.reviewer.id, role: "reviewer", firstName: seed.reviewer.firstName },
      ])
      // The shared test database may hold these ids from before D-067, with the old name.
      .onConflictDoUpdate({ target: accounts.id, set: { role: sql`excluded.role`, firstName: sql`excluded.first_name` } });
  });

  it("requireMember accepts it, requireReviewer does not, and memberAccess says signed in", async () => {
    cookie = cookieOf(await withNext("/scorecard"));
    expect(cookie).toBeDefined();
    expect(await requireMember()).toEqual({ id: seed.member.id, role: "member", firstName: seed.member.firstName });
    await expect(requireReviewer()).rejects.toMatchObject({ code: "not_signed_in" });
    expect(await memberAccess()).toEqual({ signedIn: true, memberOpen: true });
    // With the setting off afterwards nothing is asked: draw the page. The cookie still signs the member in on their routes.
    vi.stubEnv("MEMBER_OPEN", "false");
    expect(await memberAccess()).toEqual({ signedIn: true, memberOpen: false });
    expect((await requireMember()).id).toBe(seed.member.id);
  });

  it("the database down: with the setting on memberAccess throws, as before; with it off it draws the page", async () => {
    cookie = cookieOf(await open());
    brokenDatabase = true;
    await expect(memberAccess()).rejects.toThrow("the database is restarting");
    vi.stubEnv("MEMBER_OPEN", "false");
    expect(await memberAccess()).toEqual({ signedIn: true, memberOpen: false });
  });

  it("the reviewer's cookie is not a member's: memberAccess says not signed in", async () => {
    cookie = cookieOf(await signInAs("reviewer"));
    expect(await memberAccess()).toEqual({ signedIn: false, memberOpen: true });
  });
});
