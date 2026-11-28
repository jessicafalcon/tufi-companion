// The nudge (D-054): makes sure today has a slot, picks the fixed text by rule, sends it through
// the channel, and writes `nudge_sent`. In the product it goes out by itself at the planned slot;
// nothing runs on a schedule in this build, so the /demo page has a button.
import { dayStreamId, nudgeText, type NudgeChannel, type NudgeResult } from "@/contract";
import { nudgeFor } from "@/domain/nudge";
import { parisDay } from "@/domain/time";
import { withStream } from "../event-store";
import { ensureSlot, type SlotDeps } from "./slot";

export type NudgeDeps = SlotDeps & { nudge: NudgeChannel };

/**
 * The nudge is refused (D-055): both texts say "free now", so it is sent only while the day's slot
 * is proposed and is a "now" slot (D-123). The route answers 409 with the code `not_free_now`.
 */
export class NotFreeNowError extends Error {
  readonly code = "not_free_now";
  constructor() {
    super("The member is not free right now, so the nudge was not sent.");
    this.name = "NotFreeNowError";
  }
}

/**
 * Sends today's nudge to the member, or throws `NotFreeNowError` when the member is not free now.
 * The channel is asked outside any transaction, and never
 * throws: a failed send comes back as `{ channel: 'page', delivered: false }` and is written so.
 * The event holds the kind, whether energy was said, the channel and whether it was delivered:
 * no text and no phone number.
 */
export async function sendNudge(deps: NudgeDeps, memberId: string, link: string): Promise<NudgeResult> {
  // As opening the member's screen does: a day with no slot, or whose slot has passed, gets one.
  const day = await ensureSlot(deps, memberId);
  // Not free now: a slot proposed for a later time, no free slot at all, or a day that is past
  // its proposal (accepted, a session running, scored). Nothing is sent and nothing is written.
  if (day.state !== "slot_proposed" || !day.proposedSlot?.isNow) throw new NotFreeNowError();
  const { kind, energy } = nudgeFor(day);
  const text = nudgeText(kind, energy, link);
  const { channel, delivered } = await deps.nudge.sendNudge(memberId, text);
  const now = deps.clock.now();
  await withStream(deps.database, { stream: "day", streamId: dayStreamId(memberId, parisDay(now)) }, deps.clock, (stream) =>
    stream.append({ type: "nudge_sent", payload: { kind, energy, channel, delivered }, actor: "system", actorId: null }),
  );
  return { kind, energy, channel, delivered, text };
}
