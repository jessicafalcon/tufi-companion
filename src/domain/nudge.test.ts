// Which nudge is sent, and the event that records it (D-054). Pure.
import { describe, expect, it } from "vitest";
import { DayState, circleVisibleEvents, dayTransitions, nudgeText } from "@/contract";
import { foldDay, type FoldEvent } from "./fold";
import { nudgeFor } from "./nudge";
import { parisInstant } from "./time";
import { checkTransition } from "./transitions";

const day = "2026-11-28";
const at = (time: string) => parisInstant(day, Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)));
const slot = (reason?: "free" | "free_and_energy") => ({ start: at("16:00"), end: at("16:10"), ruleVersion: "slot-1@test", isNow: true, ...(reason && { reason }) });

describe("which nudge", () => {
  it("is always 'daily', also after a morning slot passed (D-066)", () => {
    const which = (skippedSlots: { start: string; reason: "declined" | "passed" }[], reason?: "free" | "free_and_energy") => nudgeFor({ skippedSlots, proposedSlot: slot(reason) });
    expect(which([]).kind).toBe("daily");
    // The demo's day: the 11:00 slot passed this morning. Before D-066 this was 'missed'.
    expect(which([{ start: at("11:00"), reason: "passed" }])).toEqual({ kind: "daily", energy: false });
    expect(which([{ start: at("11:00"), reason: "passed" }], "free_and_energy")).toEqual({ kind: "daily", energy: true });
    expect(which([{ start: at("10:00"), reason: "passed" }, { start: at("11:59"), reason: "passed" }]).kind).toBe("daily");
    expect(which([{ start: at("14:30"), reason: "passed" }, { start: at("10:00"), reason: "declined" }]).kind).toBe("daily");
  });

  it("says energy only when the proposed slot's reason is 'free_and_energy'", () => {
    const energy = (proposedSlot: ReturnType<typeof slot> | null) => nudgeFor({ skippedSlots: [], proposedSlot }).energy;
    expect(energy(slot("free_and_energy"))).toBe(true);
    expect(energy(slot("free"))).toBe(false);
    // SLOT_PICK=now writes no reason, and a day past its slot has none proposed.
    expect(energy(slot())).toBe(false);
    expect(energy(null)).toBe(false);
  });

  it("the four fixed texts: 'missed' is no longer chosen, but its texts stay for the events already stored", () => {
    const link = "https://tufi.example";
    expect(nudgeText("daily", true, link)).toBe("Tufi: you're free and with energy right now. Ten minutes? https://tufi.example");
    expect(nudgeText("daily", false, link)).toBe("Tufi: you're free right now. Ten minutes? https://tufi.example");
    expect(nudgeText("missed", true, link)).toBe("Tufi: this morning slipped by. You're free and with energy now. Ten minutes? https://tufi.example");
    expect(nudgeText("missed", false, link)).toBe("Tufi: this morning slipped by. You're free now. Ten minutes? https://tufi.example");
  });
});

describe("nudge_sent on the day's stream", () => {
  const event = (type: FoldEvent["type"], payload: Record<string, unknown>, occurredAt = at("09:00")): FoldEvent => ({ type, payload, actorId: null, occurredAt });
  const sessionId = "0b0e7b0a-0000-4000-8000-000000000001";
  const breakdown = { showedUp: 10, form: 70, finished: 20, base: 100, boost: 0, total: 100, rewarded: true };
  const steps: FoldEvent[] = [
    event("slot_proposed", { start: at("09:00"), end: at("09:10"), ruleVersion: "slot-1@test" }),
    event("slot_accepted", { start: at("09:00") }),
    event("circle_invited", { invitationId: "0b0e7b0a-0000-4000-8000-000000000002" }),
    event("session_started", { sessionId, routineId: "0b0e7b0a-0000-4000-8000-000000000003", scorer: "standin", rewarded: true }),
    event("session_scored", { sessionId, reason: "completed" }),
    event("berries_awarded", { sessionId, breakdown, ruleVersion: "berries-1@test" }),
  ];
  const skipped = [steps[0], event("slot_skipped", { start: at("09:00"), reason: "declined" })];
  const histories = [...steps.map((_, i) => steps.slice(0, i)), steps, skipped];
  const nudge = (more: Record<string, unknown> = {}, occurredAt = at("16:00")) => event("nudge_sent", { kind: "daily", energy: true, channel: "page", delivered: true, ...more }, occurredAt);

  it("is allowed in every state of the day, and changes none", () => {
    const reached = new Set<string>();
    for (const history of histories) {
      const before = foldDay(history);
      reached.add(before.state);
      expect(checkTransition("day", history, nudge())).toEqual({ ok: true });
      const after = foldDay([...history, nudge()]);
      expect(after.state).toBe(before.state);
      // Nothing else of the day moves either.
      expect({ ...after, lastNudge: undefined }).toEqual({ ...before, lastNudge: undefined });
    }
    expect([...reached].sort()).toEqual([...DayState.options].sort());
    expect("nudge_sent" in dayTransitions).toBe(false);
  });

  it("still needs its own stream and a valid payload", () => {
    expect(checkTransition("member", [], nudge()).ok).toBe(false);
    expect(checkTransition("day", [], nudge({ channel: "sms" })).ok).toBe(false);
    expect(checkTransition("day", [], nudge({ kind: "weekly" })).ok).toBe(false);
  });

  it("the fold keeps the day's last nudge with its time, and no key before the first", () => {
    expect("lastNudge" in foldDay(steps)).toBe(false);
    const day = foldDay([steps[0], nudge({ kind: "missed", energy: false, channel: "page", delivered: false }, at("15:00")), nudge({}, at("16:00"))]);
    expect(day.lastNudge).toEqual({ kind: "daily", energy: true, channel: "page", delivered: true, at: at("16:00") });
    // The day's next proposal is still allowed after a nudge in no_slot or slot_skipped.
    expect(checkTransition("day", [nudge()], steps[0])).toEqual({ ok: true });
  });

  it("is not an event the circle's view may read", () => {
    expect((circleVisibleEvents as readonly string[]).includes("nudge_sent")).toBe(false);
  });
});
