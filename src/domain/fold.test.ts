// How the fold tells a slot proposed as "now" from one found on the grid (D-123). Pure.
import { describe, expect, it } from "vitest";
import { foldDay, type FoldEvent } from "./fold";
import { nextSlot } from "./slot";
import slotRulesFile from "../../data/slot-rules.json";
import { SlotRules } from "@/contract";

const rules = SlotRules.parse(slotRulesFile);
const proposed = (start: string, end: string, occurredAt: string): FoldEvent => ({
  type: "slot_proposed",
  payload: { start, end, ruleVersion: "slot-1@test" },
  actorId: null,
  occurredAt,
});

describe("a 'now' slot, told from the stored event", () => {
  it("is one whose start is not after the time its event was written", () => {
    // Proposed at 16:05:30 for the minute 16:05: "now".
    expect(foldDay([proposed("2026-11-28T15:05:00.000Z", "2026-11-28T15:15:00.000Z", "2026-11-28T15:05:30.000Z")]).proposedSlot?.isNow).toBe(true);
    // Written exactly on the minute: still "now".
    expect(foldDay([proposed("2026-11-28T15:05:00.000Z", "2026-11-28T15:15:00.000Z", "2026-11-28T15:05:00.000Z")]).proposedSlot?.isNow).toBe(true);
    // Proposed at 09:00 for 09:45, and the seed's 10:00 slot written at 09:40: a set time.
    expect(foldDay([proposed("2026-11-28T08:45:00.000Z", "2026-11-28T08:55:00.000Z", "2026-11-28T08:00:00.000Z")]).proposedSlot?.isNow).toBe(false);
    expect(foldDay([proposed("2026-11-28T09:00:00.000Z", "2026-11-28T09:10:00.000Z", "2026-11-28T08:40:00.000Z")]).proposedSlot?.isNow).toBe(false);
  });

  it("agrees with the slot rule's own isNow for every minute of a day with a busy calendar", () => {
    const busy = [
      { start: "2026-11-28T08:00:00.000Z", end: "2026-11-28T08:45:00.000Z" },
      { start: "2026-11-28T13:02:00.000Z", end: "2026-11-28T13:33:00.000Z" },
    ];
    let checked = 0;
    for (let minute = 0; minute < 24 * 60; minute += 1) {
      // The event is written a little after the rule ran, in the same minute.
      const now = new Date(Date.parse("2026-11-27T23:00:00.000Z") + minute * 60_000 + 20_000).toISOString();
      const slot = nextSlot({ rules, now, busy, skipped: [] });
      if (!slot) continue;
      expect(foldDay([proposed(slot.start, slot.end, now)]).proposedSlot?.isNow).toBe(slot.isNow);
      checked += 1;
    }
    expect(checked).toBeGreaterThan(1000);
  });
});

describe("the reason of a slot picked by energy (D-053)", () => {
  it("is read from the event when it is there, and is absent otherwise", () => {
    const plain = foldDay([proposed("2026-11-28T15:05:00.000Z", "2026-11-28T15:15:00.000Z", "2026-11-28T15:05:30.000Z")]).proposedSlot!;
    expect(plain).toStrictEqual({ start: "2026-11-28T15:05:00.000Z", end: "2026-11-28T15:15:00.000Z", ruleVersion: "slot-1@test", isNow: true });

    const event = proposed("2026-11-28T14:20:00.000Z", "2026-11-28T14:30:00.000Z", "2026-11-28T12:10:00.000Z");
    const withEnergy = foldDay([{ ...event, payload: { ...event.payload, reason: "free_and_energy", energyRuleVersion: "energy-1@test" } }]).proposedSlot;
    expect(withEnergy).toStrictEqual({
      start: "2026-11-28T14:20:00.000Z", end: "2026-11-28T14:30:00.000Z", ruleVersion: "slot-1@test", isNow: false, reason: "free_and_energy", energyRuleVersion: "energy-1@test",
    });
    expect(foldDay([{ ...event, payload: { ...event.payload, reason: "free", energyRuleVersion: "energy-1@test" } }]).proposedSlot?.reason).toBe("free");
  });
});

describe("whether the member opened the session themselves (D-249)", () => {
  const started = (openedByMember?: boolean): FoldEvent => ({
    type: "session_started",
    payload: { sessionId: "00000000-0000-4000-8000-000000000001", routineId: "00000000-0000-4000-8000-000000000002", scorer: "camera", rewarded: true, ...(openedByMember === undefined ? {} : { openedByMember }) },
    actorId: null,
    occurredAt: "2026-11-28T08:00:00.000Z",
  });
  it("is read from the session's start, and a nudge sent afterwards changes nothing", () => {
    const reminder: FoldEvent = { type: "nudge_sent", payload: { kind: "daily", energy: true, channel: "page", delivered: true }, actorId: null, occurredAt: "2026-11-28T09:00:00.000Z" };
    expect(foldDay([started(true), reminder]).sessions[0].openedByMember).toBe(true);
    expect(foldDay([started(false), reminder]).sessions[0].openedByMember).toBe(false);
  });
  it("is false for a session started before D-249, so no bonus is added after the fact", () => {
    expect(foldDay([started()]).sessions[0].openedByMember).toBe(false);
  });
});
