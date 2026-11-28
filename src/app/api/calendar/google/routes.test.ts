// The two Google sign-in routes (task 4.5), through the route functions, with a faked `fetch`.
// Needs TEST_DATABASE_URL; skipped without it. The sign-in check is the real one, reading replaced cookies.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Database } from "@/db/event-store";
import { GOOGLE_TOKEN_URL, decryptToken } from "@/db/google-calendar";
import { accounts, calendarTokens } from "@/db/schema";
import { closeTestDatabase, openTestDatabase } from "@/db/testing/database";
import { signedAccount } from "../../_lib/sign-in";
import { GET as callback } from "./callback/route";
import { GET as start } from "./start/route";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

const database = test?.database as Database;
let cookieJar: Record<string, string> = {};

vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => (name in cookieJar ? { value: cookieJar[name] } : undefined) }) }));
vi.mock("@/db/client", () => ({ db: () => database }));

const env = { DEMO_KEY: "a key for the google routes test", GOOGLE_CLIENT_ID: "client-id.apps.example", GOOGLE_CLIENT_SECRET: "client-secret-value", TOKEN_ENCRYPTION_KEY: "a long random string for the test" };
const at = (path: string) => new Request(`http://localhost:3000/api/calendar/google/${path}`, { headers: { host: "localhost:3000" } });
const rows = (memberId: string) => database.select().from(calendarTokens).where(eq(calendarTokens.memberId, memberId));

async function signedInMember() {
  const id = randomUUID();
  await database.insert(accounts).values({ id, role: "member", firstName: "Nicolas" });
  cookieJar = { tufi_account: signedAccount(id, env.DEMO_KEY) };
  return id;
}

/** Runs the start route and keeps its state cookie, as a browser would. Returns the state sent to Google. */
async function started() {
  const response = await start(at("start"));
  expect(response.status).toBe(302);
  const cookie = response.headers.get("set-cookie")!;
  const state = /^tufi_google_state=([\w-]+);/.exec(cookie)![1];
  cookieJar.tufi_google_state = state;
  return { response, cookie, state };
}

describe.skipIf(!test)("the Google sign-in routes", () => {
  beforeEach(() => {
    for (const [name, value] of Object.entries(env)) vi.stubEnv(name, value);
    cookieJar = {};
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("start: 401 when not signed in, 404 when Google is not set up", async () => {
    expect((await start(at("start"))).status).toBe(401);
    await signedInMember();
    vi.stubEnv("GOOGLE_CLIENT_SECRET", "");
    const response = await start(at("start"));
    expect(response.status).toBe(404);
    expect((await response.json()).error.message).toBe("Google sign-in is not set up on this server.");
  });

  it("start: sends the member to Google with the free/busy permission, this server's callback address and a state kept in a cookie", async () => {
    await signedInMember();
    const { response, cookie, state } = await started();
    const location = new URL(response.headers.get("location")!);
    expect(`${location.origin}${location.pathname}`).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(location.searchParams)).toEqual({
      client_id: env.GOOGLE_CLIENT_ID,
      redirect_uri: "http://localhost:3000/api/calendar/google/callback",
      response_type: "code",
      scope: "https://www.googleapis.com/auth/calendar.freebusy",
      access_type: "offline",
      prompt: "consent",
      state,
    });
    expect(state.length).toBeGreaterThanOrEqual(43);
    expect(cookie).toBe(`tufi_google_state=${state}; Path=/api/calendar/google; HttpOnly; SameSite=Lax; Max-Age=600`);
    // The address never carries the client's secret.
    expect(location.toString()).not.toContain(env.GOOGLE_CLIENT_SECRET);
    // A second start gives another state.
    expect((await started()).state).not.toBe(state);
  });

  it("callback: refuses a state that is not this browser's, a refusal by Google and a missing code, and stores nothing", async () => {
    const memberId = await signedInMember();
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    const { state } = await started();

    expect((await callback(at("callback?code=abc&state=another-state"))).status).toBe(403);
    expect((await callback(at("callback?code=abc"))).status).toBe(403);
    expect((await callback(at(`callback?error=access_denied&state=${state}`))).status).toBe(403);
    expect((await callback(at(`callback?state=${state}`))).status).toBe(422);
    // Without the cookie, also with the right state in the address.
    delete cookieJar.tufi_google_state;
    expect((await callback(at(`callback?code=abc&state=${state}`))).status).toBe(403);
    // Not signed in.
    cookieJar = { tufi_google_state: state };
    expect((await callback(at(`callback?code=abc&state=${state}`))).status).toBe(401);

    expect(fetcher).not.toHaveBeenCalled();
    expect(await rows(memberId)).toEqual([]);
  });

  it("callback: exchanges the code, stores the tokens encrypted for the signed-in member, and returns to the member's screen", async () => {
    const memberId = await signedInMember();
    const requests: { url: string; body: string }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      requests.push({ url: String(url), body: String(init.body) });
      return Response.json({ access_token: "access-from-google", expires_in: 3599, refresh_token: "refresh-from-google", scope: "https://www.googleapis.com/auth/calendar.freebusy", token_type: "Bearer" });
    });
    const { state } = await started();

    const response = await callback(at(`callback?code=the-code&state=${state}&scope=https://www.googleapis.com/auth/calendar.freebusy`));
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("http://localhost:3000/");
    expect(response.headers.get("set-cookie")).toBe("tufi_google_state=; Path=/api/calendar/google; HttpOnly; SameSite=Lax; Max-Age=0");

    expect(requests).toHaveLength(1);
    expect(requests[0].url).toBe(GOOGLE_TOKEN_URL);
    expect(Object.fromEntries(new URLSearchParams(requests[0].body))).toMatchObject({
      grant_type: "authorization_code",
      code: "the-code",
      redirect_uri: "http://localhost:3000/api/calendar/google/callback",
    });

    const stored = await rows(memberId);
    expect(stored).toHaveLength(1);
    expect(JSON.stringify(stored[0])).not.toMatch(/access-from-google|refresh-from-google/);
    expect(decryptToken(stored[0].encryptedToken, env.TOKEN_ENCRYPTION_KEY)).toMatchObject({ refreshToken: "refresh-from-google", accessToken: "access-from-google" });
  });

  it("callback: a sign-in without the free/busy permission is refused with 403, stores nothing and keeps an earlier row (D-126)", async () => {
    const memberId = await signedInMember();
    const log = vi.spyOn(console, "info").mockImplementation(() => {});
    const answers: Record<string, unknown>[] = [
      // Not granted: the box was unticked, and Google answers with the other permissions only.
      { access_token: "access-unticked", expires_in: 3599, refresh_token: "refresh-unticked", scope: "openid email", token_type: "Bearer" },
      // The scope is missing from the answer.
      { access_token: "access-no-scope", expires_in: 3599, refresh_token: "refresh-no-scope", token_type: "Bearer" },
    ];
    for (const answer of answers) {
      vi.stubGlobal("fetch", async () => Response.json(answer));
      const { state } = await started();
      // The address claims the permission; only Google's answer counts.
      const response = await callback(at(`callback?code=the-code&state=${state}&scope=https://www.googleapis.com/auth/calendar.freebusy`));
      expect(response.status).toBe(403);
      expect(await response.json()).toEqual({ error: { code: "refused", message: "Google did not give access to the calendar's free and busy times." } });
      expect(await rows(memberId)).toEqual([]);
    }
    expect(log).toHaveBeenCalledWith("calendar: google sign-in not stored, the free/busy permission was not granted");
    expect(JSON.stringify(log.mock.calls)).not.toMatch(/access-|refresh-/);

    // Granted: stored. A later sign-in without the permission leaves that row as it was.
    vi.stubGlobal("fetch", async () => Response.json({ access_token: "access-granted", expires_in: 3599, refresh_token: "refresh-granted", scope: "https://www.googleapis.com/auth/calendar.freebusy", token_type: "Bearer" }));
    expect((await callback(at(`callback?code=the-code&state=${(await started()).state}`))).status).toBe(302);
    const [kept] = await rows(memberId);
    vi.stubGlobal("fetch", async () => Response.json(answers[0]));
    expect((await callback(at(`callback?code=the-code&state=${(await started()).state}`))).status).toBe(403);
    expect(await rows(memberId)).toEqual([kept]);
    expect(decryptToken(kept.encryptedToken, env.TOKEN_ENCRYPTION_KEY).accessToken).toBe("access-granted");
    vi.restoreAllMocks();
  });

  it("callback: when Google refuses the code, the answer is an error and nothing is stored", async () => {
    const memberId = await signedInMember();
    vi.stubGlobal("fetch", async () => Response.json({ error: "invalid_grant" }, { status: 400 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const { state } = await started();
    expect((await callback(at(`callback?code=used-twice&state=${state}`))).status).toBe(500);
    expect(await rows(memberId)).toEqual([]);
    vi.restoreAllMocks();
  });
});
