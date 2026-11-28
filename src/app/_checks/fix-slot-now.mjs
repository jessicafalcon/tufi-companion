// The slot screen writes a proposed slot's clock times only while its start is still to come (D-123).
// Since D-059 (D-232) the times are the recommended-slot card's big "16:05 – 16:15", and a "now" slot reads "Now".
// The fake proposes a slot that starts in the current minute. The browser's clock is set by Playwright:
// first at the real time (the slot is now), then three seconds before the slot's start, and left to run.
import { BASE, check, finish, getJson, launch, reset, shot } from "./browser.mjs";

await reset();
const slot = (await getJson("/member/today")).day.proposedSlot;
const browser = await launch();

// 1. The real clock: the slot started at the top of this minute.
{
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 1100 } })).newPage();
  await page.goto(`${BASE}/`);
  await page.getByTestId("accept-slot").waitFor();
  await page.waitForTimeout(1500);
  check("a slot that is now: no clock times, the card reads 'Now'", (await page.getByTestId("proposed-slot").count()) === 0 && (await page.getByTestId("slot-now").textContent()) === "Now");
  check("Tufi's sentence says now is a good moment (D-066)", (await page.getByTestId("slot-sentence").textContent()).includes("Now it is a good moment! Let's start. You are available"));
  check("both buttons are there", (await page.getByTestId("accept-slot").isEnabled()) && (await page.getByTestId("skip-slot").isEnabled()));
  await page.screenshot({ path: shot("fix-slot-now-1-now.png"), fullPage: true });
  await page.context().close();
}

// 2. A clock three seconds before the slot's start: the times show, then go when the start passes.
{
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 1100 } })).newPage();
  await page.clock.install({ time: new Date(Date.parse(slot.start) - 3000) });
  await page.goto(`${BASE}/`);
  await page.getByTestId("proposed-slot").waitFor({ timeout: 2500 });
  const text = await page.getByTestId("proposed-slot").textContent();
  check("a slot that starts later: its clock times are written", /^\d\d:\d\d – \d\d:\d\d$/.test(text) && (await page.getByTestId("slot-now").count()) === 0, text);
  await page.screenshot({ path: shot("fix-slot-now-2-later.png"), fullPage: true });
  const started = Date.now();
  await page.getByTestId("proposed-slot").waitFor({ state: "detached", timeout: 8000 });
  check("the times go when the clock passes the slot's start, with the screen open, and 'Now' takes their place", (await page.getByTestId("slot-now").textContent()) === "Now", `${Date.now() - started} ms after they were seen`);
  check("both buttons are still there", (await page.getByTestId("accept-slot").isEnabled()) && (await page.getByTestId("skip-slot").isEnabled()));
  await page.screenshot({ path: shot("fix-slot-now-3-passed.png"), fullPage: true });
}

await browser.close();
finish();
