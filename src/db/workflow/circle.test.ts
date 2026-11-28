// The circle invitation against a real database. Needs TEST_DATABASE_URL; skipped without it.
// `circle_view` finds "today" with the database's clock, so these tests run on the real date.
import { randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { afterAll, describe, expect, it } from "vitest";
import { dayStreamId } from "@/contract";
import { foldDay, invitationStatus } from "@/domain/fold";
import { endOfParisDay, parisDay } from "@/domain/time";
import { systemClock } from "../clock";
import { appendEvent, InvalidTransitionError, readStream, type Database } from "../event-store";
import { accounts, circleLinks } from "../schema";
import { closeTestDatabase, openTestDatabase } from "../testing/database";
import { answerInvitation, circleRowForToken, createCircleLink, hashToken, inviteCircle } from "./circle";

const test = await openTestDatabase();
afterAll(closeTestDatabase);

describe("link tokens", () => {
  it("are hashed with SHA-256, and the hash does not contain the token", () => {
    expect(hashToken("abc")).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });
});

describe.skipIf(!test)("the circle invitation", () => {
  const database = test?.database as Database;
  const clock = systemClock;
  const deps = { database, clock };

  /** A member with three circle members, each with their own link. The day is at circle_suggested. */
  async function seedCircle(expiresAt = endOfParisDay(clock.now())) {
    const memberId = randomUUID();
    const circle = [randomUUID(), randomUUID(), randomUUID()];
    await database.insert(accounts).values([
      { id: memberId, role: "member", firstName: "Nicolas" },
      { id: circle[0], role: "circle", firstName: "Jessica" },
      { id: circle[1], role: "circle", firstName: "Thomas" },
      { id: circle[2], role: "circle", firstName: "Ines" },
    ]);
    const tokens: string[] = [];
    for (const circleAccountId of circle) {
      tokens.push((await createCircleLink(database, { memberId, circleAccountId, expiresAt })).token);
    }
    const streamId = dayStreamId(memberId, parisDay(clock.now()));
    const now = clock.now();
    await appendEvent(database, streamId, clock, { type: "slot_proposed", payload: { start: now, end: now, ruleVersion: "slot-1@test" }, actor: "system", actorId: null });
    await appendEvent(database, streamId, clock, { type: "slot_accepted", payload: { start: now }, actor: "member", actorId: memberId });
    const day = async () => foldDay(await readStream(database, { stream: "day", streamId }));
    return { memberId, circle, tokens, day, streamId };
  }

  it("stores only the hash of a token", async () => {
    const { tokens, memberId } = await seedCircle();
    const rows = await database.select().from(circleLinks).where(eq(circleLinks.memberId, memberId));
    expect(rows).toHaveLength(3);
    expect(rows.map((r) => r.tokenHash).sort()).toEqual(tokens.map(hashToken).sort());
    expect(JSON.stringify(rows)).not.toContain(tokens[0]);
  });

  it("a token that has never signed in can accept", async () => {
    const { memberId, circle, tokens, day } = await seedCircle();
    await inviteCircle(deps, memberId);
    // No account session, no cookie: the token alone.
    expect(await answerInvitation(deps, tokens[0], "accept")).toEqual({ invitation: "joined" });
    const after = await day();
    expect(after.state).toBe("circle_invited");
    expect(circle.map((id) => invitationStatus(after, id))).toEqual(["joined", "invited", "invited"]);
  });

  it("all three are invited by one event; one accepts, one declines, one does not answer", async () => {
    const { memberId, circle, tokens, day, streamId } = await seedCircle();
    const before = await day();
    expect(circle.map((id) => invitationStatus(before, id))).toEqual(["none", "none", "none"]);
    await inviteCircle(deps, memberId);
    await answerInvitation(deps, tokens[0], "accept");
    expect(await answerInvitation(deps, tokens[1], "decline")).toEqual({ invitation: "declined" });

    const events = await readStream(database, { stream: "day", streamId });
    expect(events.map((e) => `${e.type} by ${e.actor}`)).toEqual([
      "slot_proposed by system",
      "slot_accepted by member",
      "circle_invited by member",
      "circle_joined by circle",
      "circle_declined by circle",
    ]);
    expect(events[3].actorId).toBe(circle[0]);
    expect(events[4].actorId).toBe(circle[1]);

    // Each circle member's row of the view shows their own status only.
    const rows = await Promise.all(tokens.map((token) => circleRowForToken(deps, token)));
    expect(rows.map((r) => r.invitation)).toEqual(["joined", "declined", "invited"]);
    expect(rows.every((r) => r.memberFirstName === "Nicolas")).toBe(true);
  });

  it("refuses an answer before the member has invited anyone, and a second answer", async () => {
    const { memberId, tokens, day } = await seedCircle();
    await expect(answerInvitation(deps, tokens[0], "accept")).rejects.toThrow("circle_joined is not allowed when the invitation is none");
    await inviteCircle(deps, memberId);
    await answerInvitation(deps, tokens[0], "accept");
    await expect(answerInvitation(deps, tokens[0], "accept")).rejects.toThrow(InvalidTransitionError);
    await expect(answerInvitation(deps, tokens[0], "decline")).rejects.toThrow("circle_declined is not allowed when the invitation is joined");
    await expect(inviteCircle(deps, memberId)).rejects.toThrow("circle_invited is not allowed from circle_invited");
    expect(Object.values((await day()).answers)).toEqual(["joined"]);
  });

  it("refuses an unknown token and an expired one the same way", async () => {
    await expect(answerInvitation(deps, "not-a-token", "accept")).rejects.toThrow("This link is not valid.");
    const { memberId, tokens } = await seedCircle("2020-01-01T00:00:00.000Z");
    await inviteCircle(deps, memberId);
    await expect(answerInvitation(deps, tokens[0], "accept")).rejects.toThrow("This link is not valid.");
  });

  it("the view row found by token carries nothing about health", async () => {
    const { tokens } = await seedCircle();
    const row = await circleRowForToken(deps, tokens[0]);
    expect(Object.keys(row).sort()).toEqual(
      ["circleAccountId", "expiresAt", "invitation", "lastCheerAt", "memberFirstName", "memberId", "sessionFinished", "sessionStarted", "showedUp", "tokenHash"].sort(),
    );
  });
});
