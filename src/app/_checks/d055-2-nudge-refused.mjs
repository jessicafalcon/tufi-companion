// D-055, D-229: when POST /demo/nudge answers 409 with the code not_free_now, the /demo page's nudge card
// says "Not sent: [first name] is not free right now." and the button stays; other answers are as before.
// STUB: runs against the fake only; stub: { nudge: "page", busyNow: true } makes its slot later than now.
//   NEXT_PUBLIC_API_BASE=/stub-api PORT=3012 npm run dev   then   BASE_URL=http://localhost:3012 node src/app/_checks/d055-2-nudge-refused.mjs
import { API, BASE, check, finish, getJson, launch, parisToday, shot } from "./browser.mjs";

const reset = (stub) => fetch(`${API}/demo/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "stub", ...(stub ? { stub } : {}) }) });
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 1100 } })).newPage();
const answers = [];
page.on("response", async (r) => r.url().includes("/demo/nudge") && answers.push(`${r.status()} ${await r.text().catch(() => "")}`));
const cardWords = async () => (await page.getByTestId("demo-nudge").innerText()).replace(/\s+/g, " ").trim();
const openDemo = async () => {
  await page.goto(`${BASE}/demo`);
  await page.locator('[data-testid="demo-key"], [data-testid="open-member"]').first().waitFor();
  if (!(await page.getByTestId("open-member").count())) {
    await page.getByTestId("demo-key").fill("stub");
    await page.getByTestId("demo-key").press("Enter");
  }
  await page.getByTestId("demo-nudge-button").waitFor();
};
const AT_16 = parisToday("16:00");

console.log("The member is not free now (the fake busy around 16:00, its slot at 16:45)");
await reset({ nudge: "page", busyNow: true, at: AT_16 });
await openDemo();
await page.getByTestId("demo-nudge-button").click();
await page.getByTestId("demo-nudge-not-free").waitFor();
check("the route answered 409 with the code not_free_now", answers.length === 1 && answers[0].startsWith("409 ") && JSON.parse(answers[0].slice(4)).error.code === "not_free_now", answers.join(" ; "));
check("the card says 'Not sent: Jessica is not free right now.'", (await page.getByTestId("demo-nudge-not-free").innerText()) === "Not sent: Jessica is not free right now.", await cardWords());
check("the card shows nothing else, and the button stays and can be pressed", (await cardWords()) === "The nudge Send the nudge Not sent: Jessica is not free right now." && (await page.getByTestId("demo-nudge-button").isEnabled()), await cardWords());
check("nothing was sent: the member's day carries no nudge", (await getJson("/member/today")).nudge === null);
await page.screenshot({ path: shot("d055-2-nudge-refused.png"), fullPage: true });
await page.getByTestId("demo-nudge-button").click();
await page.waitForFunction(() => true);
await page.waitForTimeout(500);
check("pressed again: a second request, the same line", answers.length === 2 && (await cardWords()) === "The nudge Send the nudge Not sent: Jessica is not free right now.", `${answers.length} answers`);

console.log("\nThe member is free now (no busy time): sent as before");
await reset({ nudge: "page", at: AT_16 });
await openDemo();
await page.getByTestId("demo-nudge-button").click();
await page.getByTestId("demo-nudge-where").waitFor();
check("the message and 'Shown in the app only', and no refusal line", (await cardWords()) === "The nudge Send the nudge Tufi: you're free right now. Ten minutes? https://tufi.example Shown in the app only", await cardWords());

await reset();
await browser.close();
finish();
