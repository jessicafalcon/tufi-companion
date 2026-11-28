// The demo as it runs on stage (D-053 to D-062): the slot picked by energy from the wearable fixture,
// the circle hidden, the nudge shown in the app only, and the app opening on Today with no /demo step.
//   npm run test:demo:stage
// The server runs with SLOT_PICK=energy WEARABLE_DRIVER=fixture CIRCLE_ENABLED=false NUDGE_DRIVER=page
// MEMBER_OPEN=true (playwright.config.ts). NUDGE_DRIVER=page: nothing ever leaves the app.
// What depends on the clock is checked only when it holds: the missed 10:00 slot after 10:10, the nudge
// only while the slot is "now", "Free and with energy" only when that is the slot's reason.
import { expect, test, type Page } from "@playwright/test";

const demoKey = process.env.DEMO_KEY ?? "local-demo-key";

type Today = {
  day: { state: string; proposedSlot: { start: string; end: string; reason?: "free" | "free_and_energy" } | null; skippedSlots: { start: string }[] };
  circle: unknown[];
  nudge?: { text: string; channel: string; delivered: boolean } | null;
};

const press = async (page: Page, testId: string, times = 1) => {
  for (let i = 0; i < times; i++) await page.getByTestId(testId).click();
};
const parisTime = () => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());

test("the demo's own settings, from a reset database", async ({ browser, request }) => {
  expect((await request.post("/api/demo/reset", { data: { key: demoKey } })).status(), "the reset route answers").toBe(200);

  // Opening the app's link: a browser with no cookie lands on Today, signed in, and never sees /demo (D-062).
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const laptop = await context.newPage();
  const visited: string[] = [];
  laptop.on("framenavigated", (frame) => {
    if (frame === laptop.mainFrame()) visited.push(new URL(frame.url()).pathname);
  });

  await test.step("Opening the link lands on Today", async () => {
    await laptop.goto("/?scorer=standin");
    await laptop.getByTestId("slot-card").waitFor();
    expect(new URL(laptop.url()).pathname).toBe("/");
    expect(visited.filter((p) => p.startsWith("/demo")), "no /demo step").toEqual([]);
    await expect(laptop.getByTestId("nav-today")).toHaveAttribute("aria-current", "page");
  });

  const today = (await (await laptop.request.get("/api/member/today")).json()) as Today;
  const slot = today.day.proposedSlot;
  const slotIsNow = slot !== null && Date.parse(slot.start) <= Date.now();

  await test.step("Beat 1: the missed slot, the history, the routine", async () => {
    // The Mo history has its own page since D-075.
    await laptop.goto("/history?scorer=standin");
    const history = (await laptop.getByTestId("history-card").innerText()).toLowerCase();
    expect(history).toContain("neck");
    expect(history).toContain("shoulder");
    await expect(laptop.getByTestId("history-card")).toContainText(/sample data/i);
    await laptop.goto("/?scorer=standin");
    await laptop.getByTestId("slot-card").waitFor();
    await expect(laptop.getByTestId("routine-status")).toContainText("Validated by Alan");
    // D-066: the seed still writes the missed slot after 10:10, and the member never sees it.
    if (parisTime() > "10:10") expect(today.day.skippedSlots.length, "the missed slot is still in the day's events").toBeGreaterThan(0);
    await expect(laptop.getByTestId("skipped-slots")).toHaveCount(0);
    const sentence = (await laptop.getByTestId("slot-sentence").innerText()).toLowerCase();
    expect(sentence, "Tufi's sentence never mentions a missed slot (D-066)").not.toContain("missed");
    // The circle is hidden (D-053): nothing about it on the member's screen.
    expect(today.circle, "the circle is empty").toEqual([]);
    await expect(laptop.getByTestId("circle-card")).toHaveCount(0);
    await expect(laptop.getByTestId("accept-slot")).toHaveCount(0);
    await expect(laptop.getByTestId("skip-slot")).toHaveCount(0);
  });

  await test.step("Beat 2: the nudge and the slot card", async () => {
    expect(slot, "a slot is proposed").not.toBeNull();
    const nudge = await request.post("/api/demo/nudge", { data: { key: demoKey } });
    if (slotIsNow) {
      expect(nudge.status(), "the nudge is sent while the member is free now").toBe(200);
      const sent = (await nudge.json()) as { channel: string; delivered: boolean; text: string };
      expect(sent.channel, "shown in the app only").toBe("page");
      expect(sent.text, "the everyday nudge, never the missed one (D-066)").not.toContain("slipped");
      // The welcome for a "now" slot (D-066), with "and have energy" only for the energy reason.
      await expect(laptop.getByTestId("slot-sentence")).toContainText(
        slot?.reason === "free_and_energy" ? "Now it is a good moment! Let's start. You are available and have energy!" : "Now it is a good moment! Let's start. You are available!",
      );
      await expect(laptop.getByTestId("nudge")).toContainText(sent.text.split(" [")[0].slice(0, 30));
      await expect(laptop.getByTestId("slot-now")).toHaveText("Now");
    } else {
      expect(nudge.status(), "refused when the member is not free now (D-055)").toBe(409);
      await expect(laptop.getByTestId("proposed-slot")).toBeVisible();
    }
    // The slot's reason (D-053, D-075): the energy tile reads "High" only when the slot touches no low-energy window.
    await expect(laptop.getByTestId("tile-energy")).toContainText(slot?.reason === "free_and_energy" ? "High" : "Low");
    // One button, "Start now" (D-057).
    await expect(laptop.getByTestId("start-now")).toHaveCount(1);
  });

  await test.step("The week: busy, lower energy and the planned nudges", async () => {
    await laptop.getByTestId("nav-calendar").click();
    await laptop.getByTestId("week-calendar").waitFor();
    await expect(laptop.locator('[data-testid^="calendar-day-"]')).toHaveCount(7);
    await expect(laptop.getByTestId("calendar-sample")).toBeVisible();
    expect(await laptop.getByTestId("calendar-low-energy").count(), "lower-energy hours from the wearable fixture").toBeGreaterThan(0);
    expect(await laptop.getByTestId("calendar-planned").count(), "a planned nudge on later days").toBeGreaterThan(0);
    await expect(laptop.getByTestId("calendar-suggested")).toHaveCount(1);
  });

  await test.step("Beat 3: the session, started from the proposed slot", async () => {
    await laptop.goto("/?scorer=standin");
    await laptop.getByTestId("start-now").click();
    await laptop.getByTestId("standin-panel").waitFor();
    await expect(laptop.getByTestId("exercise-card")).toContainText("Lateral raise with a band");
    await press(laptop, "standin-good-rep", 4);
    await press(laptop, "standin-shrug-rep");
    await expect(laptop.getByTestId("rep-counter"), "the rep done wrong is not counted").toHaveText("4");
    await expect(laptop.getByTestId("cue")).toHaveText(/Shoulders down/);
    await press(laptop, "standin-good-rep", 2);
    await laptop.getByText("Exercise 2 of 3").waitFor();
    await press(laptop, "standin-good-rep", 6);
    await laptop.getByText("Exercise 3 of 3").waitFor();
    await press(laptop, "standin-good-rep", 6);
    await laptop.waitForURL((url) => !url.pathname.startsWith("/session"));
  });

  await test.step("Beats 4 and 5: the proof, the berries, the log", async () => {
    await expect(laptop.getByTestId("today-totals")).toContainText(/7.*6.*6/);
    // berries-3 with the circle hidden (D-053, D-249): 10 + 70 + 20 = 100, doubled since the app was opened directly,
    // not through the nudge's link: 200. The circle's line stays hidden.
    await expect(laptop.getByTestId("berries-total")).toContainText("200");
    await expect(laptop.getByText("You opened the app yourself · 2×")).toBeVisible();
    await expect(laptop.getByTestId("berries-boost")).toHaveCount(0);
    await expect(laptop.getByTestId("earlier-days")).toContainText(/sample data/i);
    await expect(laptop.getByTestId("physician-log-card")).toContainText(/ready/i);
    await expect(laptop.getByTestId("physician-log-send")).toBeVisible();
    const card = (await (await laptop.request.get("/api/member/scorecard")).json()) as { physicianLogSentAt: string | null };
    expect(card.physicianLogSentAt, "nothing is sent before the member taps").toBeNull();
  });

  await test.step("The physician log replays the member's own flagged rep (D-061)", async () => {
    const flagged = (await (await laptop.request.get("/api/member/flagged-reps")).json()) as { repId: string }[];
    expect(flagged.length, "the shrug was kept as a trace (opt-in seeded on)").toBeGreaterThan(0);
    await laptop.getByTestId("nav-physician-log").click();
    await expect(laptop.getByTestId(`flagged-rep-${flagged[0].repId}`)).toBeVisible();
  });

  await test.step("Settings: the calendar is connected from here (D-062)", async () => {
    await laptop.getByTestId("nav-settings").click();
    await expect(laptop.getByTestId("connect-google-calendar")).toBeVisible();
    await expect(laptop.getByTestId("settings-wearable")).toContainText(/sample data/i);
  });

  expect(visited.filter((p) => p.startsWith("/demo")), "the member never passed through /demo").toEqual([]);
  await context.close();
  // Leave the database at the seeded start for whoever runs next.
  expect((await request.post("/api/demo/reset", { data: { key: demoKey } })).status()).toBe(200);
});
