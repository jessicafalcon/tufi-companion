// Task 2.7, done when: approving on the reviewer page changes the member's card to "Validated" without a reload.
// Since D-059 and D-237 the routine is its own page, /routine: the status is the header's pill
// (`routine-status`), the send and the trace setting are on that page.
import { API, BASE, check, finish, getJson, launch, reset, shot } from "./browser.mjs";

const resetDrafted = () => fetch(`${API}/demo/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "stub", stub: { routine: "drafted" } }) });
const browser = await launch();
const text = async (page, testId) => (await page.getByTestId(testId).innerText()).replace(/\s+/g, " ").trim();

async function open() {
  await resetDrafted();
  const member = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
  const reviewer = await (await browser.newContext({ viewport: { width: 1280, height: 900 } })).newPage();
  const posts = [];
  for (const page of [member, reviewer]) page.on("response", (r) => r.request().method() === "POST" && posts.push(`${r.url().replace(API, "").replace(/[0-9a-f-]{36}/, "[id]")} ${r.status()}`));
  await member.goto(`${BASE}/routine`);
  await reviewer.goto(`${BASE}/reviewer`);
  await member.getByTestId("routine-send").waitFor();
  await member.evaluate(() => (window.__loadedOnce = true)); // Lost if the page is ever reloaded.
  return { member, reviewer, posts };
}

// --- Send, then approve -------------------------------------------------------------------------
{
  const { member, reviewer, posts } = await open();
  check("an unsent routine reads Not reviewed", (await text(member, "routine-status")) === "Not reviewed");
  check("the card carries the review text", (await text(member, "routine-review-text")) === "Personalised routine based on your Mo history. Review the exercises below and send them to Alan's medical team for validation.");
  check("nothing is queued before the tap", (await getJson("/reviewer/queue")).length === 0 && (await reviewer.getByTestId("queue-empty").count()) === 1);
  await member.screenshot({ path: shot("2.7-1-not-reviewed.png"), fullPage: true });

  // The trace setting on the card.
  check("the trace setting is on", await member.getByTestId("trace-opt-in").isChecked());
  await member.getByTestId("trace-opt-in").click();
  await member.waitForFunction(() => !document.querySelector('[data-testid="trace-opt-in"]').checked);
  check("switching it off sent POST /member/trace-opt-in and the server holds it", posts.includes("/member/trace-opt-in 200") && (await getJson("/member/today")).routine.traceOptIn === false);

  await member.getByTestId("routine-send").click();
  // The words are in the pill and in the Validation box: wait on the pill.
  await member.getByTestId("routine-status").filter({ hasText: "Sent to Alan's medical team, waiting" }).waitFor();
  check("the tap sent POST /member/routine/send; the card reads sent and waiting, with no send button", posts.includes("/member/routine/send 200") && (await member.getByTestId("routine-send").count()) === 0);
  await reviewer.getByTestId("approve").waitFor({ timeout: 4000 });
  check("the request appeared on the reviewer page without a reload", (await text(reviewer, "request-status")) === "Waiting for review");
  await reviewer.screenshot({ path: shot("2.7-2-reviewer-waiting.png"), fullPage: true });

  await reviewer.getByTestId("approve").click();
  const approved = Date.now();
  await member.getByTestId("routine-status").filter({ hasText: /^Validated by Alan's medical team, \d\d:\d\d$/ }).waitFor({ timeout: 4000 });
  console.log(`the member's card read "${await text(member, "routine-status")}" ${Date.now() - approved} ms after the approve tap (driver time)`);
  check("approving sent POST /reviewer/queue/[id]/approve", posts.includes("/reviewer/queue/[id]/approve 200"));
  check("the member's card changed to Validated, and the page was never reloaded", (await text(member, "routine-status")).startsWith("Validated by Alan's medical team, ") && (await member.evaluate(() => window.__loadedOnce)) === true);
  check("the reviewer page shows the request as approved, with no buttons left", (await text(reviewer, "request-status")).startsWith("Approved, ") && (await reviewer.getByTestId("approve").count()) === 0);
  await member.screenshot({ path: shot("2.7-3-validated.png"), fullPage: true });
  await member.context().close();
  await reviewer.context().close();
}

// --- Send, then change ---------------------------------------------------------------------------
{
  const { member, reviewer, posts } = await open();
  await member.getByTestId("routine-send").click();
  await reviewer.getByTestId("send-change").waitFor({ timeout: 4000 });
  check("a change cannot be sent before something is changed and a note is written", await reviewer.getByTestId("send-change").isDisabled());
  check("reps cannot be raised above what the member sent", await reviewer.getByTestId("more-band-pull-apart").isDisabled());
  await reviewer.getByTestId("fewer-band-pull-apart").click();
  await reviewer.getByTestId("fewer-band-pull-apart").click();
  await reviewer.getByTestId("remove-side-tilt").click();
  check("still disabled without a note", await reviewer.getByTestId("send-change").isDisabled());
  await reviewer.getByTestId("change-note").fill("Leave the side tilt for now.");
  await reviewer.screenshot({ path: shot("2.7-4-reviewer-change.png"), fullPage: true });
  await reviewer.getByTestId("send-change").click();
  await member.getByTestId("routine-note").waitFor({ timeout: 4000 });
  check("the change was sent", posts.includes("/reviewer/queue/[id]/change 200"));
  check("the member's card reads Changed, with the note", (await text(member, "routine-status")).startsWith("Changed by Alan's medical team, ") && (await text(member, "routine-note")) === "Note from Alan's medical team: Leave the side tilt for now.");
  // Each card ends with its "Edit" button (D-237); the stub's ids have no exercise file, so no line under the name.
  check("the member's routine is the reviewer's list", (await text(member, "routine-exercises")) === "Lateral raise with a band 1 × 6 reps Edit Band pull-apart 1 × 4 reps Edit", await text(member, "routine-exercises"));
  check("the member's page was never reloaded", (await member.evaluate(() => window.__loadedOnce)) === true);
  await member.screenshot({ path: shot("2.7-5-changed.png"), fullPage: true });
}

await reset();
await browser.close();
finish();
