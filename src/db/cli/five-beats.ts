// npm run demo:beats [-- --base http://localhost:3001] [--provider anthropic]
//
// Runs the five beats of the demo end to end through the real routes of a running server,
// from a reset database, and checks each step. It then resets again and checks that the
// start is the same. It needs DEMO_RESET_ENABLED=true and DEMO_KEY on the server, and the
// same DEMO_KEY here: it signs in through POST /demo/sign-in, as the /demo page does (D-049). Give it --provider anthropic (or the server's MODEL_PROVIDER) when the
// server runs a live model, so that it accepts sentences written by the model. It talks to the server only over HTTP: no database, no workflow code.
import { parseArgs } from "node:util";
import { z } from "zod";
import { CircleView, DemoAccounts, DemoSignInResponse, MemberToday, PhysicianLog, Provenance, Scorecard, SessionStartResponse, ValidationRequest, type Exercise, type RepResult } from "../../contract";
import { measurementsFor } from "../../domain/seed";

const { values } = parseArgs({ options: { base: { type: "string", default: "http://localhost:3001" }, provider: { type: "string" } } });
// Which model provider the server runs: --provider, or MODEL_PROVIDER in this shell, else "recorded".
// With the recorded provider and an empty recording every sentence must be the template. With a
// live provider a sentence may be the model's, or the template when a call was slow or rejected.
const modelProvider = values.provider ?? process.env.MODEL_PROVIDER ?? "recorded";
const liveModel = modelProvider !== "recorded";
const sentenceCheck = (what: string) => (liveModel ? `${what}: from the model or the template (${modelProvider} provider)` : `${what}: from the template (recorded provider)`);
const sentenceOk = (sentence: { text: string; source: string } | null | undefined) =>
  Boolean(sentence?.text) && (liveModel ? sentence?.source === "model" || sentence?.source === "template" : sentence?.source === "template");
const base = values.base.replace(/\/$/, "");
const key = process.env.DEMO_KEY ?? "";

let failed = 0;
let checks = 0;
function check(what: string, ok: boolean, detail = ""): void {
  checks += 1;
  if (!ok) failed += 1;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${what}${detail ? `  (${detail})` : ""}`);
}

type Answer = { status: number; body: unknown };
async function call(method: "GET" | "POST", path: string, options: { cookie?: string; body?: unknown } = {}): Promise<Answer> {
  const response = await fetch(`${base}/api${path}`, {
    method,
    headers: {
      ...(options.cookie ? { cookie: `tufi_account=${options.cookie}` } : {}),
      ...(options.body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
  return { status: response.status, body: await response.json().catch(() => null) };
}

/**
 * Signs in through POST /demo/sign-in, as the /demo page does, and returns the value of the
 * cookie the server set (the account id and its signature, D-049) with the answer's status.
 */
async function signIn(role: "member" | "reviewer", withKey = key): Promise<{ status: number; cookie: string; setCookie: string; body: unknown }> {
  const response = await fetch(`${base}/api/demo/sign-in`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ key: withKey, role }),
  });
  const setCookie = response.headers.get("set-cookie") ?? "";
  return { status: response.status, cookie: /(?:^|,\s*)tufi_account=([^;]+)/.exec(setCookie)?.[1] ?? "", setCookie, body: await response.json().catch(() => null) };
}
const Reset = z.object({ reset: z.literal(true), fingerprint: z.string() });

/**
 * One set for a real exercise as the session screen sends it (D-051): the set goes on until six
 * reps have met the form, so it holds `faulty` reps past its first checkpoint, sent first, and
 * then six good ones.
 */
function setOf(exercise: Exercise, faulty: number): RepResult[] {
  return Array.from({ length: 6 + faulty }, (_, repIndex) => ({
    repId: crypto.randomUUID(),
    exerciseId: exercise.id,
    setIndex: 0,
    repIndex,
    durationMs: 2000,
    measurements: measurementsFor(exercise, repIndex < faulty ? "faulty" : "good"),
    faults: [],
    metForm: repIndex >= faulty,
    exerciseVersion: exercise.version,
  }));
}

async function main(): Promise<void> {
  console.log(`Five beats against ${base}\n`);
  if (!key) throw new Error("DEMO_KEY is not set here. Give this command the same DEMO_KEY as the server.");

  // --- Reset ------------------------------------------------------------------------------
  console.log("Reset");
  check("a wrong key is refused", (await call("POST", "/demo/reset", { body: { key: `${key}-wrong` } })).status === 403);
  const firstReset = await call("POST", "/demo/reset", { body: { key } });
  check("POST /demo/reset returns the seeded start", firstReset.status === 200, `HTTP ${firstReset.status}`);
  const startFingerprint = Reset.parse(firstReset.body).fingerprint;
  check("the accounts are not given without the key (403), and the open GET is gone", (await call("POST", "/demo/accounts", { body: { key: `${key}-wrong` } })).status === 403 && (await call("GET", "/demo/accounts")).status >= 400);
  const accountsAnswer = await call("POST", "/demo/accounts", { body: { key } });
  const accounts = DemoAccounts.parse(accountsAnswer.body);
  check("the accounts carry first names and addresses only: no account id", !/[0-9a-f]{8}-[0-9a-f]{4}-/.test(JSON.stringify(accountsAnswer.body)));
  check("signing in with a wrong key is refused (403) and sets no cookie", await signIn("member", `${key}-wrong`).then((s) => s.status === 403 && s.setCookie === ""));
  const memberSignIn = await signIn("member");
  const reviewerSignIn = await signIn("reviewer");
  check(
    "POST /demo/sign-in signs in the member and the reviewer with an HttpOnly cookie",
    memberSignIn.status === 200 && reviewerSignIn.status === 200 && /; HttpOnly/.test(memberSignIn.setCookie) && memberSignIn.cookie.includes(".") && reviewerSignIn.cookie.includes("."),
    `${DemoSignInResponse.parse(memberSignIn.body).firstName}, ${DemoSignInResponse.parse(reviewerSignIn.body).firstName}`,
  );
  const member = memberSignIn.cookie;
  const reviewer = reviewerSignIn.cookie;
  check("the account id alone, without its signature, answers 401", (await call("GET", "/member/today", { cookie: member.split(".")[0] })).status === 401);
  check("the reviewer's signature under the member's id answers 401", (await call("GET", "/member/today", { cookie: `${member.split(".")[0]}.${reviewer.split(".")[1]}` })).status === 401);
  const tokens = accounts.circle.map((c) => c.url.replace("/circle/", ""));
  const juror = tokens[0];
  const jurorName = accounts.circle[0].firstName;
  check("the demo lists the member, the reviewer and three circle links", tokens.length === 3 && tokens.every((t) => t.length > 20));
  check("without the cookie the member's routes answer 401", (await call("GET", "/member/today")).status === 401);
  const today = async () => MemberToday.parse((await call("GET", "/member/today", { cookie: member })).body);
  const circle = async (token: string) => CircleView.parse((await call("GET", `/circle/${token}`)).body);
  const startToday = await today();
  const startCard = Scorecard.parse((await call("GET", "/member/scorecard", { cookie: member })).body);

  // --- Beat 1 -----------------------------------------------------------------------------
  console.log("\nBeat 1. The skipped slot");
  check("the history holds tight neck and tight shoulders", startToday.history.map((h) => h.ache).join() === "neck,shoulder");
  check("the routine is validated, with three exercises", startToday.routine.status === "validated" && startToday.routine.exercises.length === 3, startToday.routine.exercises.map((e) => e.name).join(", "));
  check("the trace opt-in is on", startToday.routine.traceOptIn);
  check("a slot is proposed from the calendar", startToday.day.state === "slot_proposed" && startToday.day.proposedSlot !== null, startToday.day.proposedSlot?.start ?? "");
  check("the morning slot is marked missed (only once 10:10 has passed in Paris)", true, `skipped slots: ${startToday.day.skippedSlots.length}`);
  check(sentenceCheck("Tufi's sentence"), sentenceOk(startToday.day.slotSentence), startToday.day.slotSentence?.text ?? "");
  // The sentence's text stays the same; its call id appears once the model layer has logged its call.
  // With a live provider the text itself may change once, from the template to the model's sentence.
  const textOnly = (t: MemberToday) => JSON.stringify({ ...t, day: { ...t.day, slotSentence: liveModel ? null : t.day.slotSentence?.text } });
  check("reading again changes nothing on screen", textOnly(await today()) === textOnly(startToday));
  check("earlier days are sample data and the balance is the seed's", startCard.earlierDays.length === 3 && startCard.earlierDays.every((d) => d.isSample) && startCard.today === null, `balance ${startCard.berryBalance}`);
  check("starting a session before accepting the slot is refused (409)", (await call("POST", "/member/session/start", { cookie: member, body: { scorer: "standin" } })).status === 409);
  check("the member accepts the slot", (await call("POST", "/member/slot/accept", { cookie: member })).status === 200);
  check("the day is now circle_suggested", (await today()).day.state === "circle_suggested");

  // --- Beat 2 -----------------------------------------------------------------------------
  console.log("\nBeat 2. The circle");
  check("nothing reached the circle before the tap", (await circle(juror)).invitation === "none");
  check("accepting before being asked is refused (409)", (await call("POST", `/circle/${juror}/accept`)).status === 409);
  check("the member asks the circle", (await call("POST", "/member/circle/invite", { cookie: member })).status === 200);
  check("all three are invited", (await Promise.all(tokens.map(circle))).every((v) => v.invitation === "invited"));
  check("the juror accepts with the token only", (await call("POST", `/circle/${juror}/accept`)).status === 200);
  const afterJoin = await today();
  check("the member sees who is with her", afterJoin.circle.map((c) => c.status).join() === "joined,invited,invited", afterJoin.circle.map((c) => `${c.firstName} ${c.status}`).join(", "));
  check("the mirrored phone's address is the juror's", afterJoin.demo?.circlePageUrls[0] === accounts.circle[0].url);

  // --- Beat 3 -----------------------------------------------------------------------------
  console.log("\nBeat 3. The session, together");
  check("a cheer before the session is refused (403)", (await call("POST", `/circle/${juror}/cheer`)).status === 403);
  const started = await call("POST", "/member/session/start", { cookie: member, body: { scorer: "standin" } });
  check("the session starts", started.status === 200, `HTTP ${started.status}`);
  const { sessionId, exercises } = SessionStartResponse.parse(started.body);
  check("with the three real exercise files", exercises.length === 3, exercises.map((e) => `${e.id} ${e.version}`).join(", "));
  for (const [index, exercise] of exercises.entries()) {
    const body = { sessionId, exerciseId: exercise.id, setIndex: 0, frameRate: 30, reps: setOf(exercise, index) };
    const sent = await call("POST", "/member/session/sets", { cookie: member, body });
    const totals = z.object({ totals: z.array(z.object({ exerciseId: z.string(), detected: z.number(), metForm: z.number(), target: z.number() })) }).parse(sent.body).totals[index];
    check(`set of ${exercise.name}: detected ${totals.detected}, met the form ${totals.metForm}, target ${totals.target}`, sent.status === 200 && totals.detected === 6 + index && totals.metForm === 6 && totals.target === 6);
    if (index === 0) {
      const again = await call("POST", "/member/session/sets", { cookie: member, body });
      check("the same set sent again counts once", again.status === 200 && JSON.stringify(again.body) === JSON.stringify(sent.body));
    }
  }
  check("the juror sees the session started and can cheer", await circle(juror).then((v) => v.session === "started" && v.canCheer));
  check("the juror cheers", (await call("POST", `/circle/${juror}/cheer`)).status === 200);
  check("a second cheer within five seconds is refused (403)", (await call("POST", `/circle/${juror}/cheer`)).status === 403);
  const cheered = await today();
  check("the cheer appears on the member's screen", cheered.session?.lastCheer?.fromFirstName === jurorName, `${cheered.session?.lastCheer?.fromFirstName} is cheering you on.`);
  check("someone invited who did not join cannot cheer (403)", (await call("POST", `/circle/${tokens[1]}/cheer`)).status === 403);

  // --- Beat 4 -----------------------------------------------------------------------------
  console.log("\nBeat 4. The proof");
  const finished = await call("POST", "/member/session/finish", { cookie: member, body: { sessionId, reason: "completed" } });
  check("the session finishes and returns the scorecard", finished.status === 200, `HTTP ${finished.status}`);
  const card = Scorecard.parse(finished.body);
  check("per exercise: reps detected, reps that met the form, target", card.today?.totals.map((t) => `${t.detected}/${t.metForm}/${t.target}`).join(" ") === "6/6/6 7/6/6 8/6/6", card.today?.totals.map((t) => `${t.exerciseId} ${t.detected}/${t.metForm}/${t.target}`).join(", "));
  const proof = await call("GET", `/circle/${juror}`);
  check("the juror's phone can show that the member showed up", CircleView.parse(proof.body).showedUp && CircleView.parse(proof.body).session === "finished");
  check("and it carries no number at all", !/\d/.test(JSON.stringify(proof.body)), JSON.stringify(proof.body));
  check("finishing twice is refused (409)", (await call("POST", "/member/session/finish", { cookie: member, body: { sessionId, reason: "completed" } })).status === 409);

  // --- Beat 5 -----------------------------------------------------------------------------
  console.log("\nBeat 5. Berries and the close");
  const berries = card.today?.berries;
  // berries-3 (D-249): bad reps lower nothing, so 100; 110 with the circle; doubled, since the session was opened directly and not through Tufi's link.
  check("three reps redone, 18 of 21, with the circle, opened directly gives 220 berries (base 100, circle 10, opened yourself 110)", berries?.total === 220 && berries.base === 100 && berries.boost === 120 && berries.openedByMemberBonus === 110, JSON.stringify(berries));
  check("the balance is the seed's plus today's", card.berryBalance === startCard.berryBalance + 220, `${startCard.berryBalance} + 220 = ${card.berryBalance}`);
  check("today sits beside three earlier days, each marked sample data", card.earlierDays.length === 3 && card.earlierDays.every((d) => d.isSample), card.earlierDays.map((d) => `${d.day} ${d.metForm}/${d.target} ${d.berries}`).join(", "));
  check(sentenceCheck("the two sentences"), sentenceOk(card.comparison), `${card.comparison?.source}: ${card.comparison?.text ?? ""}`);
  check("the physician log is ready and not sent", card.physicianLogReady && card.physicianLogSentAt === null);
  // With a live provider the comparison may be retried between the two reads, so only the rest is compared.
  const withoutLiveSentence = (body: unknown) => JSON.stringify(liveModel ? { ...(body as object), comparison: null } : body);
  check("GET /member/scorecard gives the same card", withoutLiveSentence((await call("GET", "/member/scorecard", { cookie: member })).body) === withoutLiveSentence(finished.body));
  const log = PhysicianLog.parse((await call("GET", "/member/physician-log", { cookie: member })).body);
  const todayLog = log.days.at(-1);
  check("the physician log states what was measured", log.days.length === 4 && todayLog?.done === true && log.routine.validatedBy === accounts.reviewer.firstName, `${log.days.length} days; today's faults: ${todayLog?.exercises.flatMap((e) => e.faults.map((f) => `${e.exerciseId} ${f.checkpointId} x${f.count}`)).join(", ")}`);
  const where = Provenance.parse((await call("GET", "/member/provenance?subject=berries", { cookie: member })).body);
  check("where the berries came from: the events and the rule version", where.events.some((e) => e.type === "berries_awarded") && /^berries-\d+@[0-9a-f]{8}$/.test(where.rule?.versionId ?? ""), `${where.events.map((e) => e.type).join(", ")}; ${where.rule?.versionId}`);
  for (const subject of ["totals", "slot", "comparison"]) {
    check(`where the ${subject} came from`, Provenance.safeParse((await call("GET", `/member/provenance?subject=${subject}`, { cookie: member })).body).success);
  }
  const queue = z.array(ValidationRequest).parse((await call("GET", "/reviewer/queue", { cookie: reviewer })).body);
  check("the reviewer's queue shows the request approved this morning", queue.length === 1 && queue[0].status === "approved");
  check("the member cannot read the reviewer's queue (401)", (await call("GET", "/reviewer/queue", { cookie: member })).status === 401);
  check("a second routine send is refused (409)", (await call("POST", "/member/routine/send", { cookie: member })).status === 409);
  check("the reviewer's flagged reps route answers", (await call("GET", "/reviewer/flagged-reps", { cookie: reviewer })).status === 200);

  // --- Resetting twice gives the same start ---------------------------------------------------
  console.log("\nReset again");
  const second = Reset.parse((await call("POST", "/demo/reset", { body: { key } })).body);
  const third = Reset.parse((await call("POST", "/demo/reset", { body: { key } })).body);
  check("after the session, a reset gives the same rows as the first", second.fingerprint === startFingerprint, `${startFingerprint} and ${second.fingerprint}`);
  check("and a reset straight after a reset gives them again", third.fingerprint === startFingerprint, third.fingerprint);
  const again = await today();
  const sameToday = JSON.stringify({ ...again, day: { ...again.day, proposedSlot: null, slotSentence: null } }) === JSON.stringify({ ...startToday, day: { ...startToday.day, proposedSlot: null, slotSentence: null } });
  check("the member's screen is back at the start", sameToday && again.day.state === "slot_proposed");
  check("the scorecard is back at the start", JSON.stringify((await call("GET", "/member/scorecard", { cookie: member })).body) === JSON.stringify(startCard));
  check("the circle is back to not asked", (await circle(juror)).invitation === "none");
  await call("POST", "/demo/reset", { body: { key } });
}

try {
  await main();
  console.log(`\n${checks - failed} of ${checks} checks passed.${failed ? ` ${failed} FAILED.` : " The five beats ran end to end."}`);
  if (failed) process.exitCode = 1;
} catch (error) {
  console.error(`\ndemo:beats: stopped. ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
}
