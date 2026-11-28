// Task 2.5, done when: a finished session appears without a reload.
// A second laptop window sits on /scorecard the whole time and is never reloaded.
import { devices } from "@playwright/test";
import { BASE, check, finish, launch, reset, shot } from "./browser.mjs";

await reset();
const browser = await launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
const laptop = await context.newPage();
const watcher = await context.newPage();
const phone = await (await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage();
const text = async (page, testId) => (await page.getByTestId(testId).innerText()).replace(/\s+/g, " ").trim();

await watcher.goto(`${BASE}/scorecard`);
await watcher.getByTestId("no-session").waitFor();
await watcher.evaluate(() => (window.__loadedOnce = true)); // Lost if the page is ever reloaded.
check("before the session the scorecard has no numbers for today", (await text(watcher, "today-card")) === "Today No session yet today.");
check("each earlier day is labelled sample data", (await watcher.getByTestId("earlier-days").getByText("sample data").count()) === 3, await text(watcher, "earlier-days"));
check("no physician card before a session", (await watcher.getByTestId("physician-log-card").count()) === 0);
await watcher.screenshot({ path: shot("2.5-1-before.png"), fullPage: true });

// The session: 21 reps, 18 that met the form (three redone), with one circle member joined: 90, then 99.
await laptop.goto(`${BASE}/?scorer=standin`);
await phone.goto(`${BASE}/circle/stub-circle-1`);
await laptop.getByTestId("accept-slot").click();
await laptop.getByTestId("invite-yes").click();
await phone.getByTestId("circle-invitation").click();
await laptop.getByTestId("with-you").waitFor();
await laptop.getByTestId("start-session").click();
for (const [exercise, shrugs] of [[1, 1], [2, 2], [3, 0]]) {
  await laptop.getByText(`Exercise ${exercise} of 3`).waitFor();
  // Each rep with a shrug is redone: the set ends by itself at six that met the form (D-051, D-218; berries-2).
  for (let i = 0; i < shrugs + 6; i++) await laptop.getByTestId(i < shrugs ? "standin-shrug-rep" : "standin-good-rep").click();
}

const finishedAt = Date.now();
await watcher.getByTestId("today-totals").waitFor({ timeout: 5000 });
console.log(`the finished session was on the watching scorecard ${Date.now() - finishedAt} ms after the last rep (driver time)`);
check("the watching window was never reloaded", (await watcher.evaluate(() => window.__loadedOnce)) === true);
check("per exercise: reps detected, met the form, target", (await text(watcher, "today-totals")) === "Exercise Detected Met the form Target Lateral raise with a band 7 6 6 Band pull-apart 8 6 6 Side tilt, ear towards shoulder 6 6 6", await text(watcher, "today-totals"));
check("berries: 99 with the circle's boost of 9", (await text(watcher, "berries-total")) === "99" && (await text(watcher, "berries-boost")) === "+9", await text(watcher, "berries-card"));
check("the physician card reads ready", (await text(watcher, "physician-log-state")) === "Log for a physician: ready");
check("earlier days are still labelled sample data", (await watcher.getByTestId("earlier-days").getByText("sample data").count()) === 3);
await watcher.screenshot({ path: shot("2.5-2-after.png"), fullPage: true });

await laptop.waitForURL((url) => url.pathname === "/scorecard"); // with or without the scorer query, kept since 9202f69
await laptop.getByTestId("today-totals").waitFor();
check("the session screen went on to the scorecard by itself", (await text(laptop, "berries-total")) === "99");
const mirror = laptop.frameLocator('[data-testid="mirrored-phone"]');
await mirror.getByTestId("circle-showed-up").waitFor({ timeout: 5000 });
check("the mirrored phone shows only the fixed text", (await mirror.locator("body").innerText()).trim() === "Jessica showed up today.");
await laptop.screenshot({ path: shot("2.5-3-after-with-phone.png"), fullPage: true });

await reset();
await browser.close();
finish();
