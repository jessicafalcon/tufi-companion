// D-054, D-226: the /demo page's button "Send the nudge" posts the key the page holds to /demo/nudge,
// then shows the message and one line saying where it went; after a 404 the button is not offered again.
// STUB: runs against the fake only, whose reset takes stub: { nudge: "page" | "whatsapp" | "whatsapp_failed" }.
// The fake sends nothing anywhere.
//   NEXT_PUBLIC_API_BASE=/stub-api PORT=3012 npm run dev   then   BASE_URL=http://localhost:3012 node src/app/_checks/d054-2-nudge-button.mjs
import { API, BASE, check, finish, getJson, launch, parisToday, shot } from "./browser.mjs";

const reset = (stub) => fetch(`${API}/demo/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "stub", ...(stub ? { stub } : {}) }) });
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 1100 } })).newPage();
const posts = [];
page.on("request", (r) => r.url().includes("/demo/nudge") && posts.push(`${r.method()} ${r.url().replace(BASE, "")} ${r.postData() ?? ""}`));
const card = page.getByTestId("demo-nudge");
const cardWords = async () => (await card.innerText()).replace(/\s+/g, " ").trim();
const openDemo = async () => {
  await page.goto(`${BASE}/demo`);
  // The key is asked once per tab: on a later visit the page goes straight to the links.
  await page.locator('[data-testid="demo-key"], [data-testid="open-member"]').first().waitFor();
  if (!(await page.getByTestId("open-member").count())) {
    await page.getByTestId("demo-key").fill("stub");
    await page.getByTestId("demo-key").press("Enter");
  }
  await page.getByTestId("demo-nudge-button").waitFor();
};
const AT_16 = parisToday("16:00");

console.log("The nudge shown in the app only (the fake's driver 'page'), with the energy pick at 16:00");
await reset({ nudge: "page", slotPick: "energy", at: AT_16 });
await openDemo();
check("before the button is used the card has the button and nothing else", (await cardWords()) === "The nudge Send the nudge", await cardWords());
check("nothing was sent on opening the page", posts.length === 0);
await page.getByTestId("demo-nudge-button").click();
await page.getByTestId("demo-nudge-where").waitFor();
check("one POST to /demo/nudge with the key the page holds", posts.length === 1 && posts[0] === 'POST /stub-api/demo/nudge {"key":"stub"}', posts.join(" ; "));
const text = await page.getByTestId("demo-nudge-text").innerText();
check("the message is shown as the server returned it", text === "Tufi: you're free and with energy right now. Ten minutes? https://tufi.example", text);
check("one line says where it went: 'Shown in the app only'", (await page.getByTestId("demo-nudge-where").innerText()) === "Shown in the app only");
check("the card shows nothing else, and the button stays", (await cardWords()) === `The nudge Send the nudge ${text} Shown in the app only`, await cardWords());
const today = await getJson("/member/today");
check("the member's day carries the same nudge", today.nudge?.text === text && today.nudge.channel === "page" && today.nudge.delivered === true, JSON.stringify(today.nudge));
await page.screenshot({ path: shot("d054-2-nudge-page.png"), fullPage: true });

console.log("\nSent by WhatsApp (the fake only says so: it sends nothing)");
await reset({ nudge: "whatsapp", at: AT_16 });
await openDemo();
await page.getByTestId("demo-nudge-button").click();
await page.getByTestId("demo-nudge-where").waitFor();
check("'Sent by WhatsApp', and without the energy pick the text leaves out 'and with energy'", (await page.getByTestId("demo-nudge-where").innerText()) === "Sent by WhatsApp" && (await page.getByTestId("demo-nudge-text").innerText()) === "Tufi: you're free right now. Ten minutes? https://tufi.example", await cardWords());
await page.screenshot({ path: shot("d054-2-nudge-whatsapp.png"), fullPage: true });

console.log("\nWhatsApp did not take it");
await reset({ nudge: "whatsapp_failed", at: AT_16 });
await openDemo();
await page.getByTestId("demo-nudge-button").click();
await page.getByTestId("demo-nudge-where").waitFor();
check("'WhatsApp did not take it. Shown in the app only.'", (await page.getByTestId("demo-nudge-where").innerText()) === "WhatsApp did not take it. Shown in the app only.", await cardWords());
await page.screenshot({ path: shot("d054-2-nudge-failed.png"), fullPage: true });

console.log("\nThe nudge switched off (a plain reset: the route answers 404)");
await reset();
await openDemo();
const before = posts.length;
await page.getByTestId("demo-nudge-button").click();
await page.getByTestId("demo-nudge-off").waitFor();
check("the page says 'The nudge is switched off.' and the button is gone", (await cardWords()) === "The nudge The nudge is switched off." && (await page.getByTestId("demo-nudge-button").count()) === 0, await cardWords());
check("one request was sent, and none can be sent again", posts.length === before + 1);
check("the rest of the page still works: the member, the reviewer and the reset are offered", (await page.getByTestId("open-member").isEnabled()) && (await page.getByTestId("open-reviewer").isEnabled()) && (await page.getByTestId("demo-reset-button").isEnabled()));
await page.screenshot({ path: shot("d054-2-nudge-off.png"), fullPage: true });

await reset();
await browser.close();
finish();
