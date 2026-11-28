// D-053, D-224: an empty circle hides the mirrored phone and the cheer line; with people both are as before.
import { describe, expect, it } from "vitest";
import { MemberToday } from "@/contract";
import { createStubBackend } from "../_stub/backend";
import { cheerLine, circleShown, mirroredPhoneUrl } from "./circleShown";

const NOW = "2026-11-27T15:00:00.000Z";

/** A day of the stub with a session running and a cheer just sent by Camille. */
function cheeredDay(): MemberToday {
  const backend = createStubBackend({ now: () => NOW });
  const post = (path: string, body?: unknown) => backend.handle("POST", path.split("/").filter(Boolean), body);
  backend.handle("GET", ["member", "today"], undefined);
  post("/member/slot/accept");
  post("/member/circle/invite");
  post("/circle/stub-circle-1/accept");
  post("/member/session/start", { scorer: "standin" });
  expect(post("/circle/stub-circle-1/cheer").status).toBe(200);
  return MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body);
}
const hidden = (today: MemberToday): MemberToday => ({ ...today, circle: [] });

describe("the circle shown or hidden (D-053, D-224)", () => {
  it("is shown with people in the list and before the day is read, hidden with an empty list", () => {
    const today = cheeredDay();
    expect(today.circle).toHaveLength(3);
    expect(circleShown(today)).toBe(true);
    expect(circleShown(null)).toBe(true);
    expect(circleShown(hidden(today))).toBe(false);
  });

  it("mirrors the first circle member's page with people, and nothing with an empty list", () => {
    const today = cheeredDay();
    expect(mirroredPhoneUrl(today)).toBe("/circle/stub-circle-1");
    expect(mirroredPhoneUrl(null)).toBeUndefined();
    expect(mirroredPhoneUrl({ ...today, demo: null })).toBeUndefined();
    // The server sends no address with the circle hidden; even if one were left, no phone is drawn.
    expect(mirroredPhoneUrl({ ...hidden(today), demo: { circlePageUrls: [] } })).toBeUndefined();
    expect(mirroredPhoneUrl(hidden(today))).toBeUndefined();
  });

  it("writes the cheer with people, until it is hidden again, and never with an empty list", () => {
    const today = cheeredDay();
    expect(today.session?.lastCheer).toEqual({ at: NOW, fromFirstName: "Camille" });
    expect(cheerLine(today, null)).toBe("Camille is cheering you on.");
    expect(cheerLine(today, "2026-11-27T14:59:00.000Z")).toBe("Camille is cheering you on.");
    expect(cheerLine(today, NOW)).toBeNull();
    expect(cheerLine({ ...today, session: { id: today.session!.id, lastCheer: null } }, null)).toBeNull();
    expect(cheerLine(null, null)).toBeNull();
    expect(cheerLine(hidden(today), null)).toBeNull();
  });
});
