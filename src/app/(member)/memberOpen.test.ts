// Opening the app as the member with MEMBER_OPEN (D-062, D-239): the layout's decision, where a 401 goes,
// the guard against a loop, and the stub's route.
import { describe, expect, it } from "vitest";
import { createStubBackend, safeNext, STUB_ACCOUNT_COOKIE } from "../_stub/backend";
import { DEMO_PAGE, markedNext, nextOpenStep, openMemberUrl, probeOutcome, signInTarget, withoutMark } from "../_lib/memberOpen";
import { openMemberDecision, stubAccessFrom } from "./memberAccess";

const MEMBER_ID = "00000000-0000-4000-8000-000000000001";

describe("the member layout's decision (D-239)", () => {
  it("draws the page unless the setting is on and the visitor is not signed in as the member", () => {
    expect(openMemberDecision({ open: true, signedIn: false })).toBe("open");
    expect(openMemberDecision({ open: true, signedIn: true })).toBe("draw");
    expect(openMemberDecision({ open: false, signedIn: false })).toBe("draw");
    expect(openMemberDecision({ open: false, signedIn: true })).toBe("draw");
  });

  it("in stub mode: the stub's own cookie counts as signed in, and only MEMBER_OPEN=true opens", () => {
    expect(stubAccessFrom({ memberOpen: "true", cookie: `${MEMBER_ID}.stub-signature` })).toEqual({ open: true, signedIn: true });
    expect(stubAccessFrom({ memberOpen: "true", cookie: undefined })).toEqual({ open: true, signedIn: false });
    expect(stubAccessFrom({ memberOpen: "true", cookie: `${MEMBER_ID}.forged` })).toEqual({ open: true, signedIn: false });
    for (const memberOpen of [undefined, "", "false", "TRUE"]) expect(stubAccessFrom({ memberOpen, cookie: undefined }).open).toBe(false);
  });

  it("outside stub mode the layout asks the backend's memberAccess, and redirects on its answer only", async () => {
    const { readFileSync } = await import("node:fs");
    const access = readFileSync(new URL("./memberAccess.ts", import.meta.url), "utf8");
    expect(access).toContain('import { ACCOUNT_COOKIE, memberAccess } from "../api/_lib/auth";');
    expect(access).toContain("const { signedIn, memberOpen } = await memberAccess();");
    const layout = readFileSync(new URL("./layout.tsx", import.meta.url), "utf8");
    expect(layout).toContain('if (openMemberDecision(access) === "open") return <OpenMember />;');
  });
});

describe("where a 401 goes (D-214, D-239)", () => {
  const here = "/scorecard?scorer=standin";

  it("a member route with the setting on: through the route, back to the page and query it is on, marked", () => {
    const target = signInTarget({ apiPath: "/member/today", open: true, here, apiBase: "/api" });
    expect(target).toBe("/api/demo/open-member?next=%2Fscorecard%3Fscorer%3Dstandin%26opened%3D1");
    expect(new URL(target, "http://x").searchParams.get("next")).toBe("/scorecard?scorer=standin&opened=1");
    expect(openMemberUrl("/stub-api", "/")).toBe("/stub-api/demo/open-member?next=%2F");
  });

  it("with the setting off: the demo page, as before", () => {
    expect(signInTarget({ apiPath: "/member/today", open: false, here, apiBase: "/api" })).toBe(DEMO_PAGE);
  });

  it("the reviewer's routes: always the demo page", () => {
    for (const open of [true, false]) expect(signInTarget({ apiPath: "/reviewer/queue", open, here: "/reviewer", apiBase: "/api" })).toBe("/demo");
  });
});

describe("no loop, with or without storage (D-239, the code review)", () => {
  it("marks the way back, and a page that comes back still signed out gives up", () => {
    expect(markedNext("/")).toBe("/?opened=1");
    expect(markedNext("/calendar?scorer=standin")).toBe("/calendar?scorer=standin&opened=1");
    expect(nextOpenStep("/")).toBe("try");
    expect(nextOpenStep("/calendar?scorer=standin")).toBe("try");
    // Cookies blocked: the route answered 303 but the cookie was dropped; the page is back, marked.
    expect(nextOpenStep(markedNext("/calendar?scorer=standin"))).toBe("give-up");
    // A mark already there is not added twice.
    expect(markedNext("/?opened=1")).toBe("/?opened=1");
  });

  it("a signed-in page drops the mark, keeping the rest of the query", () => {
    expect(withoutMark("/calendar?scorer=standin&opened=1")).toBe("/calendar?scorer=standin");
    expect(withoutMark("/?opened=1")).toBe("/");
    expect(withoutMark("/scorecard")).toBe("/scorecard");
  });

  it("the guard reads no storage", async () => {
    const { readFileSync } = await import("node:fs");
    const open = readFileSync(new URL("../_lib/memberOpen.ts", import.meta.url), "utf8");
    expect(open).not.toMatch(/sessionStorage|localStorage|document\.cookie|window\.name/);
  });

  it("only a redirect from the route goes on; a 404, a 5xx, anything else or no answer goes to the demo page", () => {
    expect(probeOutcome({ type: "opaqueredirect", status: 0 })).toBe("go");
    expect(probeOutcome({ type: "basic", status: 303 })).toBe("go");
    for (const status of [200, 401, 404, 500, 502, 503]) expect(probeOutcome({ type: "basic", status })).toBe("demo");
    expect(probeOutcome(null)).toBe("demo");
  });

  it("the request module sends a 401 through signInTarget and openMember, never straight to the route", async () => {
    const { readFileSync } = await import("node:fs");
    const api = readFileSync(new URL("../_lib/api.ts", import.meta.url), "utf8");
    expect(api).toContain("signInTarget({ apiPath, open: isMemberOpen(), here, apiBase: API_BASE })");
    expect(api).toContain("void openMember(API_BASE, here)");
    const open = readFileSync(new URL("../_lib/memberOpen.ts", import.meta.url), "utf8");
    expect(open).toMatch(/fetch\(target, \{ redirect: "manual"[^}]*\}\)/);
    expect(open).toContain('if (probeOutcome(answer) === "demo")');
  });
});

describe("the stub's open-member route (D-062)", () => {
  const stub = (memberOpen: boolean) => createStubBackend({ now: () => "2026-11-28T10:00:00.000Z" }, { memberOpen: () => memberOpen });
  const ask = (memberOpen: boolean, next: string | null) => stub(memberOpen).handle("GET", ["demo", "open-member"], undefined, new URLSearchParams(next === null ? {} : { next }));

  it("with MEMBER_OPEN: 303 to `next` with the member's cookie", () => {
    const answer = ask(true, "/scorecard?scorer=standin");
    expect(answer.status).toBe(303);
    expect(answer.location).toBe("/scorecard?scorer=standin");
    expect(answer.setCookie?.startsWith(`${STUB_ACCOUNT_COOKIE}=`)).toBe(true);
    expect(answer.setCookie).toMatch(/=[0-9a-f-]{36}\.stub-signature; Path=\/; HttpOnly; SameSite=Lax/);
  });

  it("anything that is not a path inside the app goes to /", () => {
    for (const next of [null, "", "https://evil.example", "//evil.example", "/\\evil.example", "scorecard"]) expect(ask(true, next).location).toBe("/");
    expect(safeNext("/calendar")).toBe("/calendar");
  });

  it("without MEMBER_OPEN: 404, no cookie", () => {
    const answer = ask(false, "/");
    expect(answer.status).toBe(404);
    expect(answer.setCookie).toBeUndefined();
    expect(answer.location).toBeUndefined();
  });
});
