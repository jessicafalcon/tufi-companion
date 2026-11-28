// Task 2.2, done when: tapping yes sends the invitation (POST .../member/circle/invite).
import { API, BASE, check, finish, getJson, launch, reset, shot } from "./browser.mjs";

await reset();
const browser = await launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
const posts = [];
page.on("response", (r) => {
  if (r.request().method() === "POST") posts.push(`${r.request().method()} ${r.url().replace(BASE, "")} ${r.status()}`);
});

await page.goto(`${BASE}/`);
await page.getByTestId("accept-slot").waitFor();
check("history card is labelled sample data", (await page.getByTestId("history-card").innerText()).includes("sample data"));
// D-066, D-245: the missed 10:00 slot is no longer shown to the member.
check("no missed slot is listed", (await page.getByTestId("skipped-slots").count()) === 0 && !/missed/i.test(await page.locator("main").innerText()));
check("Tufi's sentence is shown", (await page.getByTestId("slot-sentence").innerText()).includes("Now it is a good moment!"));
check("routine status", (await page.getByTestId("routine-status").innerText()).startsWith("Validated by Alan's medical team"));
check("no circle card before the slot is accepted", (await page.getByTestId("circle-card").count()) === 0);
await page.screenshot({ path: shot("2.2-1-slot-proposed.png"), fullPage: true });

await page.getByTestId("accept-slot").click();
await page.getByTestId("invite-yes").waitFor();
check("after accepting, Tufi suggests the circle", (await page.getByTestId("circle-suggestion").innerText()).includes("ask your circle"));
check("nothing has reached the circle yet", (await getJson("/circle/stub-circle-1")).invitation === "none");
await page.screenshot({ path: shot("2.2-2-circle-suggested.png"), fullPage: true });

await page.getByTestId("invite-yes").click();
await page.getByTestId("start-session").waitFor();
check("the yes tap sent POST /member/circle/invite, answered 200", posts.includes("POST /stub-api/member/circle/invite 200"), posts.join(", "));
const views = await Promise.all(["1", "2", "3"].map((n) => getJson(`/circle/stub-circle-${n}`)));
check("all three circle members are now invited", views.every((v) => v.invitation === "invited"), views.map((v) => v.invitation).join(", "));
check("the member's screen lists three people as asked, waiting", (await page.getByText("asked, waiting").count()) === 3);
await page.screenshot({ path: shot("2.2-3-circle-invited.png"), fullPage: true });
void API;

await browser.close();
finish();
