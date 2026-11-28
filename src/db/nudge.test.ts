// The nudge channel (D-054). No test makes a real request: `fetch` is a fake that records what it was given.
// Every value below is made up: the account, the token and the two phone numbers.
import { describe, expect, it } from "vitest";
import { META_GRAPH_VERSION, NUDGE_TIMEOUT_MS, callmebotNudge, metaNudge, nudgeChannel, nudgeDriverFrom, nudgeLink, pageNudge, whatsappNudge, whatsappProviderFrom, type Fetch } from "./nudge";

const SID = "ACmadeup0000000000000000000000000";
const TOKEN = "made-up-auth-token-9f3b";
const FROM = "+14150000001";
const TO = "+33600000002";
const env = () => ({ NUDGE_DRIVER: "whatsapp", WHATSAPP_PROVIDER: "twilio", TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: TOKEN, TWILIO_WHATSAPP_FROM: FROM, NUDGE_TO: TO });
const TEXT = "Tufi: you're free and with energy right now. Ten minutes? https://tufi.example";

type Call = { url: string; init: RequestInit };
function fake(answer: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetcher = (async (url: RequestInfo | URL, init?: RequestInit) => {
    const call = { url: String(url), init: init ?? {} };
    calls.push(call);
    return answer(call);
  }) as Fetch;
  return { calls, fetcher };
}
const logTo = () => {
  const lines: string[] = [];
  return { lines, log: { warn: (...args: unknown[]) => void lines.push(args.map(String).join(" ")) } };
};
const created = () => new Response(JSON.stringify({ sid: "SMmadeup", status: "queued", to: `whatsapp:${TO}` }), { status: 201 });
/** Nothing that identifies the phone or opens the account, in any form it could take. */
const secrets = [TO, TO.slice(1), encodeURIComponent(TO), TOKEN, Buffer.from(`${SID}:${TOKEN}`).toString("base64"), FROM];
const holdsNoSecret = (value: unknown) => {
  const text = typeof value === "string" ? value : JSON.stringify(value);
  for (const secret of secrets) expect(text).not.toContain(secret);
};

describe("NUDGE_DRIVER", () => {
  it("is 'none' when unset or empty, 'page' or 'whatsapp' when asked for, and anything else is refused", () => {
    expect(nudgeDriverFrom({})).toBe("none");
    expect(nudgeDriverFrom({ NUDGE_DRIVER: "" })).toBe("none");
    expect(nudgeDriverFrom({ NUDGE_DRIVER: "none" })).toBe("none");
    expect(nudgeDriverFrom({ NUDGE_DRIVER: "page" })).toBe("page");
    expect(nudgeDriverFrom({ NUDGE_DRIVER: "whatsapp" })).toBe("whatsapp");
    expect(() => nudgeDriverFrom({ NUDGE_DRIVER: "sms" })).toThrow(/not a driver/);
    expect(() => nudgeChannel({ NUDGE_DRIVER: "sms" })).toThrow(/not a driver/);
  });

  it("'none' gives no channel at all", () => {
    expect(nudgeChannel({})).toBeNull();
    expect(nudgeChannel({ ...env(), NUDGE_DRIVER: "none" })).toBeNull();
  });

  it("'page' sends nothing and says the message is on the page, also with the Twilio variables set", async () => {
    const { calls, fetcher } = fake(created);
    const channel = nudgeChannel({ ...env(), NUDGE_DRIVER: "page" }, fetcher)!;
    expect(await channel.sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: true });
    expect(await pageNudge.sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: true });
    expect(calls).toEqual([]);
  });

  it("the link is NUDGE_LINK_URL, else the address the request came from", () => {
    expect(nudgeLink("https://from.example", {})).toBe("https://from.example/?via=tufi");
    expect(nudgeLink("https://from.example", { NUDGE_LINK_URL: "" })).toBe("https://from.example/?via=tufi");
    expect(nudgeLink("https://from.example", { NUDGE_LINK_URL: " https://tufi.example " })).toBe("https://tufi.example/?via=tufi");
    // A link that already has a query keeps it (D-249).
    expect(nudgeLink("https://from.example", { NUDGE_LINK_URL: "https://tufi.example/?scorer=standin" })).toBe("https://tufi.example/?scorer=standin&via=tufi");
  });
});

describe("the whatsapp driver", () => {
  it("makes exactly one request, of the shape Twilio's Messages resource takes", async () => {
    const { calls, fetcher } = fake(created);
    const { lines, log } = logTo();
    const result = await nudgeChannel(env(), fetcher, log)!.sendNudge("m1", TEXT);
    expect(result).toEqual({ channel: "whatsapp", delivered: true });
    expect(calls).toHaveLength(1);
    const [{ url, init }] = calls;
    expect(url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${SID}/Messages.json`);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      authorization: `Basic ${Buffer.from(`${SID}:${TOKEN}`).toString("base64")}`,
      "content-type": "application/x-www-form-urlencoded",
    });
    // The body, as sent and as a form: the plus signs are escaped, so they are not read as spaces.
    expect(init.body).toBe(`To=whatsapp%3A%2B33600000002&From=whatsapp%3A%2B14150000001&Body=${new URLSearchParams({ b: TEXT }).toString().slice(2)}`);
    expect(Object.fromEntries(new URLSearchParams(init.body as string))).toEqual({ To: `whatsapp:${TO}`, From: `whatsapp:${FROM}`, Body: TEXT });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(lines).toEqual([]);
    holdsNoSecret(result);
  });

  it("reads the phone number and the token at the moment of sending, not when the channel is made", async () => {
    const { calls, fetcher } = fake(created);
    const live: Record<string, string | undefined> = { NUDGE_DRIVER: "whatsapp", WHATSAPP_PROVIDER: "twilio" };
    const channel = nudgeChannel(live, fetcher, logTo().log)!;
    Object.assign(live, env());
    expect(await channel.sendNudge("m1", TEXT)).toEqual({ channel: "whatsapp", delivered: true });
    expect(new URLSearchParams(calls[0].init.body as string).get("To")).toBe(`whatsapp:${TO}`);
    // And nothing of them is kept on the channel.
    holdsNoSecret(Object.entries(channel).map(([key, value]) => [key, String(value)]));
  });

  it.each(TWILIO_NAMES())("with %s missing it makes no request and falls back to the page", async (name) => {
    const { calls, fetcher } = fake(created);
    const { lines, log } = logTo();
    const result = await whatsappNudge({ ...env(), [name]: "" }, fetcher, log).sendNudge("m1", TEXT);
    expect(result).toEqual({ channel: "page", delivered: false });
    expect(calls).toEqual([]);
    expect(lines).toEqual([`nudge: not sent by whatsapp, ${name} not set. Shown on the page instead.`]);
    for (const line of lines) holdsNoSecret(line);
  });

  it("an answer that is not 2xx falls back to the page, and the log has the status and Twilio's code only", async () => {
    // What Twilio answers when the phone has not joined the sandbox or the account may not send: a JSON error.
    const refused = () =>
      new Response(JSON.stringify({ code: 63007, message: `Twilio could not find a Channel with the specified From address whatsapp:${FROM} to whatsapp:${TO}`, more_info: "https://www.twilio.com/docs/errors/63007", status: 400 }), { status: 400 });
    const { calls, fetcher } = fake(refused);
    const { lines, log } = logTo();
    const result = await whatsappNudge(env(), fetcher, log).sendNudge("m1", TEXT);
    expect(result).toEqual({ channel: "page", delivered: false });
    expect(calls).toHaveLength(1);
    expect(lines).toEqual(["nudge: whatsapp answered 400, Twilio error code 63007. Shown on the page instead."]);
    for (const line of lines) holdsNoSecret(line);
    holdsNoSecret(result);
  });

  it.each([
    ["401 with a JSON error", () => new Response(JSON.stringify({ code: 20003, message: "Authenticate", status: 401 }), { status: 401 }), "nudge: whatsapp answered 401, Twilio error code 20003. Shown on the page instead."],
    ["500 with a body that is not JSON", () => new Response(`<html>upstream error for ${TO}</html>`, { status: 500 }), "nudge: whatsapp answered 500, Twilio error code unknown. Shown on the page instead."],
    ["429 with a code that is not a number", () => new Response(JSON.stringify({ code: `leak ${TOKEN}` }), { status: 429 }), "nudge: whatsapp answered 429, Twilio error code unknown. Shown on the page instead."],
    ["302, which is not 2xx", () => new Response(null, { status: 302 }), "nudge: whatsapp answered 302, Twilio error code unknown. Shown on the page instead."],
  ])("%s: the page, and one log line without the body", async (_name, answer, line) => {
    const { fetcher } = fake(answer);
    const { lines, log } = logTo();
    expect(await whatsappNudge(env(), fetcher, log).sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: false });
    expect(lines).toEqual([line]);
    for (const logged of lines) holdsNoSecret(logged);
  });

  it("every 2xx answer counts as sent", async () => {
    for (const status of [200, 201, 202]) {
      const { fetcher } = fake(() => new Response("{}", { status }));
      expect(await whatsappNudge(env(), fetcher, logTo().log).sendNudge("m1", TEXT)).toEqual({ channel: "whatsapp", delivered: true });
    }
  });

  it("no answer in time: the request is abandoned, and the nudge falls back to the page", async () => {
    expect(NUDGE_TIMEOUT_MS).toBe(5000);
    // A server that never answers; the fake gives up only when the request's own signal fires.
    const { fetcher } = fake(({ init }) => new Promise<Response>((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason))));
    const { lines, log } = logTo();
    const started = performance.now();
    const result = await whatsappNudge(env(), fetcher, log, 30).sendNudge("m1", TEXT);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(result).toEqual({ channel: "page", delivered: false });
    expect(lines).toEqual(["nudge: whatsapp did not answer (TimeoutError). Shown on the page instead."]);
  });

  it("a thrown error never leaves the channel, and its message is not logged", async () => {
    const { fetcher } = fake(() => {
      throw new TypeError(`fetch failed for https://api.twilio.com/…/${SID} with ${TOKEN} to ${TO}`);
    });
    const { lines, log } = logTo();
    const result = await whatsappNudge(env(), fetcher, log).sendNudge("m1", TEXT);
    expect(result).toEqual({ channel: "page", delivered: false });
    expect(lines).toEqual(["nudge: whatsapp did not answer (TypeError). Shown on the page instead."]);
    for (const line of lines) holdsNoSecret(line);
    // Something thrown that is not an Error.
    const odd = fake(() => { throw `${TO}`; });
    const second = logTo();
    expect(await whatsappNudge(env(), odd.fetcher, second.log).sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: false });
    expect(second.lines).toEqual(["nudge: whatsapp did not answer (unknown error). Shown on the page instead."]);
  });
});

function TWILIO_NAMES() {
  return ["TWILIO_ACCOUNT_SID", "TWILIO_AUTH_TOKEN", "TWILIO_WHATSAPP_FROM", "NUDGE_TO"];
}

describe("the whatsapp driver through CallMeBot (WHATSAPP_PROVIDER=callmebot)", () => {
  // Made up, like every value above. CallMeBot's free API sends only to the phone that activated the key.
  const APIKEY = "7654321";
  const cmb = () => ({ NUDGE_DRIVER: "whatsapp", WHATSAPP_PROVIDER: "callmebot", NUDGE_TO: TO, CALLMEBOT_APIKEY: APIKEY });
  // The page CallMeBot answered on 28 Nov 2026 for a message it took, with the text echoed in it.
  const queuedPage = (text: string) =>
    new Response(`<html><body><p>Message to: ${TO}</p><p>Text to send: ${text}</p><p><b>Message queued.</b> You will receive it in a few seconds.</p></body></html>`, { status: 200 });
  const cmbSecrets = [...secrets, APIKEY, `apikey=${APIKEY}`];
  const holdsNoCmbSecret = (value: unknown) => {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    for (const secret of cmbSecrets) expect(text).not.toContain(secret);
  };

  it("makes exactly one GET to CallMeBot's WhatsApp API, with the number, the text and the key encoded", async () => {
    const { calls, fetcher } = fake(() => queuedPage(TEXT));
    const { lines, log } = logTo();
    const result = await nudgeChannel(cmb(), fetcher, log)!.sendNudge("m1", TEXT);
    expect(result).toEqual({ channel: "whatsapp", delivered: true });
    expect(calls).toHaveLength(1);
    const [{ url, init }] = calls;
    const sent = new URL(url);
    expect(`${sent.origin}${sent.pathname}`).toBe("https://api.callmebot.com/whatsapp.php");
    expect(Object.fromEntries(sent.searchParams)).toEqual({ phone: TO, text: TEXT, apikey: APIKEY });
    // The plus sign of the number is escaped, so it is not read as a space; so are the apostrophe and the link.
    expect(url).toContain("phone=%2B33600000002&");
    expect(url).toContain("you%27re");
    expect(url).toContain("https%3A%2F%2Ftufi.example");
    // A plain GET: no body, no method other than the default, no Twilio header.
    expect(init.method).toBeUndefined();
    expect(init.body).toBeUndefined();
    expect(init.headers).toBeUndefined();
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(lines).toEqual([]);
    holdsNoCmbSecret(result);
  });

  it("needs none of the Twilio values, and never calls Twilio", async () => {
    const { calls, fetcher } = fake(() => queuedPage(TEXT));
    expect(await nudgeChannel(cmb(), fetcher, logTo().log)!.sendNudge("m1", TEXT)).toEqual({ channel: "whatsapp", delivered: true });
    expect(await nudgeChannel({ ...env(), ...cmb() }, fetcher, logTo().log)!.sendNudge("m1", TEXT)).toEqual({ channel: "whatsapp", delivered: true });
    expect(calls).toHaveLength(2);
    for (const call of calls) expect(call.url).not.toContain("twilio");
  });

  it("WHATSAPP_PROVIDER=twilio keeps Twilio, exactly as before, also with a CallMeBot key set", async () => {
    const { calls, fetcher } = fake(created);
    const result = await nudgeChannel({ ...env(), CALLMEBOT_APIKEY: APIKEY, WHATSAPP_PROVIDER: "twilio" }, fetcher, logTo().log)!.sendNudge("m1", TEXT);
    expect(result).toEqual({ channel: "whatsapp", delivered: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`https://api.twilio.com/2010-04-01/Accounts/${SID}/Messages.json`);
  });

  it("'page' and 'none' send nothing, also with WHATSAPP_PROVIDER=callmebot", async () => {
    const { calls, fetcher } = fake(() => queuedPage(TEXT));
    expect(await nudgeChannel({ ...cmb(), NUDGE_DRIVER: "page" }, fetcher)!.sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: true });
    expect(nudgeChannel({ ...cmb(), NUDGE_DRIVER: "none" }, fetcher)).toBeNull();
    expect(nudgeChannel({ ...cmb(), NUDGE_DRIVER: "" }, fetcher)).toBeNull();
    expect(calls).toEqual([]);
  });

  it.each(["CALLMEBOT_APIKEY", "NUDGE_TO"])("with %s missing it makes no request and falls back to the page", async (name) => {
    for (const missing of [{ [name]: "" }, { [name]: undefined }]) {
      const { calls, fetcher } = fake(() => queuedPage(TEXT));
      const { lines, log } = logTo();
      const result = await callmebotNudge({ ...cmb(), ...missing }, fetcher, log).sendNudge("m1", TEXT);
      expect(result).toEqual({ channel: "page", delivered: false });
      expect(calls).toEqual([]);
      expect(lines).toEqual([`nudge: not sent by whatsapp (callmebot), ${name} not set. Shown on the page instead.`]);
      for (const line of lines) holdsNoCmbSecret(line);
    }
  });

  it("with both missing, the log names both", async () => {
    const { lines, log } = logTo();
    expect(await callmebotNudge({ WHATSAPP_PROVIDER: "callmebot" }, fake(() => queuedPage(TEXT)).fetcher, log).sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: false });
    expect(lines).toEqual(["nudge: not sent by whatsapp (callmebot), CALLMEBOT_APIKEY, NUDGE_TO not set. Shown on the page instead."]);
  });

  it("reads the number and the key at the moment of sending, not when the channel is made", async () => {
    const { calls, fetcher } = fake(() => queuedPage(TEXT));
    const live: Record<string, string | undefined> = { NUDGE_DRIVER: "whatsapp", WHATSAPP_PROVIDER: "callmebot" };
    const channel = nudgeChannel(live, fetcher, logTo().log)!;
    Object.assign(live, cmb());
    expect(await channel.sendNudge("m1", TEXT)).toEqual({ channel: "whatsapp", delivered: true });
    expect(new URL(calls[0].url).searchParams.get("apikey")).toBe(APIKEY);
    holdsNoCmbSecret(Object.entries(channel).map(([key, value]) => [key, String(value)]));
  });

  it.each([
    ["'Message queued.' (the page seen on 28 Nov 2026)", "<p>Message queued. You will receive it in a few seconds.</p>"],
    ["'Message Sent'", "<b>Message Sent</b> to the phone"],
    ["'Message queued' over a line break", "Message\n queued"],
  ])("a 2xx page that says %s counts as sent", async (_name, page) => {
    for (const status of [200, 201, 203]) {
      const { fetcher } = fake(() => new Response(page, { status }));
      expect(await callmebotNudge(cmb(), fetcher, logTo().log).sendNudge("m1", TEXT)).toEqual({ channel: "whatsapp", delivered: true });
    }
  });

  it.each([
    ["a bad key", `<p>APIKey is invalid. Please check the apikey for ${TO}</p>`],
    ["a phone that has not activated the bot", "<p>You need to get the apikey from the bot before using the API</p>"],
    ["an empty page", ""],
    ["a page that says only 'queued' or 'sent'", "<p>Your request is queued</p><p>sent?</p>"],
  ])("a 200 page about %s falls back to the page, and the log has the status only", async (_name, page) => {
    const { calls, fetcher } = fake(() => new Response(page, { status: 200 }));
    const { lines, log } = logTo();
    const result = await callmebotNudge(cmb(), fetcher, log).sendNudge("m1", TEXT);
    expect(result).toEqual({ channel: "page", delivered: false });
    expect(calls).toHaveLength(1);
    expect(lines).toEqual(['nudge: callmebot answered 200 without "Message queued". Shown on the page instead.']);
    for (const line of lines) holdsNoCmbSecret(line);
  });

  it("the words 'Message queued' in the echoed text are not read as sent", async () => {
    const text = "Tufi: Message queued? Ten minutes? https://tufi.example";
    const { fetcher } = fake(() => new Response(`<p>Text to send: ${text}</p><p>APIKey is invalid</p>`, { status: 200 }));
    expect(await callmebotNudge(cmb(), fetcher, logTo().log).sendNudge("m1", text)).toEqual({ channel: "page", delivered: false });
    // And the same text, when CallMeBot did take it, is sent.
    const taken = fake(() => queuedPage(text));
    expect(await callmebotNudge(cmb(), taken.fetcher, logTo().log).sendNudge("m1", text)).toEqual({ channel: "whatsapp", delivered: true });
  });

  it.each([400, 401, 403, 404, 429, 500, 502, 302])("an answer %i falls back to the page, even if its body says 'Message queued'", async (status) => {
    const { fetcher } = fake(() => new Response(status === 302 ? null : `Message queued for ${TO} with ${APIKEY}`, { status }));
    const { lines, log } = logTo();
    expect(await callmebotNudge(cmb(), fetcher, log).sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: false });
    expect(lines).toEqual([`nudge: callmebot answered ${status} without "Message queued". Shown on the page instead.`]);
    for (const line of lines) holdsNoCmbSecret(line);
  });

  it("no answer in time: the request is abandoned, and the nudge falls back to the page", async () => {
    const { fetcher } = fake(({ init }) => new Promise<Response>((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason))));
    const { lines, log } = logTo();
    const started = performance.now();
    const result = await callmebotNudge(cmb(), fetcher, log, 30).sendNudge("m1", TEXT);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(result).toEqual({ channel: "page", delivered: false });
    expect(lines).toEqual(["nudge: callmebot did not answer (TimeoutError). Shown on the page instead."]);
  });

  it("a thrown error never leaves the channel, and neither its message nor the address is logged", async () => {
    const { fetcher } = fake(({ url }) => {
      throw new TypeError(`fetch failed for ${url}`);
    });
    const { lines, log } = logTo();
    expect(await callmebotNudge(cmb(), fetcher, log).sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: false });
    expect(lines).toEqual(["nudge: callmebot did not answer (TypeError). Shown on the page instead."]);
    for (const line of lines) holdsNoCmbSecret(line);
    const odd = fake(() => {
      throw `${TO} ${APIKEY}`;
    });
    const second = logTo();
    expect(await callmebotNudge(cmb(), odd.fetcher, second.log).sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: false });
    expect(second.lines).toEqual(["nudge: callmebot did not answer (unknown error). Shown on the page instead."]);
  });

  it("a body that cannot be read falls back to the page", async () => {
    const broken = new Response("x", { status: 200 });
    Object.defineProperty(broken, "text", { value: () => Promise.reject(new TypeError("body stream already read")) });
    const { lines, log } = logTo();
    expect(await callmebotNudge(cmb(), fake(() => broken).fetcher, log).sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: false });
    expect(lines).toEqual(["nudge: callmebot did not answer (TypeError). Shown on the page instead."]);
  });

  it("sends the text exactly, with an accent, an emoji, a new line and an ampersand", async () => {
    const text = "Tufi: déjà 16:45 & you're free \u{1F353}\nTen minutes? https://tufi.example/?a=1&b=2";
    const { calls, fetcher } = fake(() => queuedPage(text));
    expect(await callmebotNudge(cmb(), fetcher, logTo().log).sendNudge("m1", text)).toEqual({ channel: "whatsapp", delivered: true });
    expect(new URL(calls[0].url).searchParams.get("text")).toBe(text);
    expect(new URL(calls[0].url).searchParams.get("apikey")).toBe(APIKEY);
  });
});

describe("the whatsapp driver through Meta's WhatsApp Cloud API (WHATSAPP_PROVIDER=meta)", () => {
  // Made up, like every value above.
  const META_TOKEN = "EAAmadeupmetatoken0000";
  const PHONE_ID = "109876543210987";
  const meta = () => ({ NUDGE_DRIVER: "whatsapp", WHATSAPP_PROVIDER: "meta", NUDGE_TO: TO, META_WHATSAPP_TOKEN: META_TOKEN, META_PHONE_NUMBER_ID: PHONE_ID });
  // What Meta answers for a message it took (its docs, "Send messages").
  const accepted = () =>
    new Response(JSON.stringify({ messaging_product: "whatsapp", contacts: [{ input: TO, wa_id: TO.slice(1) }], messages: [{ id: "wamid.HBgLmadeup" }] }), { status: 200 });
  const metaError = (status: number, code: number, details = "") =>
    new Response(JSON.stringify({ error: { message: `(#${code}) for ${TO} ${details}`, type: "OAuthException", code, error_data: { messaging_product: "whatsapp", details: `${details} ${TO}` }, fbtrace_id: "Amadeup" } }), { status });
  const metaSecrets = [...secrets, META_TOKEN, `Bearer ${META_TOKEN}`];
  const holdsNoMetaSecret = (value: unknown) => {
    const text = typeof value === "string" ? value : JSON.stringify(value);
    for (const secret of metaSecrets) expect(text).not.toContain(secret);
  };

  it("makes exactly one POST to the Graph API's messages edge, with the text as a free-form WhatsApp text", async () => {
    const { calls, fetcher } = fake(accepted);
    const { lines, log } = logTo();
    const result = await nudgeChannel(meta(), fetcher, log)!.sendNudge("m1", TEXT);
    expect(result).toEqual({ channel: "whatsapp", delivered: true });
    expect(calls).toHaveLength(1);
    const [{ url, init }] = calls;
    expect(url).toBe(`https://graph.facebook.com/${META_GRAPH_VERSION}/${PHONE_ID}/messages`);
    expect(META_GRAPH_VERSION).toBe("v23.0");
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({ authorization: `Bearer ${META_TOKEN}`, "content-type": "application/json" });
    expect(JSON.parse(init.body as string)).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: TO,
      type: "text",
      text: { preview_url: false, body: TEXT },
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(lines).toEqual([]);
    holdsNoMetaSecret(result);
  });

  it("META_GRAPH_VERSION, when set, is the version in the address", async () => {
    const { calls, fetcher } = fake(accepted);
    await metaNudge({ ...meta(), META_GRAPH_VERSION: " v26.0 " }, fetcher, logTo().log).sendNudge("m1", TEXT);
    await metaNudge({ ...meta(), META_GRAPH_VERSION: "" }, fetcher, logTo().log).sendNudge("m1", TEXT);
    expect(calls.map((c) => c.url)).toEqual([`https://graph.facebook.com/v26.0/${PHONE_ID}/messages`, `https://graph.facebook.com/v23.0/${PHONE_ID}/messages`]);
  });

  it("sends the text exactly, with an accent, an emoji, quotes, a new line and an ampersand", async () => {
    const text = 'Tufi: déjà 16:45 & "you\'re" free \u{1F353}\nTen minutes? https://tufi.example/?a=1&b=2';
    const { calls, fetcher } = fake(accepted);
    expect(await metaNudge(meta(), fetcher, logTo().log).sendNudge("m1", text)).toEqual({ channel: "whatsapp", delivered: true });
    expect(JSON.parse(calls[0].init.body as string).text.body).toBe(text);
  });

  it("needs none of the Twilio or CallMeBot values, and calls nothing else", async () => {
    const { calls, fetcher } = fake(accepted);
    expect(await nudgeChannel(meta(), fetcher, logTo().log)!.sendNudge("m1", TEXT)).toEqual({ channel: "whatsapp", delivered: true });
    expect(await nudgeChannel({ ...env(), CALLMEBOT_APIKEY: "123", ...meta() }, fetcher, logTo().log)!.sendNudge("m1", TEXT)).toEqual({ channel: "whatsapp", delivered: true });
    expect(calls).toHaveLength(2);
    for (const call of calls) expect(call.url.startsWith("https://graph.facebook.com/")).toBe(true);
  });

  it.each([undefined, ""])("Meta is the default: WHATSAPP_PROVIDER=%j sends through Meta, also with the Twilio and CallMeBot values set", async (provider) => {
    const { calls, fetcher } = fake(accepted);
    const result = await nudgeChannel({ ...env(), CALLMEBOT_APIKEY: "123", ...meta(), WHATSAPP_PROVIDER: provider }, fetcher, logTo().log)!.sendNudge("m1", TEXT);
    expect(result).toEqual({ channel: "whatsapp", delivered: true });
    expect(calls).toHaveLength(1);
    expect(calls[0].url).toBe(`https://graph.facebook.com/${META_GRAPH_VERSION}/${PHONE_ID}/messages`);
  });

  it("with the default provider and no Meta value, nothing is sent: the page, and the log names what is missing", async () => {
    const { calls, fetcher } = fake(created);
    const { lines, log } = logTo();
    const twilioOnly = { ...env(), WHATSAPP_PROVIDER: undefined };
    expect(await nudgeChannel(twilioOnly, fetcher, log)!.sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: false });
    expect(calls).toEqual([]);
    expect(lines).toEqual(["nudge: not sent by whatsapp (meta), META_WHATSAPP_TOKEN, META_PHONE_NUMBER_ID not set. Shown on the page instead."]);
  });

  it("WHATSAPP_PROVIDER is 'meta' when unset or empty, 'twilio' or 'callmebot' when asked for, and anything else is refused", () => {
    expect(whatsappProviderFrom({})).toBe("meta");
    expect(whatsappProviderFrom({ WHATSAPP_PROVIDER: "" })).toBe("meta");
    expect(whatsappProviderFrom({ WHATSAPP_PROVIDER: "meta" })).toBe("meta");
    expect(whatsappProviderFrom({ WHATSAPP_PROVIDER: "twilio" })).toBe("twilio");
    expect(whatsappProviderFrom({ WHATSAPP_PROVIDER: "callmebot" })).toBe("callmebot");
    for (const provider of ["Meta", "meta ", "facebook", "Twilio", "twillio", "CallMeBot", "callmebot ", "sms"]) {
      expect(() => whatsappProviderFrom({ WHATSAPP_PROVIDER: provider })).toThrow(`WHATSAPP_PROVIDER="${provider}" is not a provider. Use "meta", "twilio" or "callmebot".`);
      expect(() => nudgeChannel({ ...meta(), WHATSAPP_PROVIDER: provider })).toThrow(/is not a provider/);
    }
  });

  it("a wrong WHATSAPP_PROVIDER is not checked when nothing goes out by WhatsApp", async () => {
    expect(nudgeChannel({ NUDGE_DRIVER: "none", WHATSAPP_PROVIDER: "facebook" })).toBeNull();
    expect(await nudgeChannel({ NUDGE_DRIVER: "page", WHATSAPP_PROVIDER: "facebook" })!.sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: true });
  });

  it("'page' and 'none' send nothing, also with WHATSAPP_PROVIDER=meta", async () => {
    const { calls, fetcher } = fake(accepted);
    expect(await nudgeChannel({ ...meta(), NUDGE_DRIVER: "page" }, fetcher)!.sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: true });
    expect(nudgeChannel({ ...meta(), NUDGE_DRIVER: "none" }, fetcher)).toBeNull();
    expect(calls).toEqual([]);
  });

  it.each(["META_WHATSAPP_TOKEN", "META_PHONE_NUMBER_ID", "NUDGE_TO"])("with %s missing it makes no request and falls back to the page", async (name) => {
    for (const missing of [{ [name]: "" }, { [name]: undefined }]) {
      const { calls, fetcher } = fake(accepted);
      const { lines, log } = logTo();
      expect(await metaNudge({ ...meta(), ...missing }, fetcher, log).sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: false });
      expect(calls).toEqual([]);
      expect(lines).toEqual([`nudge: not sent by whatsapp (meta), ${name} not set. Shown on the page instead.`]);
      for (const line of lines) holdsNoMetaSecret(line);
    }
  });

  it("reads the token, the phone number id and the number at the moment of sending", async () => {
    const { calls, fetcher } = fake(accepted);
    const live: Record<string, string | undefined> = { NUDGE_DRIVER: "whatsapp", WHATSAPP_PROVIDER: "meta" };
    const channel = nudgeChannel(live, fetcher, logTo().log)!;
    Object.assign(live, meta());
    expect(await channel.sendNudge("m1", TEXT)).toEqual({ channel: "whatsapp", delivered: true });
    expect(calls[0].url).toContain(PHONE_ID);
    holdsNoMetaSecret(Object.entries(channel).map(([key, value]) => [key, String(value)]));
  });

  it.each([
    ["the 24-hour window is closed (131047)", () => metaError(400, 131047, "Re-engagement message"), 400, "131047"],
    ["the token expired (190)", () => metaError(401, 190, "Session has expired"), 401, "190"],
    ["the number is not in the allowed list (131030)", () => metaError(400, 131030, "Recipient phone number not in allowed list"), 400, "131030"],
    ["a rate limit (130429)", () => metaError(429, 130429, "Rate limit hit"), 429, "130429"],
    ["a 500 that is not JSON", () => new Response(`<html>error for ${TO}</html>`, { status: 500 }), 500, "unknown"],
    ["an error code that is not a number", () => new Response(JSON.stringify({ error: { code: `leak ${META_TOKEN}` } }), { status: 400 }), 400, "unknown"],
  ])("%s: the page, and one log line with the status and Meta's code only", async (_name, answer, status, code) => {
    const { fetcher } = fake(answer);
    const { lines, log } = logTo();
    const result = await metaNudge(meta(), fetcher, log).sendNudge("m1", TEXT);
    expect(result).toEqual({ channel: "page", delivered: false });
    expect(lines).toEqual([`nudge: meta answered ${status}, error code ${code}. Shown on the page instead.`]);
    for (const line of lines) holdsNoMetaSecret(line);
    holdsNoMetaSecret(result);
  });

  it.each([
    ["a 200 with no message id", () => new Response(JSON.stringify({ messaging_product: "whatsapp", contacts: [] }), { status: 200 })],
    ["a 200 with an empty messages list", () => new Response(JSON.stringify({ messages: [] }), { status: 200 })],
    ["a 200 whose id is not a string", () => new Response(JSON.stringify({ messages: [{ id: 42 }] }), { status: 200 })],
    ["a 200 that is not JSON", () => new Response("ok", { status: 200 })],
    ["a 200 with JSON null", () => new Response("null", { status: 200 })],
    ["a 302", () => new Response(null, { status: 302 })],
  ])("%s is not counted as sent", async (_name, answer) => {
    const { fetcher } = fake(answer);
    const { lines, log } = logTo();
    expect(await metaNudge(meta(), fetcher, log).sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: false });
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatch(/^nudge: meta answered \d+, error code unknown\. Shown on the page instead\.$/);
  });

  it("an error status with a message id is still not sent", async () => {
    const { fetcher } = fake(() => new Response(JSON.stringify({ messages: [{ id: "wamid.x" }] }), { status: 400 }));
    expect(await metaNudge(meta(), fetcher, logTo().log).sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: false });
  });

  it("no answer in time: the request is abandoned, and the nudge falls back to the page", async () => {
    const { fetcher } = fake(({ init }) => new Promise<Response>((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason))));
    const { lines, log } = logTo();
    const started = performance.now();
    const result = await metaNudge(meta(), fetcher, log, 30).sendNudge("m1", TEXT);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(result).toEqual({ channel: "page", delivered: false });
    expect(lines).toEqual(["nudge: meta did not answer (TimeoutError). Shown on the page instead."]);
  });

  it("a thrown error never leaves the channel, and neither its message nor the token is logged", async () => {
    const { fetcher } = fake(({ init }) => {
      throw new TypeError(`fetch failed with ${JSON.stringify(init.headers)} to ${TO}`);
    });
    const { lines, log } = logTo();
    expect(await metaNudge(meta(), fetcher, log).sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: false });
    expect(lines).toEqual(["nudge: meta did not answer (TypeError). Shown on the page instead."]);
    for (const line of lines) holdsNoMetaSecret(line);
    const odd = fake(() => {
      throw `${TO} ${META_TOKEN}`;
    });
    const second = logTo();
    expect(await metaNudge(meta(), odd.fetcher, second.log).sendNudge("m1", TEXT)).toEqual({ channel: "page", delivered: false });
    expect(second.lines).toEqual(["nudge: meta did not answer (unknown error). Shown on the page instead."]);
  });
});
