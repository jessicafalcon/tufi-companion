// The screens' only way to the server: one function per route of docs/contract.md, section 7.
// Every answer is parsed with the contract's schema.
import {
  ApiError,
  CircleView,
  DemoAccounts,
  DemoSignInResponse,
  FlaggedRep,
  MemberCalendar,
  MemberSession,
  MemberToday,
  NudgeResult,
  PhysicianLog,
  Provenance,
  Scorecard,
  SessionStartResponse,
  Trace,
  ValidationRequest,
  type ProvenanceSubject,
  type RoutineExercise,
  type SessionSetBody,
} from "@/contract";
import { z } from "zod";
import { DEMO_PAGE, isMemberOpen, openMember, signInTarget } from "./memberOpen";

// The real routes are under /api. The screens lane's in-memory fake (D-200) is still there for its
// own browser checks: build or start the app with NEXT_PUBLIC_API_BASE=/stub-api to use it.
// Without that variable the fake's routes answer 404.
export const API_BASE: string = process.env.NEXT_PUBLIC_API_BASE === "/stub-api" ? "/stub-api" : "/api";
export const API_IS_STUB = API_BASE !== "/api";

export class ApiFailure extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

// A signed-out screen goes back to the demo page (D-214), or, for a member route with MEMBER_OPEN on,
// through the route that signs the visitor in as the member and back to the page it is on (D-062, D-239).
// Every read and every tap of every screen goes through `call` below, so this is the one place. Only the
// member's and the reviewer's routes can send the browser away: the circle's routes and the demo's own
// routes never do, so the circle's pages and /demo itself cannot redirect, and /demo cannot loop.
const needsSignIn = (path: string) => path.startsWith("/member/") || path.startsWith("/reviewer/");
let leaving = false;

function leaveSignedOutOnce(apiPath: string): void {
  if (leaving || typeof window === "undefined") return;
  leaving = true;
  // If this page is later shown again from the browser's back/forward cache, it may leave again.
  window.addEventListener("pageshow", (e) => e.persisted && (leaving = false), { once: true });
  const here = `${window.location.pathname}${window.location.search}`;
  const target = signInTarget({ apiPath, open: isMemberOpen(), here, apiBase: API_BASE });
  if (target !== DEMO_PAGE) {
    console.error("[tufi] not signed in (401): signing in as the member");
    void openMember(API_BASE, here);
    return;
  }
  console.error("[tufi] not signed in (401): going to the demo page");
  // A full load on purpose, not the router: it drops this page's polls and whatever it held.
  window.location.assign(DEMO_PAGE);
}

async function call<T>(method: "GET" | "POST", path: string, schema: z.ZodType<T> | null, body?: unknown): Promise<T> {
  const response = await fetch(`${API_BASE}${path}`, {
    method,
    cache: "no-store",
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    // Only a 401. A request that did not get through, a 5xx and a 409 keep their behaviour of D-205.
    if (response.status === 401 && needsSignIn(path)) leaveSignedOutOnce(path);
    const { code, message } = errorOf(json, response.status);
    throw new ApiFailure(response.status, code, message);
  }
  return schema ? schema.parse(json) : (undefined as T);
}

/** Any error body of the routes' shape, whatever its code. */
const AnyApiError = z.object({ error: z.object({ code: z.string(), message: z.string().optional() }) });

/**
 * An error answer's code and message. The contract's `ApiError` first; a code its list does not have
 * (`not_free_now`, D-055) is kept as it was sent instead of becoming "unknown" (D-229).
 */
export function errorOf(json: unknown, status: number): { code: string; message: string } {
  const parsed = ApiError.safeParse(json);
  if (parsed.success) return parsed.data.error;
  const loose = AnyApiError.safeParse(json);
  return loose.success ? { code: loose.data.error.code, message: loose.data.error.message ?? `HTTP ${status}` } : { code: "unknown", message: `HTTP ${status}` };
}

const token = (t: string) => encodeURIComponent(t);

export const api = {
  memberToday: () => call("GET", "/member/today", MemberToday),
  /** The week's busy and free times (D-051). Not polled: it asks Google. */
  memberCalendar: () => call("GET", "/member/calendar", MemberCalendar),
  acceptSlot: () => call<void>("POST", "/member/slot/accept", null),
  skipSlot: () => call<void>("POST", "/member/slot/skip", null),
  inviteCircle: () => call<void>("POST", "/member/circle/invite", null),
  /** `via: "tufi"` when the member came in through the nudge's link (D-249). */
  startSession: (scorer: "camera" | "standin", via?: "tufi") => call("POST", "/member/session/start", SessionStartResponse, via ? { scorer, via } : { scorer }),
  /** The session running now, or null (D-048). */
  runningSession: () => call("GET", "/member/session", MemberSession),
  recordSet: (set: SessionSetBody) => call<void>("POST", "/member/session/sets", null, set),
  finishSession: (sessionId: string, reason: "completed" | "ended_early") => call("POST", "/member/session/finish", Scorecard, { sessionId, reason }),
  scorecard: () => call("GET", "/member/scorecard", Scorecard),
  provenance: (subject: z.infer<typeof ProvenanceSubject>) => call("GET", `/member/provenance?subject=${subject}`, Provenance),
  physicianLog: () => call("GET", "/member/physician-log", PhysicianLog),
  sendPhysicianLog: () => call<void>("POST", "/member/physician-log/send", null),
  /** What the /demo page offers, given the demo key (D-049). 403 for a wrong key, 404 when the demo is off. */
  /** With no key (D-074): answered while MEMBER_OPEN is on, 403 otherwise. */
  demoAccounts: (key?: string) => call("POST", "/demo/accounts", DemoAccounts, key === undefined ? {} : { key }),
  /** The server sets the signed, HttpOnly sign-in cookie. The screens never write it (D-049). */
  demoSignIn: (key: string, role: "member" | "reviewer") => call("POST", "/demo/sign-in", DemoSignInResponse, { key, role }),
  demoReset: (key?: string) => call<void>("POST", "/demo/reset", null, key === undefined ? {} : { key }),
  /** Sends today's nudge to the member (D-054). 404 when the nudge is switched off. */
  demoNudge: (key: string) => call("POST", "/demo/nudge", NudgeResult, { key }),
  /** The member's own flagged reps that have a trace, only while opted in (D-061). */
  memberFlaggedReps: () => call("GET", "/member/flagged-reps", z.array(FlaggedRep)),
  /** Joint positions of one of the member's own flagged reps (D-061). Never an image. 404 otherwise. */
  memberRepTrace: (repId: string) => call("GET", `/member/reps/${token(repId)}/trace`, Trace),
  sendRoutine: () => call<void>("POST", "/member/routine/send", null),
  setTraceOptIn: (enabled: boolean) => call<void>("POST", "/member/trace-opt-in", null, { enabled }),
  reviewerQueue: () => call("GET", "/reviewer/queue", z.array(ValidationRequest)),
  reviewerApprove: (id: string) => call<void>("POST", `/reviewer/queue/${token(id)}/approve`, null),
  reviewerChange: (id: string, change: { exercises: RoutineExercise[]; note: string }) => call<void>("POST", `/reviewer/queue/${token(id)}/change`, null, change),
  /** The flagged reps that have a trace (task 3.8). */
  flaggedReps: () => call("GET", "/reviewer/flagged-reps", z.array(FlaggedRep)),
  /** Joint positions of one flagged rep. Never an image. 404 when the member is not opted in. */
  repTrace: (repId: string) => call("GET", `/reviewer/reps/${token(repId)}/trace`, Trace),
  circleView: (t: string) => call("GET", `/circle/${token(t)}`, CircleView),
  circleAccept: (t: string) => call<void>("POST", `/circle/${token(t)}/accept`, null),
  circleDecline: (t: string) => call<void>("POST", `/circle/${token(t)}/decline`, null),
  circleCheer: (t: string) => call<void>("POST", `/circle/${token(t)}/cheer`, null),
};
