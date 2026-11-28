// D-053, D-224: with the circle hidden (an empty MemberToday.circle) the member's screens say nothing
// about the circle: no "Accept this slot" (D-056), "Start now" starts the session, no mirrored phone, no cheer area,
// no boost line on the scorecard, no circle links on /demo. With people, everything is as before.
// STUB: runs against the fake only, switched by a reset with stub: { circle: false }.
//   NEXT_PUBLIC_API_BASE=/stub-api PORT=3012 npm run dev   then   BASE_URL=http://localhost:3012 node src/app/_checks/d053-3-no-circle.mjs
import { API, BASE, check, finish, getJson, launch, shot } from "./browser.mjs";

const reset = (stub) => fetch(`${API}/demo/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "stub", ...(stub ? { stub } : {}) }) });
const status = async (method, path) => (await fetch(`${API}${path}`, { method })).status;

const browser = await launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
/** Everything written on the page, and whether any of it, or any test id, names the circle. */
const words = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ").trim();
const namesCircle = async () => /circle|cheer/i.test(await words()) || (await page.locator('[data-testid*="circle"], [data-testid*="cheer"]').count()) > 0;
const press = async (id, times = 1) => {
  for (let i = 0; i < times; i++) await page.getByTestId(id).click();
};

console.log("The circle hidden: the stub's routes");
await reset({ circle: false });
const today = await getJson("/member/today");
check("MemberToday.circle and demo.circlePageUrls are empty", today.circle.length === 0 && today.demo.circlePageUrls.length === 0, JSON.stringify({ circle: today.circle, demo: today.demo }));
check("the circle's page route and the invitation answer 404", (await status("GET", "/circle/stub-circle-1")) === 404 && (await status("POST", "/member/circle/invite")) === 404);

console.log("\nThe /demo page");
await page.goto(`${BASE}/demo`);
await page.getByTestId("demo-key").fill("stub");
await page.getByTestId("demo-key").press("Enter");
await page.getByTestId("open-member").waitFor();
check("no circle card and no circle link", (await page.getByTestId("demo-circle").count()) === 0 && (await page.locator('a[href*="/circle/"]').count()) === 0 && !(await namesCircle()), await words());
check("the member, the reviewer and the reset are still offered", (await page.getByTestId("open-member").count()) === 1 && (await page.getByTestId("open-reviewer").count()) === 1 && (await page.getByTestId("demo-reset-button").count()) === 1);
await page.screenshot({ path: shot("d053-3-no-circle-demo.png"), fullPage: true });

console.log("\nThe slot screen (D-056, D-230: nothing to accept)");
await page.goto(`${BASE}/?scorer=standin`);
await page.getByTestId("start-now").waitFor();
check("no mirrored phone, nothing about the circle", (await page.getByTestId("mirrored-phone").count()) === 0 && (await page.locator("iframe").count()) === 0 && !(await namesCircle()));
const buttons = await page.getByTestId("slot-card").locator("button").evaluateAll((bs) => bs.map((b) => ({ id: b.dataset.testid, text: b.textContent.trim(), background: getComputedStyle(b).backgroundColor, top: Math.round(b.getBoundingClientRect().top) })));
// Since D-059 (D-232): "Where this came from" is a summary, "Pick another time" a link to /calendar.
check("the slot card has no 'Accept this slot' and no 'Skip this slot' (D-057): its one button is 'Start now', beside the link 'Pick another time'", JSON.stringify(buttons.map((b) => b.text)) === JSON.stringify(["Start now"]) && /^\/calendar(\?|$)/.test(await page.getByTestId("pick-another-time").getAttribute("href")) && (await page.getByTestId("accept-slot").count()) === 0 && (await page.getByTestId("skip-slot").count()) === 0, buttons.map((b) => b.text).join(" | "));
check("'Start now' is the primary button (the accent colour)", buttons[0].background === "rgb(43, 106, 76)", JSON.stringify(buttons));
const cardStart = (await page.getByTestId("slot-card").innerText()).replace(/\s+/g, " ").trim();
check("the rest of the card stays: its label, the link, no missed slot (D-066); Tufi's sentence opens the page", cardStart.startsWith("RECOMMENDED SLOT") && !/missed/i.test(cardStart) && cardStart.endsWith("Pick another time Start now Where this came from") && (await page.getByTestId("slot-sentence").innerText()).startsWith("Your neck and shoulders are tight again, Jessica."), cardStart);
check("no suggestion to ask the circle, no list, no 'Start without them', no start card yet", (await page.getByTestId("circle-suggestion").count()) + (await page.getByTestId("circle-card").count()) + (await page.getByTestId("invite-yes").count()) + (await page.getByTestId("start-without").count()) + (await page.getByTestId("start-card").count()) === 0);
check("nothing on the screen names the circle", !(await namesCircle()), await words());
check("the week is still read: Today shows the calendar's tiles (the grid is on /calendar)", (await page.getByTestId("looked-free").count()) === 1);
await page.screenshot({ path: shot("d053-3-no-circle-slot.png"), fullPage: true });

console.log("\nThe session");
const posts = [];
page.on("request", (r) => r.method() === "POST" && posts.push(r.url().replace(`${BASE}/stub-api`, "")));
await page.getByTestId("start-now").click();
await page.getByTestId("standin-panel").waitFor();
check("'Start now' started the session from the proposed slot, with no acceptance sent", page.url().endsWith("/session?scorer=standin") && (await getJson("/member/today")).day.state === "session_active" && posts.includes("/member/session/start") && !posts.includes("/member/slot/accept"), posts.join(", "));
await press("standin-good-rep", 3);
check("no cheer area, no phone frame, nothing about the circle", (await page.getByTestId("cheer").count()) === 0 && (await page.getByTestId("mirrored-phone").count()) === 0 && !(await namesCircle()), await words());
await page.screenshot({ path: shot("d053-3-no-circle-session.png"), fullPage: true });
await press("standin-good-rep", 3);
await page.getByText("Exercise 2 of 3").waitFor();
await press("standin-good-rep", 6);
await page.getByText("Exercise 3 of 3").waitFor();
await press("standin-good-rep", 6);

console.log("\nThe scorecard");
await page.waitForURL((url) => url.pathname.startsWith("/scorecard"));
await page.getByTestId("berries-total").waitFor();
const card = await getJson("/member/scorecard");
const shown = await page.getByTestId("berries-total").innerText();
const lines = (await page.getByTestId("berries-breakdown").locator("li").allInnerTexts()).map((t) => t.replace(/\s+/g, " ").trim());
check("the server's answer: nobody joined, no boost", card.today.circleJoined === false && card.today.berries.boost === 0, JSON.stringify(card.today.berries));
check("the berries shown are the server's total", shown.startsWith(String(card.today.berries.total)), `${shown.replace(/\s+/g, " ")} / server ${card.today.berries.total}`);
check("the breakdown has four lines, none about the circle or a boost", lines.length === 4 && (await page.getByTestId("berries-boost").count()) === 0, lines.join(" | "));
check("nothing on the scorecard names the circle", !(await namesCircle()), await words());
await page.screenshot({ path: shot("d053-3-no-circle-scorecard.png"), fullPage: true });

console.log("\nThe circle's own page is still there (the fake answers its route 404, so it is empty)");
const phone = await (await browser.newContext({ viewport: { width: 390, height: 844 } })).newPage();
const answer = await phone.goto(`${BASE}/circle/stub-circle-1`);
await phone.waitForTimeout(1500);
check("the page loads and shows nothing", answer.status() === 200 && (await phone.locator("body").innerText()).trim() === "", JSON.stringify((await phone.locator("body").innerText()).trim()));

console.log("\nThe accepted state reached another way (the acceptance sent to the route, not from the screen): the start card of D-224");
await reset({ circle: false });
await fetch(`${API}/member/today`);
await fetch(`${API}/member/slot/accept`, { method: "POST" });
await page.goto(`${BASE}/?scorer=standin`);
await page.getByTestId("start-session").waitFor();
check("the day is circle_suggested and the screen offers 'Start the session', with nothing about the circle", (await getJson("/member/today")).day.state === "circle_suggested" && (await page.getByTestId("start-session").innerText()) === "Start the session" && (await page.getByTestId("start-now").count()) === 0 && !(await namesCircle()));

console.log("\nWith the circle (a plain reset): as before");
await reset();
await page.goto(`${BASE}/?scorer=standin`);
await page.getByTestId("accept-slot").waitFor();
check("the mirrored phone is back", (await page.getByTestId("mirrored-phone").count()) === 1);
await page.getByTestId("accept-slot").click();
await page.getByTestId("invite-yes").waitFor();
check("the accepted slot suggests the circle, with three people and both buttons", (await page.getByTestId("circle-suggestion").innerText()).includes("Shall I ask your circle to join you for ten minutes?") && (await page.getByTestId("circle-list").locator("li").count()) === 3 && (await page.getByTestId("start-without").count()) === 1);
check("no start card of the hidden circle", (await page.getByTestId("start-card").count()) === 0 && (await page.getByTestId("start-session").count()) === 0);
await page.goto(`${BASE}/demo`);
await page.getByTestId("demo-circle").waitFor();
check("the /demo page has the circle card with three links", (await page.locator('[data-testid^="circle-link-"]').count()) === 3);

await reset();
await browser.close();
finish();
