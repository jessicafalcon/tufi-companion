// The /demo page: the key asked once, the links behind it, sign-in through the server, and the reset (D-049, D-213).
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApiError, DemoAccounts, DemoSignInResponse, MemberToday, NudgeResult } from "@/contract";
import { OPEN_MEMBER_HREF } from "./page";
import { createStubBackend, STUB_DEMO_KEY } from "../_stub/backend";
import { DemoKeyView, DemoView, type KeyResult, type ResetResult } from "./DemoView";

function setup() {
  const backend = createStubBackend({ now: () => "2026-11-27T15:00:00.000Z" });
  const get = (path: string) => backend.handle("GET", path.split("/").filter(Boolean), undefined);
  const post = (path: string, body?: unknown) => backend.handle("POST", path.split("/").filter(Boolean), body);
  const state = () => MemberToday.parse(get("/member/today").body).day.state;
  return { get, post, state };
}
const stubAccounts = () => DemoAccounts.parse(setup().post("/demo/accounts", { key: STUB_DEMO_KEY }).body);

describe("stub API, demo accounts, sign-in and reset", () => {
  it("gives the member, the reviewer and three circle links for the key, in the contract's shape, with no account id", () => {
    const answer = setup().post("/demo/accounts", { key: STUB_DEMO_KEY });
    expect(answer.status).toBe(200);
    const accounts = DemoAccounts.parse(answer.body);
    expect(accounts.member.firstName).toBe("Jessica");
    expect(accounts.circle.map((c) => c.url)).toEqual(["/circle/stub-circle-1", "/circle/stub-circle-2", "/circle/stub-circle-3"]);
    expect(JSON.stringify(answer.body)).not.toMatch(/"id"|[0-9a-f]{8}-[0-9a-f]{4}-/);
    expect(answer.setCookie).toBeUndefined();
  });

  it("has no open GET any more, and refuses a wrong or missing key", () => {
    const { get, post } = setup();
    expect(get("/demo/accounts").status).toBe(404);
    expect(post("/demo/accounts", { key: "guess" }).status).toBe(403);
    expect(ApiError.parse(post("/demo/accounts", { key: "guess" }).body).error.code).toBe("refused");
    expect(post("/demo/accounts").status).toBe(422);
    expect(post("/demo/accounts", { key: "" }).status).toBe(422);
  });

  it("signs in as the member or the reviewer for the key, with an HttpOnly cookie set by the server", () => {
    const { post } = setup();
    for (const [role, firstName] of [
      ["member", "Jessica"],
      ["reviewer", "Reviewer"],
    ] as const) {
      const answer = post("/demo/sign-in", { key: STUB_DEMO_KEY, role });
      expect(answer.status).toBe(200);
      expect(DemoSignInResponse.parse(answer.body)).toEqual({ role, firstName });
      expect(answer.setCookie).toMatch(/^tufi_account=[^;]+; Path=\/; HttpOnly; SameSite=Lax; Max-Age=43200$/);
    }
    const wrong = post("/demo/sign-in", { key: "guess", role: "member" });
    expect(wrong.status).toBe(403);
    expect(wrong.setCookie).toBeUndefined();
    expect(post("/demo/sign-in", { key: STUB_DEMO_KEY, role: "circle" }).status).toBe(422);
    expect(post("/demo/sign-in", { key: STUB_DEMO_KEY }).status).toBe(422);
  });

  it("resets only with the key", () => {
    const { post, state } = setup();
    state();
    post("/member/slot/accept");
    expect(state()).toBe("circle_suggested");
    expect(post("/demo/reset").status).toBe(422);
    expect(post("/demo/reset", { key: "" }).status).toBe(422);
    expect(post("/demo/reset", { key: "guess" }).status).toBe(409);
    expect(state()).toBe("circle_suggested");
    expect(post("/demo/reset", { key: STUB_DEMO_KEY }).status).toBe(200);
    expect(state()).toBe("slot_proposed");
  });
});

describe("the /demo page before a key is accepted", () => {
  const render = (typed: string, result: KeyResult, busy = false) => renderToStaticMarkup(<DemoKeyView typed={typed} busy={busy} result={result} onKey={() => {}} onSubmit={() => {}} />);
  const words = (html: string) =>
    html
      .replace(/<[^>]*>/g, "|")
      .split("|")
      .filter((t) => t.trim() !== "");

  it("asks for the key and nothing else: no link, no name, no reset", () => {
    const html = render("", null);
    expect(words(html)).toEqual(["Demo key", "Demo key", "Show the links"]);
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("Jessica");
  });

  it("hides what is typed, never prints it, and cannot be sent empty", () => {
    expect(render("", null)).toMatch(/<input type="password"[^>]*data-testid="demo-key"/);
    expect(render("", null)).toMatch(/<button[^>]*data-testid="demo-key-button"[^>]*disabled=""/);
    expect(render("stub", null)).not.toMatch(/<button[^>]*data-testid="demo-key-button"[^>]*disabled=""/);
    expect(render("stub", null, true)).toMatch(/<button[^>]*data-testid="demo-key-button"[^>]*disabled=""/);
    expect(words(render("a typed key", "refused"))).not.toContain("a typed key");
  });

  it("says a key was not accepted, or a request failed, in the words the reset already used", () => {
    expect(words(render("x", "refused"))).toContain("The key was not accepted.");
    expect(words(render("x", "failed"))).toContain("That did not go through. Please try again.");
  });
});

describe("the /demo page once the accounts are given (D-074, D-075)", () => {
  const accounts = stubAccounts();
  const render = (reset: ResetResult, signIn: KeyResult = null, busy = false, memberHref: string | null = null) =>
    renderToStaticMarkup(<DemoView accounts={accounts} busy={busy} signIn={signIn} reset={reset} memberHref={memberHref} onOpenMember={() => {}} onReset={() => {}} />);
  const words = (html: string) => html.replace(/<[^>]*>/g, "|").split("|").filter((t) => t.trim() !== "");

  it("holds only the video (whole, not cropped), the member and the reset: no mascot, no circle, no nudge, no reviewer (D-076)", () => {
    const html = render(null);
    expect(html).toMatch(/<video data-testid="demo-video" src="\/brand\/tufi-animation.mp4"[^>]*autoplay=""[^>]*muted=""[^>]*loop=""[^>]*playsinline=""/i);
    expect(html).not.toContain("demo-mascot");
    expect(html).toMatch(/<video[^>]*class="[^"]*h-auto w-full[^"]*object-contain/);
    expect(html).not.toMatch(/<video[^>]*(object-cover|max-h-|aspect-video)/);
    expect(words(html)).toEqual(["The member", "The member’s screens, for the laptop on stage.".replace("’", "&#x27;"), "Open as Jessica", "Reset", "Returns the demo to its seeded start. Today&#x27;s session and berries are removed.", "Reset the demo"]);
    for (const gone of ["demo-circle", "circle-link-", "demo-nudge", "demo-reviewer", "open-reviewer", "connect-google-calendar", "calendar/google"]) expect(html).not.toContain(gone);
  });

  it("with no key, opens the member through the open-member route, as a plain link", () => {
    const html = render(null, null, false, OPEN_MEMBER_HREF);
    expect(OPEN_MEMBER_HREF).toBe("/api/demo/open-member?next=/");
    expect(html).toMatch(/<a href="\/api\/demo\/open-member\?next=\/" data-testid="open-member"[^>]*>Open as Jessica<\/a>/);
    expect(render(null)).toMatch(/<button[^>]*data-testid="open-member"[^>]*>Open as Jessica<\/button>/);
  });

  it("has no key field of its own: the reset uses the key already given, or none", () => {
    const html = render(null);
    expect(html).not.toContain("<input");
    expect(html).not.toMatch(/<button[^>]*data-testid="demo-reset-button"[^>]*disabled=""/);
    for (const id of ["open-member", "demo-reset-button"]) expect(render(null, null, true)).toMatch(new RegExp(`<button[^>]*data-testid="${id}"[^>]*disabled=""`));
  });

  it("says what the reset did, and that a sign-in did not go through, in fixed words", () => {
    expect(render("done")).toContain("The demo is back at its start.");
    expect(render("refused")).toContain("The key was not accepted.");
    expect(render("failed")).toContain("That did not go through. Please try again.");
    expect(render(null)).not.toContain('data-testid="demo-sign-in-result"');
    expect(render(null, "failed")).toMatch(/data-testid="demo-sign-in-result"[^>]*>That did not go through\. Please try again\.</);
  });

  it("asks for the accounts with no key first, and falls back to the key field when refused", () => {
    const page = readFileSync(join("src", "app", "demo", "page.tsx"), "utf8");
    expect(page).toContain("await api.demoAccounts() });");
    expect(page).toContain("api.demoReset(key ?? undefined)");
    expect(readFileSync(join("src", "app", "_lib", "api.ts"), "utf8")).toContain('call("POST", "/demo/accounts", DemoAccounts, key === undefined ? {} : { key })');
  });
});

describe("stub API, no key while MEMBER_OPEN is on (D-074)", () => {
  const open = (on: boolean) => {
    const backend = createStubBackend({ now: () => "2026-11-27T15:00:00.000Z" }, { memberOpen: () => on });
    return (path: string, body?: unknown) => backend.handle("POST", path.split("/").filter(Boolean), body);
  };

  it("gives the accounts and resets with no key when on, and still refuses a wrong key", () => {
    const post = open(true);
    expect(post("/demo/accounts", {}).status).toBe(200);
    expect(DemoAccounts.parse(post("/demo/accounts", {}).body).member.firstName).toBe("Jessica");
    expect(post("/demo/accounts", { key: "guess" }).status).toBe(403);
    expect(post("/demo/reset", {}).status).toBe(200);
    expect(post("/demo/reset", { key: "guess" }).status).toBe(409);
    // The sign-in and the nudge still need the key.
    expect(post("/demo/sign-in", { role: "member" }).status).not.toBe(200);
    expect(post("/demo/nudge", {}).status).not.toBe(200);
  });

  it("refuses a missing key with 403 when off", () => {
    const post = open(false);
    expect(post("/demo/accounts", {}).status).toBe(403);
    expect(post("/demo/reset", {}).status).toBe(403);
  });
});

describe("the screens and the sign-in cookie (D-049)", () => {
  /** Every source file of the screens lane: src/app except src/app/api, and src/components. */
  function sources(dir: string): string[] {
    return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) return path === join("src", "app", "api") ? [] : sources(path);
      return /\.(ts|tsx|mjs)$/.test(entry.name) ? [path] : [];
    });
  }
  const files = [...sources(join("src", "app")), ...sources(join("src", "components"))];
  const mine = join("src", "app", "demo", "demo.test.tsx");

  it("no screen or component writes or reads a cookie, and only the stub and two check scripts name the sign-in cookie", () => {
    expect(files.length).toBeGreaterThan(60);
    // The check scripts are not part of any page; one of them reads document.cookie to show that it is empty.
    const cookieInPage = files.filter((f) => f !== mine && !f.startsWith(join("src", "app", "_checks")) && /document\s*\.\s*cookie|cookieStore/.test(readFileSync(f, "utf8")));
    expect(cookieInPage).toEqual([]);
    const named = files.filter((f) => f !== mine && readFileSync(f, "utf8").includes("tufi_account"));
    // The two check scripts read the browser's cookie jar from outside the page; the stub sets the cookie as a server would.
    expect(named.sort()).toEqual([join("src", "app", "_checks", "demo-page.mjs"), join("src", "app", "_checks", "fix-signed-out.mjs"), join("src", "app", "_stub", "backend.ts")]);
  });

  it("the demo key is kept in sessionStorage by one file, and never put in an address", () => {
    const checks = join("src", "app", "_checks");
    const users = files.filter((f) => f !== mine && !f.startsWith(checks) && !/\.test\.tsx?$/.test(f) && /sessionStorage|localStorage/.test(readFileSync(f, "utf8")));
    // Since the code review of D-062 the open-member guard keeps its mark on the address, not in storage.
    expect(users).toEqual([join("src", "app", "demo", "demoKey.ts")]);
    const page = readFileSync(join("src", "app", "demo", "page.tsx"), "utf8");
    expect(page.match(/router\.push\(([^)]*)\)/g)).toEqual(['router.push("/")']);
    expect(page).not.toMatch(/location\.(href|search|assign|replace)|URLSearchParams|\?key=/);
  });
});

describe("stub API, the nudge (D-054, D-226)", () => {
  const withNudge = (driver: "page" | "whatsapp" | "whatsapp_failed", more: Record<string, unknown> = {}) => {
    const stub = setup();
    expect(stub.post("/demo/reset", { key: STUB_DEMO_KEY, stub: { nudge: driver, ...more } }).status).toBe(200);
    return stub;
  };

  it("is switched off without the option: the route answers 404 and the day has no nudge field", () => {
    const { get, post } = setup();
    expect(post("/demo/nudge", { key: STUB_DEMO_KEY }).status).toBe(404);
    expect("nudge" in (get("/member/today").body as object)).toBe(false);
  });

  it("refuses a missing or a wrong key before anything else, as the reset does", () => {
    const { post } = withNudge("page");
    expect(post("/demo/nudge").status).toBe(422);
    expect(post("/demo/nudge", { key: "guess" }).status).toBe(409);
    expect(MemberToday.parse(setup().get("/member/today").body).nudge).toBeUndefined();
  });

  it("answers in the contract's shape with the contract's text, and the day then carries the nudge", () => {
    const { get, post } = withNudge("page");
    expect(MemberToday.parse(get("/member/today").body).nudge).toBeNull();
    const answer = NudgeResult.parse(post("/demo/nudge", { key: STUB_DEMO_KEY }).body);
    // The stub's seed has the 10:00 slot that passed, yet the nudge is the everyday one (D-066); without the energy pick the slot has no reason.
    expect(answer).toEqual({ kind: "daily", energy: false, channel: "page", delivered: true, text: "Tufi: you're free right now. Ten minutes? https://tufi.example" });
    expect(MemberToday.parse(get("/member/today").body).nudge).toEqual({ text: answer.text, at: "2026-11-27T15:00:00.000Z", channel: "page", delivered: true });
    expect(JSON.stringify(answer)).not.toMatch(/\+\d{6,}|whatsapp:/); // no phone number anywhere
  });

  it("says 'and with energy' only when the proposed slot's reason is 'free_and_energy'", () => {
    const at16 = withNudge("whatsapp", { slotPick: "energy" }); // 16:00 in Paris: outside the stub's windows
    expect(NudgeResult.parse(at16.post("/demo/nudge", { key: STUB_DEMO_KEY }).body)).toMatchObject({ energy: true, channel: "whatsapp", delivered: true, text: "Tufi: you're free and with energy right now. Ten minutes? https://tufi.example" });
    const at14 = setup(); // the stub's clock set to 14:00 in Paris, inside a window: the reason is 'free'
    at14.post("/demo/reset", { key: STUB_DEMO_KEY, stub: { nudge: "whatsapp", slotPick: "energy", at: "2026-11-27T13:00:00.000Z" } });
    expect(NudgeResult.parse(at14.post("/demo/nudge", { key: STUB_DEMO_KEY }).body)).toMatchObject({ energy: false, text: "Tufi: you're free right now. Ten minutes? https://tufi.example" });
  });

  it("a send WhatsApp did not take falls back to the page, not delivered", () => {
    const { get, post } = withNudge("whatsapp_failed");
    expect(NudgeResult.parse(post("/demo/nudge", { key: STUB_DEMO_KEY }).body)).toMatchObject({ channel: "page", delivered: false });
    expect(MemberToday.parse(get("/member/today").body).nudge).toMatchObject({ channel: "page", delivered: false });
  });

  it("writes nudge_sent without text or number, changes no state, and a reset clears it", () => {
    const backend = createStubBackend({ now: () => "2026-11-27T15:00:00.000Z" });
    backend.handle("POST", ["demo", "reset"], { key: STUB_DEMO_KEY, stub: { nudge: "page" } });
    backend.handle("GET", ["member", "today"], undefined);
    backend.handle("POST", ["member", "slot", "accept"], undefined);
    backend.handle("POST", ["demo", "nudge"], { key: STUB_DEMO_KEY });
    const event = backend.events().filter((e) => e.type === "nudge_sent").at(-1);
    expect(event?.payload).toEqual({ kind: "daily", energy: false, channel: "page", delivered: true });
    expect(MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body).day.state).toBe("circle_suggested");
    backend.handle("POST", ["demo", "reset"], { key: STUB_DEMO_KEY, stub: { nudge: "page" } });
    expect(MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body).nudge).toBeNull();
  });
});

describe("the nudge refused because the member is not free now (D-055, D-229)", () => {
  describe("the stub's route", () => {
    const withNudge = (more: Record<string, unknown> = {}) => {
      const stub = setup();
      expect(stub.post("/demo/reset", { key: STUB_DEMO_KEY, stub: { nudge: "page", ...more } }).status).toBe(200);
      return stub;
    };
    const code = (answer: { body: unknown }) => (answer.body as { error: { code: string } }).error.code;

    it("answers 409 not_free_now when its slot is not now, sends nothing and writes nothing", () => {
      const { get, post } = withNudge({ busyNow: true }); // busy around 16:00: the slot is 16:45
      const answer = post("/demo/nudge", { key: STUB_DEMO_KEY });
      expect(answer.status).toBe(409);
      expect(code(answer)).toBe("not_free_now");
      const today = MemberToday.parse(get("/member/today").body);
      expect(today.nudge).toBeNull();
      expect(today.day.state).toBe("slot_proposed");
      // Pressed again: the same refusal.
      expect(code(post("/demo/nudge", { key: STUB_DEMO_KEY }))).toBe("not_free_now");
    });

    it("also after a skip, when the next slot is later; and sends when the slot is now", () => {
      const { post, state } = withNudge();
      expect(post("/demo/nudge", { key: STUB_DEMO_KEY }).status).toBe(200);
      state();
      post("/member/slot/skip");
      const refusedNow = post("/demo/nudge", { key: STUB_DEMO_KEY });
      expect([refusedNow.status, code(refusedNow)]).toEqual([409, "not_free_now"]);
    });

    it("checks the key and whether the nudge is switched on first", () => {
      const { post } = withNudge({ busyNow: true });
      const wrong = post("/demo/nudge", { key: "guess" });
      expect([wrong.status, code(wrong)]).toEqual([409, "refused"]);
      const off = setup();
      off.post("/demo/reset", { key: STUB_DEMO_KEY, stub: { busyNow: true } });
      expect(off.post("/demo/nudge", { key: STUB_DEMO_KEY }).status).toBe(404);
    });
  });
});
