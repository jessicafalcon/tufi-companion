// Task 2.3: the circle member's page shows the fixed texts of the contract and nothing else.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { circleTexts, CircleView as CircleViewSchema, type CircleView as CircleViewData } from "@/contract";
import { createStubBackend, STUB_CIRCLE_TOKENS } from "../../_stub/backend";
import { CircleView } from "./CircleView";

const noop = () => {};
/** The words a reader of the page sees: the markup with its tags removed. */
function wordsOn(view: CircleViewData | null): string {
  return renderToStaticMarkup(<CircleView view={view} busy={false} onAccept={noop} onDecline={noop} onCheer={noop} />)
    .replace(/<[^>]*>/g, "|")
    .split("|")
    .filter((t) => t.trim() !== "")
    .join("|");
}

const invitations = ["none", "invited", "joined", "declined", "expired"] as const;
const sessions = ["not_started", "started", "finished"] as const;
const every: CircleViewData[] = invitations.flatMap((invitation) =>
  sessions.flatMap((session) =>
    [true, false].flatMap((showedUp) => [true, false].map((canCheer) => ({ memberFirstName: "Nicolas", invitation, session, showedUp, canCheer }))),
  ),
);

const fixed = [circleTexts.invitation("Nicolas"), circleTexts.declineButton, circleTexts.joined("Nicolas"), circleTexts.cheerButton, circleTexts.showedUp("Nicolas")];

describe("circle member's page", () => {
  it("shows only the fixed texts, in every one of the 60 possible views, and never a digit", () => {
    expect(every).toHaveLength(60);
    for (const view of every) {
      const words = wordsOn(view);
      for (const piece of words === "" ? [] : words.split("|")) expect(fixed).toContain(piece);
      expect(words).not.toMatch(/\d/);
    }
  });

  it("shows nothing before an invitation, after a decline, after an expiry, or without data", () => {
    expect(wordsOn(null)).toBe("");
    for (const invitation of ["none", "declined", "expired"] as const)
      expect(wordsOn({ memberFirstName: "Nicolas", invitation, session: "finished", showedUp: true, canCheer: false })).toBe("");
  });

  it("shows the invitation, then joined with the cheer button, then showed up", () => {
    const base = { memberFirstName: "Nicolas", showedUp: false, canCheer: false } as const;
    expect(wordsOn({ ...base, invitation: "invited", session: "not_started" })).toBe("Free for ten minutes with Nicolas?|Not now");
    expect(wordsOn({ ...base, invitation: "joined", session: "started", canCheer: true })).toBe("You joined. Nicolas will see you are there.|Cheer");
    expect(wordsOn({ ...base, invitation: "joined", session: "finished", showedUp: true })).toBe("Nicolas showed up today.");
  });

  it("disables the cheer button when the view says no cheer is possible", () => {
    const html = (canCheer: boolean) =>
      renderToStaticMarkup(
        <CircleView view={{ memberFirstName: "Nicolas", invitation: "joined", session: "started", showedUp: false, canCheer }} busy={false} onAccept={noop} onDecline={noop} onCheer={noop} />,
      );
    expect(html(false)).toMatch(/<button[^>]*\sdisabled=""/);
    expect(html(true)).not.toMatch(/<button[^>]*\sdisabled=""/);
  });

  it("has the \"Not now\" button only while the invitation is open, under the invitation, and visibly secondary (D-049)", () => {
    const html = (view: CircleViewData) => renderToStaticMarkup(<CircleView view={view} busy={false} onAccept={noop} onDecline={noop} onCheer={noop} />);
    for (const view of every) expect(html(view).includes('data-testid="circle-decline"')).toBe(view.invitation === "invited");
    const invited = html({ memberFirstName: "Nicolas", invitation: "invited", session: "not_started", showedUp: false, canCheer: false });
    const buttons = [...invited.matchAll(/<button[^>]*data-testid="([^"]+)"[^>]*class="([^"]+)"[^>]*>([^<]*)</g)].map((m) => ({ id: m[1], cls: m[2], text: m[3] }));
    expect(buttons.map((b) => `${b.id}: ${b.text}`)).toEqual(["circle-invitation: Free for ten minutes with Nicolas?", "circle-decline: Not now"]);
    // The invitation is the filled, large button; the decline is the outlined, smaller one.
    expect(buttons[0].cls).toContain("bg-accent");
    expect(buttons[0].cls).toContain("text-xl");
    expect(buttons[1].cls).toContain("bg-background");
    expect(buttons[1].cls).toContain("text-base");
  });

  it("is empty after the decline, and a second decline is refused (against the stub)", () => {
    const backend = createStubBackend({ now: () => "2026-11-27T15:00:00.000Z" });
    const call = (method: "GET" | "POST", path: string) => backend.handle(method, path.split("/").filter(Boolean), undefined);
    const mine = `/circle/${STUB_CIRCLE_TOKENS[0]}`;
    const view = () => CircleViewSchema.parse(call("GET", mine).body);
    call("GET", "/member/today");
    call("POST", "/member/slot/accept");
    call("POST", "/member/circle/invite");
    expect(wordsOn(view())).toBe("Free for ten minutes with Jessica?|Not now");
    expect(call("POST", `${mine}/decline`).status).toBe(200);
    expect(view().invitation).toBe("declined");
    expect(wordsOn(view())).toBe("");
    expect(call("POST", `${mine}/decline`).status).toBe(409);
    expect(call("POST", `${mine}/accept`).status).toBe(409);
    expect(backend.events().filter((e) => e.type === "circle_declined")).toHaveLength(1);
  });
});
