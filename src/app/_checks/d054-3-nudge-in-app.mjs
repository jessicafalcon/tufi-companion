// D-054, D-227: when MemberToday.nudge is an object, the member's slot screen shows it at the top as a
// small message with its time; when it is null or absent, nothing is drawn.
// STUB: runs against the fake only (reset with stub: { nudge: "page" }); the nudge is sent through the fake's POST /demo/nudge.
//   NEXT_PUBLIC_API_BASE=/stub-api PORT=3012 npm run dev   then   BASE_URL=http://localhost:3012 node src/app/_checks/d054-3-nudge-in-app.mjs
import { API, BASE, check, finish, getJson, launch, parisToday, resetAt, shot } from "./browser.mjs";

const post = (path, body) => fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const TEXT = "Tufi: you're free and with energy right now. Ten minutes? https://tufi.example"; // the everyday text (D-066)

console.log("The nudge switched on, not sent yet (the fake's clock at 16:00, the energy pick)");
await resetAt(page, parisToday("16:00"), { nudge: "page", slotPick: "energy" });
await page.goto(`${BASE}/?scorer=standin`);
await page.getByTestId("accept-slot").waitFor();
check("the day's nudge is null and nothing is drawn", (await getJson("/member/today")).nudge === null && (await page.getByTestId("nudge").count()) === 0);
await page.screenshot({ path: shot("d054-3-nudge-none.png") });

console.log("\nThe nudge sent (as the /demo page's button does)");
const answer = await (await post("/demo/nudge", { key: "stub" })).json();
await page.getByTestId("nudge").waitFor({ timeout: 5000 });
check("it appears on the open screen without a reload", true, `the route answered ${JSON.stringify({ channel: answer.channel, delivered: answer.delivered })}`);
const shown = await page.evaluate(() => {
  const box = document.querySelector('[data-testid="nudge"]');
  const b = box.getBoundingClientRect();
  const first = document.querySelector("main [data-testid]");
  return { text: box.querySelector("p").textContent, time: box.querySelector('[data-testid="nudge-time"]').textContent, top: Math.round(b.top), width: Math.round(b.width), height: Math.round(b.height), fontSize: getComputedStyle(box).fontSize, historyTop: Math.round(document.querySelector('[data-testid="history-card"]').getBoundingClientRect().top), cardWidth: Math.round(document.querySelector('[data-testid="history-card"]').getBoundingClientRect().width), links: box.querySelectorAll("a").length, firstTestId: first?.dataset.testid };
});
check("the text is the server's, as given, with no clickable link", shown.text === TEXT && shown.text === answer.text && shown.links === 0, shown.text);
check("with its time, the fake's 16:00", shown.time === "16:00", shown.time);
check("at the top of the screen, above 'From your Mo history'", shown.top < shown.historyTop, JSON.stringify({ top: shown.top, historyTop: shown.historyTop }));
check("small and narrow, like a phone notification: 14 px text, at most 448 px wide, narrower than the cards", shown.fontSize === "14px" && shown.width <= 448 && shown.width < shown.cardWidth, JSON.stringify({ fontSize: shown.fontSize, width: shown.width, height: shown.height, cardWidth: shown.cardWidth }));
const body = (await page.locator("main").innerText()).replace(/\s+/g, " ");
check("the screen adds no word about the channel", !/WhatsApp|Shown in the app/.test(body));
check("at 1440 by 900 it is in the first screenful, with the slot's buttons", shown.top < 900 && (await page.getByTestId("accept-slot").evaluate((b) => b.getBoundingClientRect().bottom)) < 900);
await page.screenshot({ path: shot("d054-3-nudge-shown.png") });

await page.getByTestId("accept-slot").click();
await page.getByTestId("accepted-slot").waitFor();
check("it stays after the slot is accepted", (await page.getByTestId("nudge").count()) === 1);

console.log("\nThe nudge switched off (no stub option): the field is absent");
await resetAt(page, parisToday("16:00"));
await page.goto(`${BASE}/?scorer=standin`);
await page.getByTestId("accept-slot").waitFor();
check("the day has no nudge field and nothing is drawn", !("nudge" in (await getJson("/member/today"))) && (await page.getByTestId("nudge").count()) === 0);

await post("/demo/reset", { key: "stub" });
await browser.close();
finish();
