// A signed-out screen goes back to the demo page (D-214): a 401 from a member's or a reviewer's
// route sends the browser to /demo, once. Nothing else does.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Api = typeof import("./api");
let api: Api["api"];
let ApiFailure: Api["ApiFailure"];
let assign: ReturnType<typeof vi.fn>;
let answer: () => Promise<Response>;
const requests: string[] = [];

const json = (status: number, body: unknown) => () => Promise.resolve(Response.json(body, { status }));
const notSignedIn = json(401, { error: { code: "not_signed_in", message: "Not signed in. Open /demo first." } });

beforeEach(async () => {
  vi.resetModules(); // a fresh copy of the client: its "already leaving" starts false
  requests.length = 0;
  assign = vi.fn();
  vi.stubGlobal("window", { location: { assign }, addEventListener: () => {} });
  vi.stubGlobal("fetch", (url: string, init: RequestInit) => {
    requests.push(`${init.method} ${url}`);
    return answer();
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
  ({ api, ApiFailure } = await import("./api"));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const fails = async (request: () => Promise<unknown>, status: number) => {
  const error = await request().then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ApiFailure);
  expect((error as InstanceType<Api["ApiFailure"]>).status).toBe(status);
};

describe("a 401 from a member's or a reviewer's route", () => {
  it.each([
    ["the poll of the member's day", () => api.memberToday(), "GET /api/member/today"],
    ["the poll of the reviewer's queue", () => api.reviewerQueue(), "GET /api/reviewer/queue"],
    ["a one-off read: the scorecard", () => api.scorecard(), "GET /api/member/scorecard"],
    ["a one-off read: the log for a physician", () => api.physicianLog(), "GET /api/member/physician-log"],
    ["a one-off read: the running session", () => api.runningSession(), "GET /api/member/session"],
    ["a tap: accept the slot", () => api.acceptSlot(), "POST /api/member/slot/accept"],
    ["a tap: the reviewer approves", () => api.reviewerApprove("r1"), "POST /api/reviewer/queue/r1/approve"],
    ["the session: start", () => api.startSession("standin"), "POST /api/member/session/start"],
    ["the session: finish", () => api.finishSession("s1", "completed"), "POST /api/member/session/finish"],
  ])("on %s goes to /demo, once", async (_name, request, sent) => {
    answer = notSignedIn;
    await fails(request, 401);
    expect(requests).toEqual([sent]);
    expect(assign.mock.calls).toEqual([["/demo"]]);
  });

  it("goes once, however many requests are then answered 401", async () => {
    answer = notSignedIn;
    await fails(() => api.memberToday(), 401);
    await fails(() => api.memberToday(), 401);
    await fails(() => api.acceptSlot(), 401);
    await fails(() => api.scorecard(), 401);
    expect(assign).toHaveBeenCalledTimes(1);
  });

  it("still fails the request, so no screen takes the answer for data", async () => {
    answer = notSignedIn;
    await expect(api.memberToday()).rejects.toMatchObject({ status: 401, code: "not_signed_in" });
  });
});

describe("what does not send the browser away", () => {
  it.each([
    [500, "server_error"],
    [409, "invalid_transition"],
    [404, "not_found"],
    [422, "invalid_body"],
    [403, "refused"],
  ])("a %i on a poll, a one-off read and a tap", async (status, code) => {
    answer = json(status, { error: { code, message: "x" } });
    await fails(() => api.memberToday(), status);
    await fails(() => api.scorecard(), status);
    await fails(() => api.acceptSlot(), status);
    await fails(() => api.reviewerQueue(), status);
    expect(assign).not.toHaveBeenCalled();
  });

  it("a request that did not get through", async () => {
    answer = () => Promise.reject(new TypeError("Failed to fetch"));
    await expect(api.memberToday()).rejects.toBeInstanceOf(TypeError);
    await expect(api.acceptSlot()).rejects.toBeInstanceOf(TypeError);
    expect(assign).not.toHaveBeenCalled();
  });

  it("a good answer", async () => {
    answer = json(200, {});
    await api.acceptSlot();
    expect(assign).not.toHaveBeenCalled();
  });

  it("the circle's page: a 401 on its read or on any of its taps", async () => {
    answer = notSignedIn;
    await fails(() => api.circleView("t"), 401);
    await fails(() => api.circleAccept("t"), 401);
    await fails(() => api.circleDecline("t"), 401);
    await fails(() => api.circleCheer("t"), 401);
    expect(assign).not.toHaveBeenCalled();
  });

  it("the /demo page: a 401 on the accounts, the sign-in or the reset, so it cannot loop", async () => {
    answer = notSignedIn;
    await fails(() => api.demoAccounts("k"), 401);
    await fails(() => api.demoSignIn("k", "member"), 401);
    await fails(() => api.demoReset("k"), 401);
    expect(assign).not.toHaveBeenCalled();
  });
});
