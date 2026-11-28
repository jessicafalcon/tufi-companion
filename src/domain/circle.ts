// What a circle member is shown. Pure: one row of `circle_view` and the time in, the
// contract's strict `CircleView` out. Two rules live here.
//
// 1. Fields are copied by name. The row's other columns (the member's id, the circle
//    member's id, the token hash) are never read, so they can never leave.
// 2. Someone who was not asked, or who declined, learns nothing about the session:
//    only `invited` and `joined` see whether it started, finished, or was shown up to.
import { CHEER_INTERVAL_SECONDS, type CircleView, type Instant, type InvitationStatus } from "@/contract";
import { toMillis } from "./time";

/** The columns of `circle_view` this rule reads, and no others. */
export type CircleFacts = {
  memberFirstName: string;
  invitation: InvitationStatus;
  sessionStarted: boolean;
  sessionFinished: boolean;
  showedUp: boolean;
  lastCheerAt: Instant | null;
};

const mayKnow = (invitation: InvitationStatus) => invitation === "invited" || invitation === "joined";

export function cheerIsDue(lastCheerAt: Instant | null, now: Instant): boolean {
  return lastCheerAt === null || toMillis(now) - toMillis(lastCheerAt) >= CHEER_INTERVAL_SECONDS * 1000;
}

export function toCircleView(row: CircleFacts, now: Instant): CircleView {
  const asked = mayKnow(row.invitation);
  const active = row.sessionStarted && !row.sessionFinished;
  return {
    memberFirstName: row.memberFirstName,
    invitation: row.invitation,
    session: !asked ? "not_started" : row.sessionFinished ? "finished" : row.sessionStarted ? "started" : "not_started",
    showedUp: asked && row.sessionFinished && row.showedUp,
    canCheer: row.invitation === "joined" && active && cheerIsDue(row.lastCheerAt, now),
  };
}
