// The circle invitation. A circle member has no account session: the token in their
// link is the only credential, and only its SHA-256 is stored. Everything a circle
// route learns comes from `circle_view`, which has no health column.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { CircleView, dayStreamId, type Clock, type InvitationStatus } from "@/contract";
import { cheerIsDue, toCircleView } from "@/domain/circle";
import { currentSession, foldDay, invitationStatus, type DayView } from "@/domain/fold";
import { parisDay, toMillis } from "@/domain/time";
import { InvalidTransitionError, withStream, type Database, type Executor } from "../event-store";
import { circleLinks, circleView } from "../schema";
import { WorkflowError } from "./errors";

/**
 * CIRCLE_ENABLED (D-053): `true`, the default, or `false`, which hides the circle and removes nothing.
 * Only the exact value `false` hides it; unset, empty or anything else leaves the circle as it is.
 */
export const circleEnabled = (env: Record<string, string | undefined> = process.env): boolean => env.CIRCLE_ENABLED !== "false";

type Deps = { database: Database; clock: Clock };

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
export const newToken = () => randomBytes(32).toString("base64url");

/**
 * Creates one circle member's link and returns the token, which is never stored.
 * The seed passes its own token so the demo's addresses stay the same after a reset.
 */
export async function createCircleLink(
  executor: Executor,
  link: { memberId: string; circleAccountId: string; expiresAt: string; token?: string },
): Promise<{ id: string; token: string }> {
  const token = link.token ?? newToken();
  const id = randomUUID();
  await executor.insert(circleLinks).values({
    id,
    memberId: link.memberId,
    circleAccountId: link.circleAccountId,
    tokenHash: hashToken(token),
    expiresAt: new Date(link.expiresAt),
  });
  return { id, token };
}

/** The member's tap: one `circle_invited` event that invites every circle member at once. */
export async function inviteCircle({ database, clock }: Deps, memberId: string): Promise<DayView> {
  const ref = { stream: "day" as const, streamId: dayStreamId(memberId, parisDay(clock.now())) };
  return withStream(database, ref, clock, async (stream) => {
    await stream.append({ type: "circle_invited", payload: { invitationId: randomUUID() }, actor: "member", actorId: memberId });
    return foldDay(stream.events);
  });
}

export type CircleRow = typeof circleView.$inferSelect;

/** Finds the circle member behind a token. An unknown or expired token is a 404, with no hint which. */
export async function circleRowForToken({ database, clock }: Deps, token: string): Promise<CircleRow> {
  const [row] = await database.select().from(circleView).where(eq(circleView.tokenHash, hashToken(token))).limit(1);
  if (!row || row.expiresAt.getTime() <= toMillis(clock.now())) {
    throw new WorkflowError("not_found", "This link is not valid.");
  }
  return row;
}

/** A circle member accepts or declines today's invitation: `circle_joined` or `circle_declined`. */
export async function answerInvitation(
  deps: Deps,
  token: string,
  answer: "accept" | "decline",
): Promise<{ invitation: InvitationStatus }> {
  const row = await circleRowForToken(deps, token);
  const type = answer === "accept" ? "circle_joined" : "circle_declined";
  const ref = { stream: "day" as const, streamId: dayStreamId(row.memberId, parisDay(deps.clock.now())) };
  return withStream(deps.database, ref, deps.clock, async (stream) => {
    const { invitationId } = foldDay(stream.events);
    if (!invitationId) {
      throw new InvalidTransitionError(ref, type, `${type} is not allowed when the invitation is none`);
    }
    await stream.append({ type, payload: { invitationId }, actor: "circle", actorId: row.circleAccountId });
    return { invitation: invitationStatus(foldDay(stream.events), row.circleAccountId) };
  });
}

/**
 * GET /api/circle/[token]: what this circle member is shown. The row of `circle_view` goes
 * into `toCircleView`, which copies five fields by name, and the result is parsed with the
 * contract's strict schema, so an extra field is an error and never a response.
 */
export async function circleViewForToken(deps: Deps, token: string): Promise<CircleView> {
  const row = await circleRowForToken(deps, token);
  return CircleView.parse(
    toCircleView(
      {
        memberFirstName: row.memberFirstName,
        invitation: row.invitation as InvitationStatus,
        sessionStarted: row.sessionStarted,
        sessionFinished: row.sessionFinished,
        showedUp: row.showedUp,
        lastCheerAt: row.lastCheerAt?.toISOString() ?? null,
      },
      deps.clock.now(),
    ),
  );
}

/**
 * The cheer: `cheer_sent`, one fixed message. Refused if this person has not joined,
 * if no session is active, or within five seconds of their last one.
 */
export async function sendCheer(deps: Deps, token: string): Promise<void> {
  const row = await circleRowForToken(deps, token);
  const now = deps.clock.now();
  const ref = { stream: "day" as const, streamId: dayStreamId(row.memberId, parisDay(now)) };
  await withStream(deps.database, ref, deps.clock, async (stream) => {
    const day = foldDay(stream.events);
    const session = currentSession(day);
    if (invitationStatus(day, row.circleAccountId) !== "joined") throw new WorkflowError("refused", "Only someone who joined can cheer.");
    if (day.state !== "session_active" || !session || !day.invitationId) throw new WorkflowError("refused", "A cheer is possible only during the session.");
    const last = stream.events.findLast((e) => e.type === "cheer_sent" && e.actorId === row.circleAccountId);
    if (!cheerIsDue(last?.occurredAt ?? null, now)) throw new WorkflowError("refused", "One cheer every five seconds.");
    await stream.append({
      type: "cheer_sent",
      payload: { invitationId: day.invitationId, sessionId: session.sessionId },
      actor: "circle",
      actorId: row.circleAccountId,
    });
  });
}
