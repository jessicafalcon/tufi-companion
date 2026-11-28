// Task 2.8: clicking the berry total shows the events and the rule version behind it.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Provenance } from "@/contract";
import { createStubBackend, STUB_CIRCLE_TOKENS } from "../../_stub/backend";
import { ProvenanceView } from "./ProvenanceView";

function finishedSession() {
  const backend = createStubBackend({ now: () => "2026-11-27T15:00:00.000Z" });
  const get = (path: string, query = "") => backend.handle("GET", path.split("/").filter(Boolean), undefined, new URLSearchParams(query));
  const post = (path: string, body?: unknown) => backend.handle("POST", path.split("/").filter(Boolean), body);
  get("/member/today");
  post("/member/slot/accept");
  post("/member/circle/invite");
  post(`/circle/${STUB_CIRCLE_TOKENS[0]}/accept`);
  const { sessionId } = post("/member/session/start", { scorer: "standin" }).body as { sessionId: string };
  const rep = { repId: "00000000-0000-4000-8000-000000000101", exerciseId: "lateral-raise-band", setIndex: 0, repIndex: 0, durationMs: 2000, measurements: {}, faults: [], metForm: true, exerciseVersion: "stub-1" };
  post("/member/session/sets", { sessionId, exerciseId: "lateral-raise-band", setIndex: 0, frameRate: null, reps: [rep] });
  post("/member/session/finish", { sessionId, reason: "ended_early" });
  return { provenance: (subject: string) => get("/member/provenance", `subject=${subject}`) };
}

describe("stub API, provenance (task 2.8)", () => {
  const { provenance } = finishedSession();

  it("gives the events and the rule version behind the berries", () => {
    const p = Provenance.parse(provenance("berries").body);
    expect(p.rule).toEqual({ name: "Berry rule", versionId: "berries-stub@00000000" });
    expect(p.events.map((e) => e.type)).toEqual(["circle_joined", "session_started", "set_recorded", "session_scored", "showed_up", "berries_awarded"]);
    expect(p.events.at(-1)?.payload).toMatchObject({ ruleVersion: "berries-stub@00000000", breakdown: { showedUp: 10, total: 15 } });
    expect(p.events.map((e) => e.seq)).toEqual([...p.events.map((e) => e.seq)].sort((a, b) => a - b));
    expect(p.modelCall).toBeNull();
  });

  it("gives the facts and the check result behind the slot sentence", () => {
    const p = Provenance.parse(provenance("slot").body);
    expect(p.events.map((e) => [e.type, e.actor])).toEqual([
      ["slot_proposed", "seed"],
      ["slot_skipped", "seed"],
      ["slot_proposed", "system"],
      ["slot_accepted", "member"],
    ]);
    expect(p.modelCall).toMatchObject({ task: "slot_sentence", usedTemplate: true, checkPassed: false });
  });

  it("answers every subject in the contract's shape, and refuses any other", () => {
    for (const subject of ["berries", "totals", "slot", "comparison"]) expect(Provenance.safeParse(provenance(subject).body).success).toBe(true);
    expect(provenance("health").status).toBe(422);
  });
});

describe("where this came from", () => {
  const { provenance } = finishedSession();
  const render = (p: Provenance | null, failed = false) => renderToStaticMarkup(<ProvenanceView subject="berries" provenance={p} failed={failed} onClose={() => {}} />);

  it("shows the rule, its version, and each event with its payload", () => {
    const html = render(Provenance.parse(provenance("berries").body));
    expect(html).toContain("Berry rule");
    expect(html).toContain("version berries-stub@00000000");
    for (const type of ["circle_joined", "session_started", "set_recorded", "session_scored", "showed_up", "berries_awarded"]) expect(html).toContain(type);
    expect(html).toContain("&quot;total&quot;:15");
    expect(html).toContain("Tufi&#x27;s rules");
  });

  it("for a sentence written by a model: the model, the check, the facts and the output", () => {
    const base = Provenance.parse(provenance("slot").body);
    const html = render({ ...base, modelCall: { ...base.modelCall!, provider: "anthropic", model: "a-fast-model", usedTemplate: false, checkPassed: true, checkReason: null, output: "You are free now, Nicolas." } });
    expect(html).toContain("Written by the model a-fast-model (anthropic)");
    expect(html).toContain("check passed");
    expect(html).toContain("&quot;proposedSlotLabel&quot;: &quot;now&quot;");
    expect(html).toContain("You are free now, Nicolas.");
  });

  it("for a rejected output: the template, and why", () => {
    const html = render(Provenance.parse(provenance("slot").body));
    expect(html).toContain("Written by the template");
    expect(html).toContain("check not passed");
    expect(html).toContain("The stub calls no model, so the template wrote the sentence.");
  });

  it("says so when there is no rule and no event, and shows a fixed line when the read failed", () => {
    const empty = render({ events: [], rule: null, modelCall: null });
    expect(empty).toContain("No rule");
    expect(empty).toContain("No events yet.");
    expect(render(null, true)).toContain("That did not go through. Please try again.");
  });
});
