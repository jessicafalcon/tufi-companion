// The Google driver of the calendar adapter (task 4.5; docs/contract.md, sections 4, 7 and 8).
//
// What it asks Google for is the free/busy permission only, and what it keeps is:
//   - in `calendar_tokens`, one row per member: the tokens, encrypted with TOKEN_ENCRYPTION_KEY;
//   - from a free/busy answer: the start and end of each busy interval, and nothing else.
// No event title, attendee or calendar name is requested, stored, logged or returned. The
// free/busy query does not carry them, and the answer is parsed down to `{ start, end }` anyway.
//
// No Google library: `fetch` and `node:crypto`. Every network call takes the `fetch` it is given,
// so the tests run with a faked one and make no live call.
import { createCipheriv, createDecipheriv, createHash, randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { z } from "zod";
import type { CalendarAdapter, CalendarReader, Clock, Interval } from "@/contract";
import type { Database } from "./event-store";
import { calendarTokens } from "./schema";

/** The only permission asked for: whether a time is free or busy. */
export const GOOGLE_FREEBUSY_SCOPE = "https://www.googleapis.com/auth/calendar.freebusy";
export const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_FREEBUSY_URL = "https://www.googleapis.com/calendar/v3/freeBusy";
/** The path of the callback route. The redirect address is the request's origin plus this. */
export const GOOGLE_CALLBACK_PATH = "/api/calendar/google/callback";

/** One call to Google may take this long. The slot screen then falls back to the fixture. */
export const GOOGLE_TIMEOUT_MS = 2000;
/** An access token is refreshed this long before it runs out. */
const REFRESH_MARGIN_MS = 60_000;

export type Fetch = typeof fetch;

export type GoogleConfig = { clientId: string; clientSecret: string; encryptionKey: string };

/** The three variables, or null when one is missing: Google sign-in is then not set up. */
export function googleConfig(env: Record<string, string | undefined> = process.env): GoogleConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID ?? "";
  const clientSecret = env.GOOGLE_CLIENT_SECRET ?? "";
  const encryptionKey = env.TOKEN_ENCRYPTION_KEY ?? "";
  return clientId && clientSecret && encryptionKey ? { clientId, clientSecret, encryptionKey } : null;
}

// --- The stored token, encrypted ---------------------------------------------------------------

/** What is encrypted into `calendar_tokens.encrypted_token`. Tokens and one time; nothing about the calendar. */
export const StoredToken = z
  .object({
    /** Null when Google returned none (it does so only on the first consent). The access token then lasts about an hour. */
    refreshToken: z.string().min(1).nullable(),
    accessToken: z.string().min(1),
    accessTokenExpiresAt: z.string().datetime(),
  })
  .strict();
export type StoredToken = z.infer<typeof StoredToken>;

/** TOKEN_ENCRYPTION_KEY is "any long random string": its SHA-256 is the 32-byte AES key. */
const aesKey = (encryptionKey: string) => createHash("sha256").update(encryptionKey, "utf8").digest();

/** AES-256-GCM with a fresh 12-byte nonce. The text is `v1.<nonce>.<tag>.<ciphertext>`, each part base64url. */
export function encryptToken(token: StoredToken, encryptionKey: string): string {
  const nonce = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", aesKey(encryptionKey), nonce);
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(StoredToken.parse(token)), "utf8"), cipher.final()]);
  return ["v1", nonce.toString("base64url"), cipher.getAuthTag().toString("base64url"), ciphertext.toString("base64url")].join(".");
}

/** Throws when the key is another one or the text was altered: GCM checks both. */
export function decryptToken(text: string, encryptionKey: string): StoredToken {
  const [version, nonce, tag, ciphertext] = text.split(".");
  if (version !== "v1" || !nonce || !tag || !ciphertext) throw new Error("The stored calendar token is not in the v1 format.");
  const decipher = createDecipheriv("aes-256-gcm", aesKey(encryptionKey), Buffer.from(nonce, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  const plain = Buffer.concat([decipher.update(Buffer.from(ciphertext, "base64url")), decipher.final()]).toString("utf8");
  return StoredToken.parse(JSON.parse(plain));
}

/** One row per member: an earlier one is replaced. */
export async function saveToken(database: Database, memberId: string, token: StoredToken, encryptionKey: string): Promise<void> {
  const encryptedToken = encryptToken(token, encryptionKey);
  await database.transaction(async (tx) => {
    await tx.delete(calendarTokens).where(eq(calendarTokens.memberId, memberId));
    await tx.insert(calendarTokens).values({ id: randomUUID(), memberId, encryptedToken });
  });
}

export async function loadToken(database: Database, memberId: string, encryptionKey: string): Promise<StoredToken | null> {
  const [row] = await database.select().from(calendarTokens).where(eq(calendarTokens.memberId, memberId)).limit(1);
  return row ? decryptToken(row.encryptedToken, encryptionKey) : null;
}

// --- Sign-in: the authorization-code flow -------------------------------------------------------

/**
 * The redirect address, derived in this one place: the origin the browser used, plus the callback
 * path. Behind a proxy (Docker, the tunnel, Qovery) the request's own address is an internal one,
 * so the forwarded host and protocol are preferred. Google only accepts an address registered for
 * the client, so a made-up Host header leads nowhere.
 */
export function redirectUri(request: Request): string {
  return `${requestOrigin(request)}${GOOGLE_CALLBACK_PATH}`;
}

/** The origin the browser used: the proxy's forwarded host and protocol when there are any, else the request's own. */
export function requestOrigin(request: Request): string {
  const url = new URL(request.url);
  const first = (value: string | null) => value?.split(",")[0]?.trim() || null;
  const host = first(request.headers.get("x-forwarded-host")) ?? first(request.headers.get("host")) ?? url.host;
  const protocol = first(request.headers.get("x-forwarded-proto")) ?? url.protocol.replace(":", "");
  return `${protocol}://${host}`;
}

/** Where the member is sent to sign in. Offline access, so Google returns a refresh token. */
export function authorizationUrl(input: { clientId: string; redirectUri: string; state: string }): string {
  const url = new URL(GOOGLE_AUTH_URL);
  url.search = new URLSearchParams({
    client_id: input.clientId,
    redirect_uri: input.redirectUri,
    response_type: "code",
    scope: GOOGLE_FREEBUSY_SCOPE,
    access_type: "offline",
    // Ask every time, so a second sign-in also returns a refresh token.
    prompt: "consent",
    state: input.state,
  }).toString();
  return url.toString();
}

/** The longest reason taken from a refusal. */
const REASON_LIMIT = 300;

/**
 * Google's own reason for a refusal, for the log: ` (PERMISSION_DENIED, accessNotConfigured: …)`,
 * or an empty string when the body gives none. Read only from an answer that is not 2xx, and only
 * from the error fields Google documents: for an API, `error.status`, the first
 * `error.errors[].reason` and `error.message`; for the token endpoint, `error` and
 * `error_description`. Capped, on one line, and with any secret of the request blanked in case a
 * body ever echoed one. Nothing of a successful answer, a header or a request body comes through here.
 */
async function refusalReason(response: Response, secrets: readonly (string | undefined)[]): Promise<string> {
  let body: unknown;
  try {
    body = JSON.parse((await response.text()).slice(0, 10_000));
  } catch {
    return "";
  }
  const text = (value: unknown) => (typeof value === "string" && value.trim() !== "" ? value.trim() : null);
  const error = (body as { error?: unknown } | null)?.error;
  let labels: (string | null)[];
  let message: string | null;
  if (error !== null && typeof error === "object") {
    const api = error as { status?: unknown; message?: unknown; errors?: unknown };
    const first = Array.isArray(api.errors) ? (api.errors[0] as { reason?: unknown } | undefined) : undefined;
    labels = [text(api.status), text(first?.reason)];
    message = text(api.message);
  } else {
    labels = [text(error)];
    message = text((body as { error_description?: unknown } | null)?.error_description);
  }
  const head = labels.filter((label): label is string => label !== null).join(", ");
  let reason = [head, message].filter((part) => part).join(": ");
  if (!reason) return "";
  for (const secret of secrets) if (secret) reason = reason.split(secret).join("[removed]");
  reason = reason.replace(/\s+/g, " ").replace(/[.\s]+$/, "");
  return ` (${reason.length > REASON_LIMIT ? `${reason.slice(0, REASON_LIMIT)}…` : reason})`;
}

const TokenResponse = z.object({
  access_token: z.string().min(1),
  expires_in: z.number().positive(),
  refresh_token: z.string().min(1).optional(),
  /** The permissions actually granted, space-separated. A person can untick one on Google's page. */
  scope: z.string().optional(),
});

/**
 * True only when Google's own answer lists the free/busy permission (D-126). The `scope` in the
 * callback's address is the browser's and is not read. A missing or empty list is not a grant.
 */
export function grantsFreeBusy(scope: string | undefined): boolean {
  return (scope ?? "").split(/\s+/).includes(GOOGLE_FREEBUSY_SCOPE);
}

/** Thrown by `exchangeCode` when the free/busy permission was not granted. The callback answers 403 and stores nothing. */
export class ScopeNotGrantedError extends Error {
  readonly code = "refused";
  constructor() {
    super("Google did not give access to the calendar's free and busy times.");
    this.name = "ScopeNotGrantedError";
  }
}

async function tokenRequest(fetcher: Fetch, form: Record<string, string>): Promise<z.infer<typeof TokenResponse>> {
  const response = await fetcher(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams(form).toString(),
    signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
  });
  if (!response.ok) {
    const secrets = [form.code, form.refresh_token, form.client_secret];
    throw new Error(`Google's token endpoint answered ${response.status} to ${form.grant_type}${await refusalReason(response, secrets)}.`);
  }
  return TokenResponse.parse(await response.json());
}

const expiresAt = (clock: Clock, seconds: number) => new Date(Date.parse(clock.now()) + seconds * 1000).toISOString();

/**
 * The callback's step: the code from Google for tokens. `previous` keeps an earlier refresh token if
 * Google sends none. Throws `ScopeNotGrantedError` when the free/busy permission was not granted, so
 * no token comes back to be stored without it.
 */
export async function exchangeCode(
  input: { config: GoogleConfig; code: string; redirectUri: string; clock: Clock; previous?: StoredToken | null },
  fetcher: Fetch = fetch,
): Promise<StoredToken> {
  const answer = await tokenRequest(fetcher, {
    grant_type: "authorization_code",
    code: input.code,
    client_id: input.config.clientId,
    client_secret: input.config.clientSecret,
    redirect_uri: input.redirectUri,
  });
  if (!grantsFreeBusy(answer.scope)) throw new ScopeNotGrantedError();
  return {
    refreshToken: answer.refresh_token ?? input.previous?.refreshToken ?? null,
    accessToken: answer.access_token,
    accessTokenExpiresAt: expiresAt(input.clock, answer.expires_in),
  };
}

async function refresh(config: GoogleConfig, token: StoredToken, clock: Clock, fetcher: Fetch): Promise<StoredToken> {
  if (!token.refreshToken) throw new Error("The access token ran out and there is no refresh token. Sign in with Google again.");
  const answer = await tokenRequest(fetcher, {
    grant_type: "refresh_token",
    refresh_token: token.refreshToken,
    client_id: config.clientId,
    client_secret: config.clientSecret,
  });
  return { refreshToken: answer.refresh_token ?? token.refreshToken, accessToken: answer.access_token, accessTokenExpiresAt: expiresAt(clock, answer.expires_in) };
}

// --- The driver ---------------------------------------------------------------------------------

/** Parsed with `strip`: whatever else an answer holds is dropped here and goes no further. */
const FreeBusyResponse = z.object({
  calendars: z.record(
    z.string(),
    z.object({
      busy: z.array(z.object({ start: z.string(), end: z.string() })).default([]),
      errors: z.array(z.unknown()).optional(),
    }),
  ),
});

/** Thrown when the member has not signed in with Google. The adapter then answers from the fixture. */
export class NoCalendarTokenError extends Error {
  constructor() {
    super("no Google token is stored for this member");
    this.name = "NoCalendarTokenError";
  }
}

export type GoogleCalendarDeps = { database: Database; clock: Clock; config: GoogleConfig; fetch?: Fetch };

/** `getBusy` from Google: the busy intervals of the member's primary calendar, as UTC instants. */
export function googleCalendar({ database, clock, config, fetch: fetcher = fetch }: GoogleCalendarDeps): CalendarAdapter {
  return {
    async getBusy(memberId, from, to): Promise<Interval[]> {
      let token = await loadToken(database, memberId, config.encryptionKey);
      if (!token) throw new NoCalendarTokenError();
      if (Date.parse(token.accessTokenExpiresAt) - Date.parse(clock.now()) <= REFRESH_MARGIN_MS) {
        token = await refresh(config, token, clock, fetcher);
        await saveToken(database, memberId, token, config.encryptionKey);
      }

      const response = await fetcher(GOOGLE_FREEBUSY_URL, {
        method: "POST",
        headers: { authorization: `Bearer ${token.accessToken}`, "content-type": "application/json" },
        // Times and the calendar to ask about. Nothing about the member goes to Google.
        body: JSON.stringify({ timeMin: from, timeMax: to, items: [{ id: "primary" }] }),
        signal: AbortSignal.timeout(GOOGLE_TIMEOUT_MS),
      });
      if (!response.ok) {
        const secrets = [token.accessToken, token.refreshToken ?? undefined, config.clientSecret];
        throw new Error(`Google's free/busy query answered ${response.status}${await refusalReason(response, secrets)}.`);
      }
      const calendars = Object.values(FreeBusyResponse.parse(await response.json()).calendars);
      if (calendars.length === 0 || calendars.some((c) => c.errors && c.errors.length > 0)) {
        throw new Error("Google's free/busy answer has no calendar, or reports an error for it.");
      }
      return calendars
        .flatMap((c) => c.busy)
        .map((b) => ({ start: new Date(b.start).toISOString(), end: new Date(b.end).toISOString() }))
        .sort((a, b) => Date.parse(a.start) - Date.parse(b.start));
    },
  };
}

/**
 * The adapter the app uses when CALENDAR_DRIVER is `google`: Google first, the fixture when Google
 * cannot answer (no token, a refusal, a network fault, or more than `timeoutMs`). The slot screen
 * therefore never breaks on the calendar. Each call logs one line saying which driver answered.
 */
export function withFixtureFallback(
  google: CalendarAdapter,
  fixture: CalendarAdapter,
  options: { timeoutMs?: number; log?: (line: string) => void } = {},
): CalendarReader {
  const { timeoutMs = 2 * GOOGLE_TIMEOUT_MS + 500, log = (line) => console.info(line) } = options;
  // Start and end only leave the adapter, whatever a driver's intervals carried (D-124 point 3, D-127).
  const startAndEnd = (busy: readonly Interval[]): Interval[] => busy.map((b) => ({ start: b.start, end: b.end }));
  async function readBusy(memberId: string, from: string, to: string): Promise<{ busy: Interval[]; answeredBy: "fixture" | "google" }> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const late = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error(`no answer within ${timeoutMs} ms`)), timeoutMs);
      });
      const busy = await Promise.race([google.getBusy(memberId, from, to), late]);
      log(`calendar: google answered (${busy.length} busy intervals)`);
      return { busy: startAndEnd(busy), answeredBy: "google" };
    } catch (error) {
      const busy = await fixture.getBusy(memberId, from, to);
      // The reason is one of this file's own messages or a network error's; never a token or an answer's body.
      log(`calendar: fixture answered, because google could not: ${error instanceof Error ? error.message : "unknown error"}`);
      // The fixture stood in for Google: its answer is sample data (D-051).
      return { busy: startAndEnd(busy), answeredBy: "fixture" };
    } finally {
      clearTimeout(timer);
    }
  }
  return {
    readBusy,
    async getBusy(memberId, from, to) {
      return (await readBusy(memberId, from, to)).busy;
    },
  };
}
