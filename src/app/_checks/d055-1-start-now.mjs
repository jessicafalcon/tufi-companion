// D-055, D-228: while the proposed slot is not now, the slot card offers "Start now", which starts the
// session without accepting; when the calendar shows the member busy at this moment, a line sits above it.
// With a "now" slot the screen is as before. Since D-059 (D-232) the card shows the time big ("16:45 – 16:55"),
// its buttons sit in their own column, and "Where this came from" closes the card.
// STUB: runs against the fake only; a reset with stub: { busyNow: true } makes its calendar busy around its clock.
//   NEXT_PUBLIC_API_BASE=/stub-api PORT=3012 npm run dev   then   BASE_URL=http://localhost:3012 node src/app/_checks/d055-1-start-now.mjs
import { API, BASE, check, finish, getJson, launch, parisToday, resetAt, shot } from "./browser.mjs";

const LINE = "Looks like you have something on right now. If you are free after all, you can still do your exercises.";
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const posts = [];
page.on("response", (r) => r.request().method() === "POST" && posts.push(`${r.url().replace(`${BASE}/stub-api`, "")} ${r.status()}`));
const open = async () => {
  await page.goto(`${BASE}/?scorer=standin`);
  await page.getByTestId("slot-card").waitFor();
  // The week has been read when the calendar's tile is there: "busy now" comes from that read.
  await page.getByTestId("looked-free").waitFor();
};

console.log("Busy now (the fake's clock at 16:00, busy 15:45 to 16:45): the slot is later");
await resetAt(page, parisToday("16:00"), { busyNow: true });
await open();
const today = await getJson("/member/today");
check("the day's slot is not now", today.day.state === "slot_proposed" && Date.parse(today.day.proposedSlot.start) > Date.parse(parisToday("16:00")) + 60_000, JSON.stringify(today.day.proposedSlot));
const cardWords = (await page.getByTestId("slot-card").innerText()).replace(/\s+/g, " ").trim();
check("the slot card: the proposed times, then accept, skip, the line, 'Start now'", cardWords.includes("16:45 – 16:55") && cardWords.endsWith(`Accept this slot Skip this slot ${LINE} Start now Where this came from`), cardWords);
const place = await page.evaluate(() => {
  const box = (id) => document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
  const card = box("slot-card");
  return { accept: Math.round(box("accept-slot").bottom), line: Math.round(box("busy-now").top), button: Math.round(box("start-now").top), buttonBottom: Math.round(box("start-now").bottom), inCard: box("start-now").bottom <= card.bottom && box("busy-now").top >= card.top };
});
check("the line is under the accept and skip buttons and above 'Start now', inside the slot card", place.accept <= place.line && place.line < place.button && place.inCard, JSON.stringify(place));
check("at 1440 by 900 the button is in the first screenful", place.buttonBottom < 900, `bottom at ${place.buttonBottom} px`);
await page.screenshot({ path: shot("d055-1-start-now-busy.png") });
await page.getByTestId("start-now").click();
await page.waitForURL((url) => url.pathname.startsWith("/session"));
await page.getByTestId("standin-panel").waitFor();
const started = await getJson("/member/today");
check("'Start now' opened the session, which started from slot_proposed", page.url().endsWith("/session?scorer=standin") && posts.includes("/member/session/start 200") && started.day.state === "session_active", posts.join(", "));
check("nothing was accepted: no POST to /member/slot/accept", !posts.some((p) => p.startsWith("/member/slot/accept")));

console.log("\nA later slot outside a busy time (after one skip at 16:00): the button alone");
await resetAt(page, parisToday("16:00"));
await fetch(`${API}/member/today`);
await fetch(`${API}/member/slot/skip`, { method: "POST" });
await open();
await page.getByTestId("proposed-slot").waitFor();
check("'Start now' is offered and the line is not", (await page.getByTestId("start-now").count()) === 1 && (await page.getByTestId("busy-now").count()) === 0 && !(await page.locator("body").innerText()).includes("something on"), (await page.getByTestId("slot-card").innerText()).replace(/\s+/g, " "));
await page.screenshot({ path: shot("d055-1-start-now-alone.png") });

console.log("\nA 'now' slot (a plain stub at 16:00): as before");
await resetAt(page, parisToday("16:00"));
await open();
check("no 'Start now' and no line; accept and skip are there", (await page.getByTestId("start-now").count()) === 0 && (await page.getByTestId("busy-now").count()) === 0 && (await page.getByTestId("accept-slot").count()) === 1 && (await page.getByTestId("skip-slot").count()) === 1);

console.log("\nThe circle hidden (D-056, D-057, D-231), busy now, the slot later: the line, then the one button, 'Start now'");
await resetAt(page, parisToday("16:00"), { busyNow: true, circle: false });
await open();
const hiddenWords = (await page.getByTestId("slot-card").innerText()).replace(/\s+/g, " ").trim();
check("the slot card: the proposed times, then the line, 'Pick another time' and 'Start now', with no accept and no skip button", hiddenWords.includes("16:45 – 16:55") && hiddenWords.endsWith(`${LINE} Pick another time Start now Where this came from`) && (await page.getByTestId("accept-slot").count()) === 0 && (await page.getByTestId("skip-slot").count()) === 0, hiddenWords);
const hiddenPlace = await page.evaluate(() => {
  const box = (id) => document.querySelector(`[data-testid="${id}"]`).getBoundingClientRect();
  return { line: Math.round(box("busy-now").bottom), start: Math.round(box("start-now").top), bottom: Math.round(box("start-now").bottom), primary: getComputedStyle(document.querySelector('[data-testid="start-now"]')).backgroundColor };
});
check("the line above the button, 'Start now' primary, in the first screenful", hiddenPlace.line <= hiddenPlace.start && hiddenPlace.primary === "rgb(43, 106, 76)" && hiddenPlace.bottom < 900, JSON.stringify(hiddenPlace));
await page.screenshot({ path: shot("d055-1-start-now-hidden-circle.png") });

await fetch(`${API}/demo/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "stub" }) });
await browser.close();
finish();
