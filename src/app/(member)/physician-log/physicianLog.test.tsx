// Task 2.9: the log shows today's and earlier days' numbers, a send writes an event,
// and nothing is shared before the tap.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FlaggedRep, PhysicianLog, Scorecard, Trace } from "@/contract";
import { z } from "zod";
import { createStubBackend } from "../../_stub/backend";
import { FlaggedRepsLog, type MemberFlagged } from "./FlaggedRepsLog";
import { frameLine, LogTraceReplay } from "./LogTraceReplay";
import { logSubtitle, PhysicianLogView, type Recipient } from "./PhysicianLogView";

const names = { "lateral-raise-band": "Lateral raise with a band", "band-pull-apart": "Band pull-apart", "side-tilt": "Side tilt, ear towards shoulder" };

function setup() {
  const backend = createStubBackend({ now: () => "2026-11-27T15:00:00.000Z" });
  const get = (path: string) => backend.handle("GET", path.split("/").filter(Boolean), undefined);
  const post = (path: string, body?: unknown) => backend.handle("POST", path.split("/").filter(Boolean), body);
  const log = () => PhysicianLog.parse(get("/member/physician-log").body);
  const card = () => Scorecard.parse(get("/member/scorecard").body);
  const session = () => {
    get("/member/today");
    post("/member/slot/accept");
    const { sessionId } = post("/member/session/start", { scorer: "standin" }).body as { sessionId: string };
    const reps = [0.2, 0.2, 0.2, 0.2, 0.4, 0.5].map((shrugRatio, i) => ({
      repId: `00000000-0000-4000-8000-00000000020${i}`,
      exerciseId: "lateral-raise-band",
      setIndex: 0,
      repIndex: i,
      durationMs: 2000,
      measurements: { shrugRatio },
      faults: [],
      metForm: true,
      exerciseVersion: "stub-1",
    }));
    post("/member/session/sets", { sessionId, exerciseId: "lateral-raise-band", setIndex: 0, frameRate: null, reps });
    post("/member/session/finish", { sessionId, reason: "ended_early" });
  };
  return { backend, post, log, card, session };
}

const render = (log: PhysicianLog, sentAt: string | null = null, ready = true, extra: { recipient?: Recipient; emailRefused?: boolean } = {}) =>
  renderToStaticMarkup(
    <PhysicianLogView
      log={log}
      exerciseNames={names}
      todayDay="2026-11-27"
      routineStatus="Validated by Alan's medical team, 09:40"
      routineValidated
      ready={ready}
      sentAt={sentAt}
      busy={false}
      tapFailed={false}
      recipient={extra.recipient ?? "alan"}
      emailRefused={extra.emailRefused ?? false}
      flagged={null}
      onRecipient={() => {}}
      onSend={() => {}}
      onBack={() => {}}
    />,
  );
const words = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");

describe("stub API, log for a physician (task 2.9)", () => {
  it("before a session: three sample days and today not done", () => {
    const { log, card } = setup();
    expect(log().days.map((d) => [d.day, d.isSample, d.done])).toEqual([
      ["2026-11-24", true, true],
      ["2026-11-25", true, false],
      ["2026-11-26", true, true],
      ["2026-11-27", false, false],
    ]);
    expect(card()).toMatchObject({ physicianLogReady: false, physicianLogSentAt: null });
  });

  it("after a session: today's numbers, with each fault counted and its mean distance past the threshold", () => {
    const s = setup();
    s.session();
    const today = s.log().days.at(-1)!;
    expect(today.done).toBe(true);
    expect(today.exercises[0]).toMatchObject({ exerciseId: "lateral-raise-band", detected: 6, metForm: 4, target: 6 });
    expect(today.exercises[0].faults).toHaveLength(1);
    expect(today.exercises[0].faults[0]).toMatchObject({ checkpointId: "shrug", count: 2 });
    expect(today.exercises[0].faults[0].meanOffBy).toBeCloseTo(0.25);
    expect(s.log().flaggedRepIds).toHaveLength(2);
  });

  it("lists no flagged rep when the member has not opted in to traces", () => {
    const s = setup();
    s.post("/member/trace-opt-in", { enabled: false });
    s.session();
    expect(s.log().flaggedRepIds).toEqual([]);
  });

  it("shares nothing before the tap, and the tap writes one event", () => {
    const s = setup();
    s.session();
    s.log(); // Reading the log sends nothing.
    expect(s.card()).toMatchObject({ physicianLogReady: true, physicianLogSentAt: null });
    expect(s.backend.events().filter((e) => e.type === "physician_log_sent")).toEqual([]);

    expect(s.post("/member/physician-log/send").status).toBe(200);
    expect(s.card().physicianLogSentAt).toBe("2026-11-27T15:00:00.000Z");
    const sent = s.backend.events().filter((e) => e.type === "physician_log_sent");
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ payload: { recipient: "simulated" }, actor: "member", stream: "member" });
  });
});

describe("log for a physician, the page", () => {
  const s = setup();
  s.session();
  const log = s.log();

  it("shows today's and earlier days' numbers, newest first, the sample label on seeded days, and the routine's status", () => {
    const html = render(log);
    const text = words(html);
    expect(html).toMatch(/data-testid="log-routine-status"[^>]*>Validated by Alan&#x27;s medical team, 09:40</);
    expect(text).toMatch(/Today measured Exercise Detected Met the form Target Outside the form Lateral raise with a band 6 4 6 shrug: 2 reps, 0\.25 past the threshold on average Band pull-apart 0 0 6 —/);
    expect(text).toContain("Wednesday sample data No session.");
    expect(text).toMatch(/Tuesday sample data .*Lateral raise with a band 6 4 6 shrug: 2 reps, 0\.08 past the threshold on average/);
    // Newest first.
    expect([...html.matchAll(/data-testid="log-day-(\d{4}-\d\d-\d\d)"/g)].map((m) => m[1])).toEqual(["2026-11-27", "2026-11-26", "2026-11-25", "2026-11-24"]);
    // The table keeps its width and scrolls inside its box.
    expect(html).toMatch(/<div class="overflow-x-auto"><table data-testid="log-day-2026-11-27-table" class="[^"]*min-w-155/);
    // "Outside the form" in the flagged colour.
    expect(html).toMatch(/<p class="text-warn[^"]*">shrug: 2 reps, 0\.25 past the threshold on average<\/p>/);
  });

  it("a day of the member's own without a session reads 'no session'", () => {
    const fresh = setup().log();
    expect(words(render(fresh, null, false))).toMatch(/Today no session No session\./);
  });

  it("the subtitle: the log's first to last day, then ready, sent or not", () => {
    expect(logSubtitle(log, true, null)).toBe("24 to 27 November · ready, not sent");
    expect(logSubtitle(log, true, "2026-11-27T15:05:00.000Z")).toBe("24 to 27 November · sent 16:05");
    expect(logSubtitle(log, false, null)).toBe("24 to 27 November · not sent");
    const across: PhysicianLog = { ...log, days: [{ ...log.days[0], day: "2026-11-30" }, { ...log.days[0], day: "2026-12-03" }] };
    expect(logSubtitle(across, true, null)).toBe("30 November to 3 December · ready, not sent");
  });

  it("says what it is, and holds no word about a cause or a diagnosis", () => {
    const text = words(render(log)).toLowerCase();
    expect(text).toContain("what was measured, day by day. it says nothing about a cause.");
    for (const word of ["because", "due to", "caused", "diagnos", "injur", "pain", "you should", "recommend", "heal", "treat"]) expect(text).not.toContain(word);
  });

  it("before the tap: a send button and 'not sent'; after: when it was sent, and no button", () => {
    const before = render(log);
    expect(before).toMatch(/<button type="button" data-testid="physician-log-send" class="[^"]*bg-accent[^"]*">Send the log<\/button>/);
    expect(before).toMatch(/<input[^>]*name="recipient" checked="" value="alan"/);
    expect(words(before)).toContain("Includes the routine, the counts above and the skeleton traces of flagged reps (joint positions only, never an image).");
    expect(before).toContain("Not sent. Nothing is shared until you tap send.");
    const after = render(log, "2026-11-27T15:05:00.000Z");
    expect(after).not.toContain('data-testid="physician-log-send"');
    expect(after).toContain("Sent at 16:05 to a simulated recipient. Nothing left the app.");
    expect(render(log, null, false)).not.toContain('data-testid="physician-log-send"');
  });
});

describe("the physician log's stubs (D-059 (6), D-234)", () => {
  const s = setup();
  s.session();
  const log = s.log();
  it("with 'by email' chosen, Send shows that it is not built, and the choice is the second radio", () => {
    const html = render(log, null, true, { recipient: "email", emailRefused: true });
    expect(html).toMatch(/<input[^>]*name="recipient" checked="" value="email"/);
    expect(html).toMatch(/data-testid="email-not-built"[^>]*>Sending by email is not built yet\. Nothing was sent\.</);
  });
});

describe("the member's flagged reps (D-061, D-234)", () => {
  const s = setup();
  s.session();
  const get = (path: string) => s.backend.handle("GET", path.split("/").filter(Boolean), undefined);
  const reps = (): FlaggedRep[] => z.array(FlaggedRep).parse(get("/member/flagged-reps").body);
  const view = (list: MemberFlagged, openId: string | null, trace: Trace | "loading" | "failed" | null = null, traceOptIn = true) =>
    renderToStaticMarkup(
      <FlaggedRepsLog reps={list} traceOptIn={traceOptIn} names={names} openId={openId} trace={trace} onToggle={() => {}} replay={(t, rep) => <LogTraceReplay key={rep.repId} trace={t} rep={rep} />} />,
    );

  it("the stub answers the member's own routes as the reviewer's, and 404 for an unknown rep", () => {
    expect(reps()).toEqual(z.array(FlaggedRep).parse(get("/reviewer/flagged-reps").body));
    expect(reps()).toHaveLength(0); // the session above sent no faults and no trace
    expect(get("/member/reps/00000000-0000-4000-8000-000000000999/trace").status).toBe(404);
  });

  it("each rep is a card with its exercise's name and how far it went past the threshold; the open one has Hide and its replay", () => {
    const trace: Trace = { fps: 10, frames: [0, 100, 200].map((t) => ({ t, points: Array.from({ length: 11 }, () => [0.5, 0.5] as [number, number]) })) };
    const list: FlaggedRep[] = [
      { repId: "00000000-0000-4000-8000-000000000301", exerciseId: "lateral-raise-band", checkpointId: "shrug", offBy: 0.1, cue: "Shoulders down, away from your ears." },
      { repId: "00000000-0000-4000-8000-000000000302", exerciseId: "band-pull-apart", checkpointId: "shrug", offBy: 0.125 },
    ];
    const html = view(list, list[0].repId, trace);
    const texts = html.replace(/<[^>]*>/g, "|").split("|").filter((w) => w.trim() !== "");
    expect(texts.slice(0, 2)).toEqual(["Flagged reps", "Joint positions only, never an image."]);
    expect(texts).toEqual(expect.arrayContaining(["Lateral raise with a band", "shrug · 0.10 past the threshold", "Band pull-apart", "shrug · 0.13 past the threshold", "Cue shown", "Shoulders down, away from your ears.", frameLine(0, 3)]));
    expect(html).toMatch(/aria-expanded="true"[^>]*>Hide</);
    expect(html).toMatch(/aria-expanded="false"[^>]*>Show</);
    expect(html.match(/data-testid="trace-figure"/g)).toHaveLength(1);
    expect(html).toMatch(/data-testid="trace-play-pause"[^>]*>Pause</); // it plays at once, as on the reviewer's page
    expect(html).toMatch(/data-testid="trace-replay"[^>]*>Replay</);
    // No cue on the rep: no "Cue shown".
    expect(view(list, list[1].repId, trace)).not.toContain("Cue shown");
    // Loading and failed traces.
    expect(view(list, list[0].repId, "loading")).toContain(">Loading<");
    expect(view(list, list[0].repId, "failed")).toContain("This trace could not be loaded.");
    // All closed.
    expect(view(list, null)).not.toContain("trace-figure");
  });

  it("no flagged rep, a failed read, and traces switched off each have their line", () => {
    expect(view([], null)).toContain("No flagged rep has a trace.");
    expect(view("failed", null)).toContain("The flagged reps could not be loaded.");
    const off = view([], null, null, false);
    expect(off).toMatch(/Skeleton traces are off\. Turn them on in <a href="\/routine"[^>]*>your routine<\/a>\./);
  });
});

describe("the member's screens never call the reviewer's routes (D-061)", () => {
  it("no file of the member's screens calls api.flaggedReps, api.repTrace or a /reviewer/ address", async () => {
    const { readdirSync, readFileSync, statSync } = await import("node:fs");
    const { join } = await import("node:path");
    const root = new URL("..", import.meta.url).pathname;
    const files = (dir: string): string[] => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : /\.tsx?$/.test(n) && !/\.test\./.test(n) ? [join(dir, n)] : []));
    const found = files(root).filter((f) => /api\.(flaggedReps|repTrace)\(|["'`]\/reviewer\//.test(readFileSync(f, "utf8")));
    expect(found).toEqual([]);
    const page = readFileSync(join(root, "physician-log/page.tsx"), "utf8");
    expect(page).toContain("api.memberFlaggedReps()");
    expect(page).toContain("api.memberRepTrace(");
  });
});

describe("the flagged reps' link carries the page's query (D-203)", () => {
  it("'your routine' keeps ?scorer=standin", () => {
    const html = renderToStaticMarkup(<FlaggedRepsLog reps={[]} traceOptIn={false} names={names} openId={null} trace={null} onToggle={() => {}} replay={() => null} query="?scorer=standin" />);
    expect(html).toContain('href="/routine?scorer=standin"');
  });
});
