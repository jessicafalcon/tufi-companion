// The Google calendar driver (task 4.5), with a faked `fetch`: no test here reaches Google.
// The parts that store a token need TEST_DATABASE_URL and are skipped without it.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { dayStreamId } from "@/contract";
import { calendarAdapter, fixtureCalendar } from "./calendar";
import { fixedClock } from "./clock";
import { readStream, type Database } from "./event-store";
import {
  GOOGLE_FREEBUSY_SCOPE,
  GOOGLE_FREEBUSY_URL,
  GOOGLE_TOKEN_URL,
  NoCalendarTokenError,
  ScopeNotGrantedError,
  StoredToken,
  authorizationUrl,
  decryptToken,
  encryptToken,
  exchangeCode,
  googleCalendar,
  googleConfig,
  grantsFreeBusy,
  loadToken,
  redirectUri,
  saveToken,
  withFixtureFallback,
  type Fetch,
} from "./google-calendar";
import { accounts, calendarTokens } from "./schema";
import { closeTestDatabase, openTestDatabase } from "./testing/database";
import { ensureSlot, skipSlot } from "./workflow/slot";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

const config = { clientId: "client-id.apps.example", clientSecret: "client-secret-value", encryptionKey: "a long random string for the test" };
const now = "2026-11-28T15:02:30.000Z"; // 16:02 in Paris
const clock = fixedClock(now);
const token: StoredToken = { refreshToken: "refresh-token-value", accessToken: "access-token-value", accessTokenExpiresAt: "2026-11-28T15:50:00.000Z" };

/** A faked fetch: answers by address, and keeps every request it was given. */
function fakeFetch(answers: { token?: unknown; tokenStatus?: number; freeBusy?: unknown; freeBusyStatus?: number; hang?: boolean }) {
  const requests: { url: string; headers: Record<string, string>; body: string }[] = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, headers: (init?.headers ?? {}) as Record<string, string>, body: String(init?.body ?? "") });
    if (answers.hang) return new Promise<Response>(() => {});
    if (url === GOOGLE_TOKEN_URL) return Response.json(answers.token ?? { error: "invalid_grant" }, { status: answers.tokenStatus ?? (answers.token ? 200 : 400) });
    if (url === GOOGLE_FREEBUSY_URL) return Response.json(answers.freeBusy ?? {}, { status: answers.freeBusyStatus ?? 200 });
    throw new Error(`unexpected request to ${url}`);
  }) as Fetch;
  return { fetcher, requests };
}

/** What Google answers, plus fields a calendar API could carry and Tufi must never keep. */
const freeBusyAnswer = (busy: { start: string; end: string }[]) => ({
  kind: "calendar#freeBusy",
  timeMin: "2026-11-28T15:02:30.000Z",
  timeMax: "2026-11-29T22:00:00.000Z",
  calendars: {
    primary: {
      summary: "Nicolas's private calendar",
      busy: busy.map((b) => ({ ...b, summary: "Dentist with Dr Martin", attendees: [{ email: "someone@example.org" }], location: "Paris" })),
    },
  },
});

describe("the stored token", () => {
  it("is encrypted with AES-256-GCM and read back only with the same key", () => {
    const text = encryptToken(token, config.encryptionKey);
    expect(text).toMatch(/^v1\.[\w-]{16}\.[\w-]{22}\.[\w-]+$/);
    for (const secret of [token.accessToken, token.refreshToken!, "refreshToken", "accessToken"]) expect(text).not.toContain(secret);
    expect(decryptToken(text, config.encryptionKey)).toEqual(token);
    // A fresh nonce each time: the same token never gives the same text.
    expect(encryptToken(token, config.encryptionKey)).not.toBe(text);
    expect(() => decryptToken(text, "another key")).toThrow();
    const altered = `${text.slice(0, -2)}${text.endsWith("AA") ? "BB" : "AA"}`;
    expect(() => decryptToken(altered, config.encryptionKey)).toThrow();
  });

  it("holds the tokens and one time, and refuses anything else", () => {
    expect(Object.keys(StoredToken.parse(token)).sort()).toEqual(["accessToken", "accessTokenExpiresAt", "refreshToken"]);
    expect(() => encryptToken({ ...token, calendarName: "Private" } as StoredToken, config.encryptionKey)).toThrow();
  });
});

describe("the sign-in", () => {
  it("asks Google for the free/busy permission only, with offline access and the state", () => {
    const url = new URL(authorizationUrl({ clientId: config.clientId, redirectUri: "http://localhost:3000/api/calendar/google/callback", state: "state-1" }));
    expect(`${url.origin}${url.pathname}`).toBe("https://accounts.google.com/o/oauth2/v2/auth");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      client_id: config.clientId,
      redirect_uri: "http://localhost:3000/api/calendar/google/callback",
      response_type: "code",
      scope: "https://www.googleapis.com/auth/calendar.freebusy",
      access_type: "offline",
      prompt: "consent",
      state: "state-1",
    });
    expect(GOOGLE_FREEBUSY_SCOPE).toBe("https://www.googleapis.com/auth/calendar.freebusy");
  });

  it("derives the redirect address from the address the browser used", () => {
    const request = (url: string, headers: Record<string, string> = {}) => new Request(url, { headers });
    expect(redirectUri(request("http://localhost:3000/api/calendar/google/start"))).toBe("http://localhost:3000/api/calendar/google/callback");
    // Behind a proxy the request's own address is an internal one.
    expect(redirectUri(request("http://0.0.0.0:3000/api/calendar/google/start", { host: "localhost:3000" }))).toBe("http://localhost:3000/api/calendar/google/callback");
    expect(
      redirectUri(request("http://0.0.0.0:3000/api/calendar/google/start?x=1", { host: "10.0.0.7:3000", "x-forwarded-host": "tufi.example.org", "x-forwarded-proto": "https, http" })),
    ).toBe("https://tufi.example.org/api/calendar/google/callback");
  });

  it("exchanges the code for tokens, and keeps an earlier refresh token when Google sends none", async () => {
    const first = fakeFetch({ token: { access_token: "access-1", expires_in: 3599, refresh_token: "refresh-1", scope: GOOGLE_FREEBUSY_SCOPE, token_type: "Bearer", id_token: "not-kept" } });
    const stored = await exchangeCode({ config, code: "code-1", redirectUri: "http://localhost:3000/api/calendar/google/callback", clock }, first.fetcher);
    expect(stored).toEqual({ refreshToken: "refresh-1", accessToken: "access-1", accessTokenExpiresAt: "2026-11-28T16:02:29.000Z" });
    expect(first.requests).toHaveLength(1);
    expect(Object.fromEntries(new URLSearchParams(first.requests[0].body))).toEqual({
      grant_type: "authorization_code",
      code: "code-1",
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: "http://localhost:3000/api/calendar/google/callback",
    });

    const second = fakeFetch({ token: { access_token: "access-2", expires_in: 3599, scope: GOOGLE_FREEBUSY_SCOPE } });
    expect((await exchangeCode({ config, code: "code-2", redirectUri: "x", clock, previous: stored }, second.fetcher)).refreshToken).toBe("refresh-1");
    expect((await exchangeCode({ config, code: "code-3", redirectUri: "x", clock }, second.fetcher)).refreshToken).toBeNull();
  });

  describe("the granted permission (D-126)", () => {
    const answer = (scope?: string) => fakeFetch({ token: { access_token: "access-1", expires_in: 3599, refresh_token: "refresh-1", token_type: "Bearer", ...(scope === undefined ? {} : { scope }) } });
    const exchange = (scope?: string) => exchangeCode({ config, code: "code-1", redirectUri: "x", clock }, answer(scope).fetcher);

    it("granted: the free/busy permission in Google's answer gives the token, also among other permissions", async () => {
      expect(await exchange(GOOGLE_FREEBUSY_SCOPE)).toEqual({ refreshToken: "refresh-1", accessToken: "access-1", accessTokenExpiresAt: "2026-11-28T16:02:29.000Z" });
      expect((await exchange(`openid ${GOOGLE_FREEBUSY_SCOPE}  email`)).accessToken).toBe("access-1");
    });

    it("not granted: another permission, a broader one, a look-alike or an empty list gives no token, and the error is a refusal", async () => {
      for (const scope of ["openid email", "https://www.googleapis.com/auth/calendar", "https://www.googleapis.com/auth/calendar.readonly", `${GOOGLE_FREEBUSY_SCOPE}.extra`, `x${GOOGLE_FREEBUSY_SCOPE}`, "", "   "]) {
        const failure = await exchange(scope).catch((error: unknown) => error);
        expect(failure, scope).toBeInstanceOf(ScopeNotGrantedError);
        expect(failure).toMatchObject({ code: "refused", message: "Google did not give access to the calendar's free and busy times." });
      }
    });

    it("scope missing from Google's answer: no token", async () => {
      await expect(exchange(undefined)).rejects.toBeInstanceOf(ScopeNotGrantedError);
    });

    it("grantsFreeBusy reads a space-separated list and needs the exact permission", () => {
      expect(grantsFreeBusy(GOOGLE_FREEBUSY_SCOPE)).toBe(true);
      expect(grantsFreeBusy(`email\t${GOOGLE_FREEBUSY_SCOPE}\nopenid`)).toBe(true);
      expect(grantsFreeBusy(undefined)).toBe(false);
      expect(grantsFreeBusy("")).toBe(false);
      expect(grantsFreeBusy(GOOGLE_FREEBUSY_SCOPE.toUpperCase())).toBe(false);
      expect(grantsFreeBusy(`${GOOGLE_FREEBUSY_SCOPE},email`)).toBe(false);
    });
  });

  it("a refused code is an error that carries the status and Google's own reason, and no secret", async () => {
    const refused = fakeFetch({ token: { error: "invalid_grant", error_description: "Bad Request" }, tokenStatus: 400 });
    await expect(exchangeCode({ config, code: "bad", redirectUri: "x", clock }, refused.fetcher)).rejects.toThrow(
      "Google's token endpoint answered 400 to authorization_code (invalid_grant: Bad Request).",
    );
    // A body that echoed the code or the client's secret would have them blanked; a body with no reason adds nothing.
    const echo = fakeFetch({ token: { error: "invalid_client", error_description: `code the-code-value and ${config.clientSecret} were refused` }, tokenStatus: 401 });
    const failure = await exchangeCode({ config, code: "the-code-value", redirectUri: "x", clock }, echo.fetcher).catch((error: Error) => error.message);
    expect(failure).toBe("Google's token endpoint answered 401 to authorization_code (invalid_client: code [removed] and [removed] were refused).");
    const silent = fakeFetch({ token: { unexpected: true }, tokenStatus: 503 });
    await expect(exchangeCode({ config, code: "bad", redirectUri: "x", clock }, silent.fetcher)).rejects.toThrow("Google's token endpoint answered 503 to authorization_code.");
  });

  it("is set up only when all three variables are", () => {
    const env = { GOOGLE_CLIENT_ID: "a", GOOGLE_CLIENT_SECRET: "b", TOKEN_ENCRYPTION_KEY: "c" };
    expect(googleConfig(env)).toEqual({ clientId: "a", clientSecret: "b", encryptionKey: "c" });
    expect(googleConfig({ ...env, TOKEN_ENCRYPTION_KEY: "" })).toBeNull();
    expect(googleConfig({})).toBeNull();
  });
});

describe("the fallback to the fixture", () => {
  const fixture = fixtureCalendar(fixedClock("2026-11-28T08:00:00.000Z"));
  const from = "2026-11-28T06:00:00.000Z";
  const to = "2026-11-28T22:00:00.000Z";
  const fixtureBusy = [
    { start: "2026-11-28T06:30:00.000Z", end: "2026-11-28T07:15:00.000Z" },
    { start: "2026-11-28T08:00:00.000Z", end: "2026-11-28T08:45:00.000Z" },
  ];

  it("answers from Google when Google answers, and says so", async () => {
    const lines: string[] = [];
    const busy = [{ start: "2026-11-28T15:00:00.000Z", end: "2026-11-28T15:30:00.000Z" }];
    const adapter = withFixtureFallback({ getBusy: async () => busy }, fixture, { log: (line) => lines.push(line) });
    expect(await adapter.getBusy("m", from, to)).toEqual(busy);
    expect(lines).toEqual(["calendar: google answered (1 busy intervals)"]);
  });

  it("answers from the fixture when there is no token, when Google fails, and when Google is slow, and says which and why", async () => {
    const lines: string[] = [];
    const log = (line: string) => lines.push(line);
    const noToken = withFixtureFallback({ getBusy: async () => Promise.reject(new NoCalendarTokenError()) }, fixture, { log });
    const failing = withFixtureFallback({ getBusy: async () => Promise.reject(new Error("Google's free/busy query answered 503.")) }, fixture, { log });
    const slow = withFixtureFallback({ getBusy: () => new Promise(() => {}) }, fixture, { log, timeoutMs: 30 });
    for (const adapter of [noToken, failing, slow]) expect(await adapter.getBusy("m", from, to)).toEqual(fixtureBusy);
    expect(lines).toEqual([
      "calendar: fixture answered, because google could not: no Google token is stored for this member",
      "calendar: fixture answered, because google could not: Google's free/busy query answered 503.",
      "calendar: fixture answered, because google could not: no answer within 30 ms",
    ]);
  });

  it("readBusy says which driver answered, and passes on start and end only (D-051, D-127)", async () => {
    const quiet = { log: () => {} };
    const answer = [{ start: "2026-11-28T15:00:00.000Z", end: "2026-11-28T15:30:00.000Z", summary: "Dentist" }];
    const google = withFixtureFallback({ getBusy: async (): Promise<{ start: string; end: string }[]> => answer }, fixture, quiet);
    expect(await google.readBusy("m", from, to)).toEqual({ busy: [{ start: answer[0].start, end: answer[0].end }], answeredBy: "google" });
    expect(await google.getBusy("m", from, to)).toEqual([{ start: answer[0].start, end: answer[0].end }]);
    const failing = withFixtureFallback({ getBusy: async () => Promise.reject(new Error("503")) }, fixture, quiet);
    expect(await failing.readBusy("m", from, to)).toEqual({ busy: fixtureBusy, answeredBy: "fixture" });
    const slow = withFixtureFallback({ getBusy: () => new Promise(() => {}) }, fixture, { ...quiet, timeoutMs: 30 });
    expect(await slow.readBusy("m", from, to)).toEqual({ busy: fixtureBusy, answeredBy: "fixture" });
    const atEight = fixedClock("2026-11-28T08:00:00.000Z");
    expect(await calendarAdapter(atEight, undefined, {}).readBusy("m", from, to)).toEqual({ busy: fixtureBusy, answeredBy: "fixture" });
    expect(await calendarAdapter(atEight, undefined, { CALENDAR_DRIVER: "google" }).readBusy("m", from, to)).toEqual({ busy: fixtureBusy, answeredBy: "fixture" });
  });

  it("the fixture is the default driver, and the google driver without its variables is the fixture too", async () => {
    const atEight = fixedClock("2026-11-28T08:00:00.000Z");
    expect(await calendarAdapter(atEight, undefined, {}).getBusy("m", from, to)).toEqual(fixtureBusy);
    expect(await calendarAdapter(atEight, undefined, { CALENDAR_DRIVER: "fixture" }).getBusy("m", from, to)).toEqual(fixtureBusy);
    expect(await calendarAdapter(atEight, undefined, { CALENDAR_DRIVER: "google" }).getBusy("m", from, to)).toEqual(fixtureBusy);
    expect(() => calendarAdapter(atEight, undefined, { CALENDAR_DRIVER: "outlook" })).toThrow(/not a driver/);
  });
});

describe.skipIf(!test)("the Google driver, with a database", () => {
  const database = test?.database as Database;
  const member = async () => {
    const id = randomUUID();
    await database.insert(accounts).values({ id, role: "member", firstName: "Nicolas" });
    return id;
  };
  const rows = (memberId: string) => database.select().from(calendarTokens).where(eq(calendarTokens.memberId, memberId));
  const from = now;
  const to = "2026-11-29T22:00:00.000Z";

  it("stores one row per member that holds an id, the member and the encrypted token, and nothing readable", async () => {
    const memberId = await member();
    await saveToken(database, memberId, token, config.encryptionKey);
    await saveToken(database, memberId, { ...token, accessToken: "access-token-second" }, config.encryptionKey);
    const stored = await rows(memberId);
    expect(stored).toHaveLength(1);
    expect(Object.keys(stored[0]).sort()).toEqual(["encryptedToken", "id", "memberId"]);
    expect(stored[0].encryptedToken).toMatch(/^v1\./);
    for (const readable of ["access-token", "refresh-token", "accessToken", "refreshToken", "calendar", "Nicolas"]) expect(JSON.stringify(stored[0])).not.toContain(readable);
    expect(await loadToken(database, memberId, config.encryptionKey)).toEqual({ ...token, accessToken: "access-token-second" });
    expect(await loadToken(database, await member(), config.encryptionKey)).toBeNull();
  });

  it("asks Google only for free and busy times of the primary calendar, and returns only starts and ends", async () => {
    const memberId = await member();
    await saveToken(database, memberId, token, config.encryptionKey);
    const google = fakeFetch({
      freeBusy: freeBusyAnswer([
        { start: "2026-11-28T19:00:00+01:00", end: "2026-11-28T19:45:00+01:00" },
        { start: "2026-11-28T15:00:00Z", end: "2026-11-28T15:30:00Z" },
      ]),
    });
    const busy = await googleCalendar({ database, clock, config, fetch: google.fetcher }).getBusy(memberId, from, to);

    // UTC instants, in order, and nothing but a start and an end: no title, attendee, place or calendar name.
    expect(busy).toEqual([
      { start: "2026-11-28T15:00:00.000Z", end: "2026-11-28T15:30:00.000Z" },
      { start: "2026-11-28T18:00:00.000Z", end: "2026-11-28T18:45:00.000Z" },
    ]);
    for (const interval of busy) expect(Object.keys(interval).sort()).toEqual(["end", "start"]);
    expect(JSON.stringify(busy)).not.toMatch(/Dentist|Martin|someone@|Paris|private/i);

    // One request, to the free/busy query, with the times and the calendar asked about, and no member id.
    expect(google.requests).toHaveLength(1);
    expect(google.requests[0].url).toBe("https://www.googleapis.com/calendar/v3/freeBusy");
    expect(google.requests[0].headers.authorization).toBe("Bearer access-token-value");
    expect(JSON.parse(google.requests[0].body)).toEqual({ timeMin: from, timeMax: to, items: [{ id: "primary" }] });
    expect(google.requests[0].body).not.toContain(memberId);

    // The stored row is unchanged by a read: still only the encrypted tokens.
    expect(Object.keys(decryptToken((await rows(memberId))[0].encryptedToken, config.encryptionKey)).sort()).toEqual(["accessToken", "accessTokenExpiresAt", "refreshToken"]);
  });

  it("refreshes an access token that is about to run out, stores the new one, and then asks", async () => {
    const memberId = await member();
    await saveToken(database, memberId, { ...token, accessTokenExpiresAt: "2026-11-28T15:03:00.000Z" }, config.encryptionKey);
    const google = fakeFetch({ token: { access_token: "access-token-new", expires_in: 3600 }, freeBusy: freeBusyAnswer([]) });
    expect(await googleCalendar({ database, clock, config, fetch: google.fetcher }).getBusy(memberId, from, to)).toEqual([]);
    expect(google.requests.map((r) => r.url)).toEqual([GOOGLE_TOKEN_URL, GOOGLE_FREEBUSY_URL]);
    expect(Object.fromEntries(new URLSearchParams(google.requests[0].body))).toEqual({
      grant_type: "refresh_token",
      refresh_token: "refresh-token-value",
      client_id: config.clientId,
      client_secret: config.clientSecret,
    });
    expect(google.requests[1].headers.authorization).toBe("Bearer access-token-new");
    expect(await loadToken(database, memberId, config.encryptionKey)).toEqual({
      refreshToken: "refresh-token-value",
      accessToken: "access-token-new",
      accessTokenExpiresAt: "2026-11-28T16:02:30.000Z",
    });
  });

  it("fails, for the fallback to catch, with no token, a refusal, or an error reported for the calendar", async () => {
    const memberId = await member();
    const adapter = (answers: Parameters<typeof fakeFetch>[0]) => googleCalendar({ database, clock, config, fetch: fakeFetch(answers).fetcher });
    await expect(adapter({}).getBusy(memberId, from, to)).rejects.toThrow(NoCalendarTokenError);
    await saveToken(database, memberId, token, config.encryptionKey);
    await expect(adapter({ freeBusyStatus: 401 }).getBusy(memberId, from, to)).rejects.toThrow("Google's free/busy query answered 401.");
    await expect(adapter({ freeBusy: { calendars: { primary: { errors: [{ reason: "notFound" }], busy: [] } } } }).getBusy(memberId, from, to)).rejects.toThrow(/reports an error/);
    await expect(adapter({ freeBusy: { calendars: {} } }).getBusy(memberId, from, to)).rejects.toThrow(/no calendar/);
  });

  it("readBusy through the Google driver: 'google' when Google answered, with start and end only, and 'fixture' with no token (D-051)", async () => {
    const memberId = await member();
    const busy = { start: "2026-11-28T16:00:00Z", end: "2026-11-28T16:30:00Z", summary: "Dentist", attendees: [{ email: "someone@example.com" }] };
    const google = fakeFetch({ freeBusy: { kind: "calendar#freeBusy", calendars: { primary: { busy: [busy] } } } });
    const fixture = fixtureCalendar(clock);
    const calendar = withFixtureFallback(googleCalendar({ database, clock, config, fetch: google.fetcher }), fixture, { log: () => {} });
    expect(await calendar.readBusy(memberId, from, to)).toEqual({ busy: await fixture.getBusy(memberId, from, to), answeredBy: "fixture" });
    await saveToken(database, memberId, token, config.encryptionKey);
    const read = await calendar.readBusy(memberId, from, to);
    expect(read).toEqual({ busy: [{ start: "2026-11-28T16:00:00.000Z", end: "2026-11-28T16:30:00.000Z" }], answeredBy: "google" });
    expect(JSON.stringify(read)).not.toMatch(/Dentist|someone|summary|attendees/);
  });

  it("when Google refuses, the log line carries Google's own reason, capped, and never a token", async () => {
    const memberId = await member();
    await saveToken(database, memberId, token, config.encryptionKey);
    const fixture = fixtureCalendar(clock);
    const refusedWith = async (answers: Parameters<typeof fakeFetch>[0]) => {
      const lines: string[] = [];
      const google = fakeFetch(answers);
      const adapter = withFixtureFallback(googleCalendar({ database, clock, config, fetch: google.fetcher }), fixture, { log: (line) => lines.push(line) });
      // The fallback is as before: the fixture's answer.
      expect(await adapter.getBusy(memberId, from, to)).toEqual(await fixture.getBusy(memberId, from, to));
      expect(lines).toHaveLength(1);
      for (const secret of [token.accessToken, token.refreshToken!, config.clientSecret, "Bearer", "timeMin"]) expect(lines[0]).not.toContain(secret);
      return lines[0];
    };

    // The Calendar API not enabled in the Cloud project, as Google words it.
    const notEnabled = {
      error: {
        code: 403,
        message: "Google Calendar API has not been used in project 123456789 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/calendar-json.googleapis.com/overview?project=123456789 then retry.",
        errors: [{ message: "Google Calendar API has not been used…", domain: "usageLimits", reason: "accessNotConfigured" }],
        status: "PERMISSION_DENIED",
      },
    };
    expect(await refusedWith({ freeBusy: notEnabled, freeBusyStatus: 403 })).toBe(
      "calendar: fixture answered, because google could not: Google's free/busy query answered 403 (PERMISSION_DENIED, accessNotConfigured: Google Calendar API has not been used in project 123456789 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/calendar-json.googleapis.com/overview?project=123456789 then retry).",
    );

    // The permission was not granted on Google's page.
    const noScope = { error: { code: 403, message: "Request had insufficient authentication scopes.", errors: [{ reason: "insufficientPermissions" }], status: "PERMISSION_DENIED" } };
    expect(await refusedWith({ freeBusy: noScope, freeBusyStatus: 403 })).toBe(
      "calendar: fixture answered, because google could not: Google's free/busy query answered 403 (PERMISSION_DENIED, insufficientPermissions: Request had insufficient authentication scopes).",
    );

    // A long reason is cut, a body that echoes the token has it blanked, and a body that is not JSON adds nothing.
    const long = await refusedWith({ freeBusy: { error: { status: "PERMISSION_DENIED", message: `${"x".repeat(500)} ${token.accessToken}` } }, freeBusyStatus: 403 });
    expect(long.length).toBeLessThan(420);
    expect(long.endsWith("…).")).toBe(true);
    expect(await refusedWith({ freeBusy: { error: { status: "UNAUTHENTICATED", message: `Invalid Credentials ${token.accessToken}` } }, freeBusyStatus: 401 })).toBe(
      "calendar: fixture answered, because google could not: Google's free/busy query answered 401 (UNAUTHENTICATED: Invalid Credentials [removed]).",
    );
    expect(await refusedWith({ freeBusy: "<html>Service unavailable</html>", freeBusyStatus: 503 })).toBe(
      "calendar: fixture answered, because google could not: Google's free/busy query answered 503.",
    );

    // The refresh refused: the token endpoint's own two fields.
    await saveToken(database, memberId, { ...token, accessTokenExpiresAt: "2026-11-28T15:03:00.000Z" }, config.encryptionKey);
    expect(await refusedWith({ token: { error: "invalid_grant", error_description: "Token has been expired or revoked." }, tokenStatus: 400 })).toBe(
      "calendar: fixture answered, because google could not: Google's token endpoint answered 400 to refresh_token (invalid_grant: Token has been expired or revoked).",
    );
  });

  it("a busy event in the Google calendar moves the proposed slot, and without a token the fixture answers", async () => {
    const lines: string[] = [];
    const slotDeps = (memberId: string, busy: { start: string; end: string }[]) => {
      const google = fakeFetch({ freeBusy: freeBusyAnswer(busy) });
      const calendar = withFixtureFallback(googleCalendar({ database, clock, config, fetch: google.fetcher }), fixtureCalendar(clock), { log: (line) => lines.push(line) });
      return { deps: { database, clock, calendar }, google };
    };

    // Free now (16:02 in Paris): the slot is now.
    const free = await member();
    await saveToken(database, free, token, config.encryptionKey);
    expect((await ensureSlot(slotDeps(free, []).deps, free)).proposedSlot).toMatchObject({ start: "2026-11-28T15:02:00.000Z", isNow: true });

    // A busy event from 16:00 to 16:30: the slot moves to 16:30.
    const busyMember = await member();
    await saveToken(database, busyMember, token, config.encryptionKey);
    const busy = slotDeps(busyMember, [{ start: "2026-11-28T15:00:00Z", end: "2026-11-28T15:30:00Z" }]);
    expect((await ensureSlot(busy.deps, busyMember)).proposedSlot).toMatchObject({ start: "2026-11-28T15:30:00.000Z", end: "2026-11-28T15:40:00.000Z", isNow: false });

    // The screen polls: later reads of the same slot do not ask Google again. A decline does.
    for (let poll = 0; poll < 5; poll += 1) await ensureSlot(busy.deps, busyMember);
    expect(busy.google.requests).toHaveLength(1);
    await skipSlot(busy.deps, busyMember);
    expect(busy.google.requests).toHaveLength(2);

    // No event of the day holds anything but times and the rule's version.
    const dayEvents = await readStream(database, { stream: "day", streamId: dayStreamId(busyMember, "2026-11-28") });
    expect(JSON.stringify(dayEvents)).not.toMatch(/Dentist|Martin|someone@|private/i);

    // A member who never signed in with Google: the fixture answers (free in the afternoon), and the log says so.
    const noToken = await member();
    expect((await ensureSlot(slotDeps(noToken, [{ start: "2026-11-28T15:00:00Z", end: "2026-11-28T15:30:00Z" }]).deps, noToken)).proposedSlot).toMatchObject({ isNow: true });
    expect(lines).toEqual([
      "calendar: google answered (0 busy intervals)",
      "calendar: google answered (1 busy intervals)",
      "calendar: google answered (1 busy intervals)",
      "calendar: fixture answered, because google could not: no Google token is stored for this member",
    ]);
  });
});
