// The nudge channel (docs/contract.md, section 8; D-054): one fixed message to the member's own phone.
// Three drivers, chosen by NUDGE_DRIVER: 'none' (the default: there is no nudge), 'page' (nothing
// leaves the app; the message is read from MemberToday.nudge) and 'whatsapp' (one HTTPS request,
// with no package). WHATSAPP_PROVIDER picks who carries the WhatsApp message: 'meta' (the default:
// Meta's WhatsApp Cloud API), 'twilio' (Twilio's WhatsApp sandbox) or 'callmebot' (CallMeBot's free API).
//
// With 'whatsapp' the member's phone number and the fixed text go to that provider. The number is read
// from NUDGE_TO at the moment of sending and is never stored, logged or returned; neither is the
// token. A send that fails for any reason falls back to the page and never throws.
import type { NudgeChannel } from "@/contract";

export type NudgeDriver = "none" | "page" | "whatsapp";
export type Fetch = typeof fetch;
type Env = Record<string, string | undefined>;
type Log = Pick<Console, "warn">;

/** NUDGE_DRIVER: 'none' (the default, also when unset or empty), 'page' or 'whatsapp'. Anything else is refused. */
export function nudgeDriverFrom(env: Env = process.env): NudgeDriver {
  const driver = env.NUDGE_DRIVER || "none";
  if (driver !== "none" && driver !== "page" && driver !== "whatsapp") {
    throw new Error(`NUDGE_DRIVER="${driver}" is not a driver. Use "none", "page" or "whatsapp".`);
  }
  return driver;
}

export type WhatsappProvider = "meta" | "twilio" | "callmebot";

/** WHATSAPP_PROVIDER: 'meta' (the default, also when unset or empty), 'twilio' or 'callmebot'. Anything else is refused. */
export function whatsappProviderFrom(env: Env = process.env): WhatsappProvider {
  const provider = env.WHATSAPP_PROVIDER || "meta";
  if (provider !== "meta" && provider !== "twilio" && provider !== "callmebot") {
    throw new Error(`WHATSAPP_PROVIDER="${provider}" is not a provider. Use "meta", "twilio" or "callmebot".`);
  }
  return provider;
}

/** The 'page' driver: nothing is sent anywhere. */
export const pageNudge: NudgeChannel = { sendNudge: async () => ({ channel: "page", delivered: true }) };

const onPage = { channel: "page", delivered: false } as const;
const TWILIO_VARIABLES = ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_FROM", "NUDGE_TO"] as const;
export const NUDGE_TIMEOUT_MS = 5000;

/**
 * The 'whatsapp' driver through Twilio (WHATSAPP_PROVIDER=twilio). One request:
 *   POST https://api.twilio.com/2010-04-01/Accounts/<TWILIO_ACCOUNT_SID>/Messages.json
 *   Authorization: Basic base64(<TWILIO_ACCOUNT_SID>:<TWILIO_AUTH_TOKEN>)
 *   Content-Type: application/x-www-form-urlencoded
 *   To=whatsapp:<NUDGE_TO>&From=whatsapp:<TWILIO_WHATSAPP_FROM>&Body=<text>
 * A 2xx answer means Twilio accepted the message. Any other answer, a missing variable, no answer
 * within five seconds or a thrown error is `{ channel: 'page', delivered: false }`.
 * A failure is logged with the HTTP status and Twilio's error code only.
 */
export function whatsappNudge(env: Env = process.env, fetcher: Fetch = fetch, log: Log = console, timeoutMs = NUDGE_TIMEOUT_MS): NudgeChannel {
  return {
    async sendNudge(_memberId, text) {
      try {
        // Read now, at the moment of sending, and kept in this call only.
        const missing = TWILIO_VARIABLES.filter((name) => !env[name]);
        if (missing.length > 0) {
          log.warn(`nudge: not sent by whatsapp, ${missing.join(", ")} not set. Shown on the page instead.`);
          return onPage;
        }
        const sid = env.TWILIO_ACCOUNT_SID as string;
        const response = await fetcher(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
          method: "POST",
          headers: {
            authorization: `Basic ${Buffer.from(`${sid}:${env.TWILIO_AUTH_TOKEN}`).toString("base64")}`,
            "content-type": "application/x-www-form-urlencoded",
          },
          body: new URLSearchParams({ To: `whatsapp:${env.NUDGE_TO}`, From: `whatsapp:${env.TWILIO_WHATSAPP_FROM}`, Body: text }).toString(),
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (response.ok) return { channel: "whatsapp", delivered: true };
        log.warn(`nudge: whatsapp answered ${response.status}, Twilio error code ${await twilioCode(response)}. Shown on the page instead.`);
        return onPage;
      } catch (error) {
        // The error's name only: its message or cause could carry the address, and so the account.
        log.warn(`nudge: whatsapp did not answer (${error instanceof Error ? error.name : "unknown error"}). Shown on the page instead.`);
        return onPage;
      }
    },
  };
}

/** Twilio's own error code from a refused request's body (`{ code, message, more_info, status }`). Only the number is read. */
async function twilioCode(response: Response): Promise<string> {
  try {
    const code = ((await response.json()) as { code?: unknown } | null)?.code;
    return typeof code === "number" && Number.isInteger(code) ? String(code) : "unknown";
  } catch {
    return "unknown";
  }
}

/** What CallMeBot's page says when it has taken the message. */
const CALLMEBOT_TAKEN = /message\s+(queued|sent)/i;

/**
 * The 'whatsapp' driver through CallMeBot (WHATSAPP_PROVIDER=callmebot), for a trial Twilio account that
 * refuses free text (error 21654). CallMeBot's free API sends only to the phone that activated the key,
 * which is the member's own phone here. One request:
 *   GET https://api.callmebot.com/whatsapp.php?phone=<NUDGE_TO>&text=<text>&apikey=<CALLMEBOT_APIKEY>
 * It answers an HTML page that echoes the text. The message is taken only on a 2xx answer whose page
 * says "Message queued" or "Message sent" (as seen on 28 Nov 2026: "Message queued. You will receive
 * it in a few seconds."), so a page about a bad key, or a word in the echoed text, is never read as sent.
 * Anything else, a missing variable, no answer within five seconds or a thrown error is the page.
 * Neither the number nor the key is logged: the log has the HTTP status only.
 */
export function callmebotNudge(env: Env = process.env, fetcher: Fetch = fetch, log: Log = console, timeoutMs = NUDGE_TIMEOUT_MS): NudgeChannel {
  return {
    async sendNudge(_memberId, text) {
      try {
        const missing = (["CALLMEBOT_APIKEY", "NUDGE_TO"] as const).filter((name) => !env[name]);
        if (missing.length > 0) {
          log.warn(`nudge: not sent by whatsapp (callmebot), ${missing.join(", ")} not set. Shown on the page instead.`);
          return onPage;
        }
        const query = new URLSearchParams({ phone: env.NUDGE_TO as string, text, apikey: env.CALLMEBOT_APIKEY as string });
        const response = await fetcher(`https://api.callmebot.com/whatsapp.php?${query.toString()}`, { signal: AbortSignal.timeout(timeoutMs) });
        const page = response.ok ? await response.text() : "";
        if (CALLMEBOT_TAKEN.test(page.replaceAll(text, ""))) return { channel: "whatsapp", delivered: true };
        log.warn(`nudge: callmebot answered ${response.status} without "Message queued". Shown on the page instead.`);
        return onPage;
      } catch (error) {
        log.warn(`nudge: callmebot did not answer (${error instanceof Error ? error.name : "unknown error"}). Shown on the page instead.`);
        return onPage;
      }
    },
  };
}

/**
 * The 'whatsapp' driver through Meta's WhatsApp Cloud API (the default; WHATSAPP_PROVIDER=meta): Meta's own API,
 * which delivers in a second or two, with the free test number of a Meta developer app. Free text is
 * taken only inside the 24-hour window: the phone must have written to the test number in the last
 * 24 hours (otherwise Meta answers error 131047). One request:
 *   POST https://graph.facebook.com/<META_GRAPH_VERSION, default v23.0>/<META_PHONE_NUMBER_ID>/messages
 *   Authorization: Bearer <META_WHATSAPP_TOKEN>
 *   Content-Type: application/json
 *   { "messaging_product": "whatsapp", "recipient_type": "individual", "to": <NUDGE_TO>, "type": "text",
 *     "text": { "preview_url": false, "body": <text> } }
 * The message is taken only on a 2xx answer that carries a message id (`messages[0].id`).
 * Anything else, a missing variable, no answer within five seconds or a thrown error is the page.
 * A failure is logged with the HTTP status and Meta's error code only: neither the number nor the token.
 */
export function metaNudge(env: Env = process.env, fetcher: Fetch = fetch, log: Log = console, timeoutMs = NUDGE_TIMEOUT_MS): NudgeChannel {
  return {
    async sendNudge(_memberId, text) {
      try {
        const missing = (["META_WHATSAPP_TOKEN", "META_PHONE_NUMBER_ID", "NUDGE_TO"] as const).filter((name) => !env[name]);
        if (missing.length > 0) {
          log.warn(`nudge: not sent by whatsapp (meta), ${missing.join(", ")} not set. Shown on the page instead.`);
          return onPage;
        }
        const version = env.META_GRAPH_VERSION?.trim() || META_GRAPH_VERSION;
        const response = await fetcher(`https://graph.facebook.com/${encodeURIComponent(version)}/${encodeURIComponent(env.META_PHONE_NUMBER_ID as string)}/messages`, {
          method: "POST",
          headers: { authorization: `Bearer ${env.META_WHATSAPP_TOKEN}`, "content-type": "application/json" },
          body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", to: env.NUDGE_TO, type: "text", text: { preview_url: false, body: text } }),
          signal: AbortSignal.timeout(timeoutMs),
        });
        const answer = await readJson(response);
        if (response.ok && typeof answer?.messages?.[0]?.id === "string") return { channel: "whatsapp", delivered: true };
        const code = answer?.error?.code;
        log.warn(`nudge: meta answered ${response.status}, error code ${typeof code === "number" && Number.isInteger(code) ? code : "unknown"}. Shown on the page instead.`);
        return onPage;
      } catch (error) {
        log.warn(`nudge: meta did not answer (${error instanceof Error ? error.name : "unknown error"}). Shown on the page instead.`);
        return onPage;
      }
    },
  };
}

/** The Graph API version when META_GRAPH_VERSION is not set: the one Meta's getting-started page uses. */
export const META_GRAPH_VERSION = "v23.0";

type MetaAnswer = { messages?: { id?: unknown }[]; error?: { code?: unknown } } | null;

/** The answer's JSON, or null when there is none: only `messages[0].id` and `error.code` are read. */
async function readJson(response: Response): Promise<MetaAnswer> {
  try {
    return (await response.json()) as MetaAnswer;
  } catch {
    return null;
  }
}

/** The channel for this process, or null when NUDGE_DRIVER is 'none': there is then no nudge at all. */
export function nudgeChannel(env: Env = process.env, fetcher: Fetch = fetch, log: Log = console): NudgeChannel | null {
  const driver = nudgeDriverFrom(env);
  if (driver === "none") return null;
  if (driver === "page") return pageNudge;
  const provider = whatsappProviderFrom(env);
  if (provider === "twilio") return whatsappNudge(env, fetcher, log);
  if (provider === "callmebot") return callmebotNudge(env, fetcher, log);
  return metaNudge(env, fetcher, log);
}

/**
 * The link in the message: NUDGE_LINK_URL, else the address the request came from, marked `via=tufi`
 * so a session started from it is not doubled as one the member opened themselves (D-249).
 */
export const nudgeLink = (origin: string, env: Env = process.env): string => {
  const url = new URL(env.NUDGE_LINK_URL?.trim() || origin);
  url.searchParams.set("via", "tufi");
  return url.toString();
};
