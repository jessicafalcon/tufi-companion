import { describe, expect, it } from "vitest";
import { CircleView, InvitationStatus } from "@/contract";
import { toCircleView, type CircleFacts } from "./circle";

const now = "2026-11-28T15:10:00.000Z";
const row = (over: Partial<CircleFacts>): CircleFacts => ({
  memberFirstName: "Nicolas",
  invitation: "joined",
  sessionStarted: false,
  sessionFinished: false,
  showedUp: false,
  lastCheerAt: null,
  ...over,
});

describe("what a circle member is shown", () => {
  it("returns exactly the five fields of the contract, whatever else the row holds", () => {
    // A whole row of the view, and more, as it would be if someone passed the row along.
    const whole = {
      ...row({ sessionStarted: true }),
      memberId: "a4ff9220-6461-44b9-af37-44838929eb5d",
      circleAccountId: "0b2a8748-2d97-4b9f-8c11-9b35f8c2a001",
      tokenHash: "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
      expiresAt: "2026-11-28T23:00:00.000Z",
      ache: "neck",
      berries: 97,
      metForm: 15,
    };
    const view = toCircleView(whole, now);
    expect(Object.keys(view).sort()).toEqual(["canCheer", "invitation", "memberFirstName", "session", "showedUp"]);
    expect(CircleView.safeParse(view).success).toBe(true);
    const text = JSON.stringify(view);
    for (const secret of [whole.memberId, whole.circleAccountId, whole.tokenHash, "neck", "97", "15"]) expect(text).not.toContain(secret);
  });

  it("someone invited or joined sees the session start, finish, and that the member showed up", () => {
    for (const invitation of ["invited", "joined"] as const) {
      expect(toCircleView(row({ invitation }), now)).toMatchObject({ session: "not_started", showedUp: false });
      expect(toCircleView(row({ invitation, sessionStarted: true }), now)).toMatchObject({ session: "started", showedUp: false });
      expect(toCircleView(row({ invitation, sessionStarted: true, sessionFinished: true, showedUp: true }), now)).toMatchObject({ session: "finished", showedUp: true });
    }
  });

  it("someone never asked, who declined, or whose invitation expired learns nothing about the session", () => {
    for (const invitation of ["none", "declined", "expired"] as const) {
      for (const facts of [
        row({ invitation, sessionStarted: true }),
        row({ invitation, sessionStarted: true, sessionFinished: true, showedUp: true }),
      ]) {
        expect(toCircleView(facts, now)).toEqual({ memberFirstName: "Nicolas", invitation, session: "not_started", showedUp: false, canCheer: false });
      }
    }
  });

  it("only someone who joined can cheer, only during the session, and at most once in five seconds", () => {
    const active = { sessionStarted: true };
    expect(toCircleView(row(active), now).canCheer).toBe(true);
    for (const invitation of InvitationStatus.options.filter((s) => s !== "joined")) {
      expect(toCircleView(row({ ...active, invitation }), now).canCheer).toBe(false);
    }
    expect(toCircleView(row({}), now).canCheer).toBe(false);
    expect(toCircleView(row({ sessionStarted: true, sessionFinished: true }), now).canCheer).toBe(false);
    expect(toCircleView(row({ ...active, lastCheerAt: "2026-11-28T15:09:55.001Z" }), now).canCheer).toBe(false);
    expect(toCircleView(row({ ...active, lastCheerAt: "2026-11-28T15:09:55.000Z" }), now).canCheer).toBe(true);
  });

  it("showed up is false when the session finished with no rep", () => {
    expect(toCircleView(row({ sessionStarted: true, sessionFinished: true, showedUp: false }), now)).toMatchObject({ session: "finished", showedUp: false });
  });
});
