// The demo test (task 2.6): the five beats of docs/brief.md, in a browser, through the real routes.
// The laptop is Jessica's screen (D-067). The phone is one circle member's page. The camera is replaced by
// the button stand-in, which sends measurements that the real exercise files judge.
import { devices, expect, test, type Page } from "@playwright/test";

const demoKey = process.env.DEMO_KEY ?? "local-demo-key";

type Accounts = { member: { firstName: string }; circle: { firstName: string; url: string }[] };

const press = async (page: Page, testId: string, times = 1) => {
  for (let i = 0; i < times; i++) await page.getByTestId(testId).click();
};
const text = async (page: Page, testId: string) => (await page.getByTestId(testId).innerText()).replace(/\s+/g, " ").trim();

test("the five beats, from a reset database", async ({ browser, request, baseURL }) => {
  // From a clean start.
  const reset = await request.post("/api/demo/reset", { data: { key: demoKey } });
  expect(reset.status(), "the reset route answers").toBe(200);
  const accounts = (await (await request.post("/api/demo/accounts", { data: { key: demoKey } })).json()) as Accounts;
  expect(accounts.circle, "three people are in the circle").toHaveLength(3);
  const joiner = accounts.circle[0];

  const laptop = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  // A phone-sized page in the same browser. The device's own browser type is left out.
  const { defaultBrowserType: _ignored, ...iphone } = devices["iPhone 13"];
  void _ignored;
  const phone = await (await browser.newContext(iphone)).newPage();

  // Signing in: the /demo page asks for the demo key once, then its "open the member's screen" button
  // asks the server for the signed cookie (D-049).
  await laptop.goto("/demo");
  await laptop.getByTestId("demo-key").fill(demoKey);
  await laptop.getByTestId("demo-key-button").click();
  await laptop.getByTestId("open-member").click();
  await laptop.getByTestId("slot-card").waitFor();
  // The button stand-in, whatever SCORER_DEFAULT the app was started with.
  await laptop.goto("/?scorer=standin");
  await laptop.getByTestId("slot-card").waitFor();
  await phone.goto(joiner.url);

  await test.step("Beat 1: the skipped slot", async () => {
    // The Mo history has its own page since D-075.
    await laptop.goto("/history?scorer=standin");
    const history = await text(laptop, "history-card");
    expect(history.toLowerCase()).toContain("neck");
    expect(history.toLowerCase()).toContain("shoulder");
    await laptop.goto("/?scorer=standin");
    await laptop.getByTestId("slot-card").waitFor();
    expect(await text(laptop, "slot-sentence"), "Tufi proposes a slot").not.toBe("");
    expect(await text(laptop, "routine-status")).toContain("Validated by Alan");
    // The seeded 10:00 slot can only be "missed" once it has passed in Paris.
    const parisTime = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date());
    // D-066: the member never sees the missed slot, though the seed still writes it after 10:10.
    await expect(laptop.getByTestId("skipped-slots")).toHaveCount(0);
    expect((await text(laptop, "slot-sentence")).toLowerCase(), "Tufi's sentence never mentions a missed slot (D-066)").not.toContain("missed");
    // The week's calendar (D-051, D-220), on its own page since the restyle (D-059): seven days, today first; busy, available and the suggested slot.
    await laptop.goto("/calendar?scorer=standin");
    await expect(laptop.getByTestId("week-calendar")).toBeVisible();
    const parisDay = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
    const days = laptop.locator('[data-testid^="calendar-day-"]');
    await expect(days).toHaveCount(7);
    expect(await days.first().getAttribute("data-testid"), "today comes first").toBe(`calendar-day-${parisDay}`);
    const today = laptop.getByTestId(`calendar-day-${parisDay}`);
    if (await laptop.getByTestId("calendar-sample").isVisible()) {
      // The fixture calendar, labelled as sample data: today's busy times are the fixture's.
      const busy = await today.getByTestId("calendar-busy").evaluateAll((els) => els.map((e) => e.getAttribute("aria-label")));
      expect(busy, "today's busy times from the fixture").toEqual(["Busy 07:30 to 08:15", "Busy 09:00 to 09:45"]);
    }
    await expect(today.getByTestId("calendar-missed"), "no missed block on the week (D-066)").toHaveCount(0);
    if (parisTime < "22:50") {
      // The slot is "now": one green block today, starting within a minute of the Paris clock.
      await expect(today.getByTestId("calendar-suggested")).toHaveCount(1);
      const label = (await today.getByTestId("calendar-suggested").getAttribute("aria-label")) ?? "";
      const match = /^Suggested slot (\d\d):(\d\d) to (\d\d):(\d\d)$/.exec(label);
      expect(match, `suggested slot label: ${label}`).not.toBeNull();
      const [, sh, sm, eh, em] = (match ?? []).map(Number);
      const [nh, nm] = parisTime.split(":").map(Number);
      expect(Math.abs(sh * 60 + sm - (nh * 60 + nm)), "the suggested slot starts now").toBeLessThanOrEqual(1);
      expect(eh * 60 + em - (sh * 60 + sm), "ten minutes").toBe(10);
      await expect(today.getByTestId("calendar-free").first()).toBeVisible();
    }
    // Back to Today for the slot card (D-059).
    await laptop.goto("/?scorer=standin");
    await laptop.getByTestId("slot-card").waitFor();
    // Before the invitation, the circle member's page says nothing.
    expect((await phone.locator("body").innerText()).trim(), "nothing reaches the circle before the tap").toBe("");
    await laptop.getByTestId("accept-slot").click();
  });

  await test.step("Beat 2: the circle", async () => {
    await laptop.getByTestId("circle-suggestion").waitFor();
    await laptop.getByTestId("invite-yes").click();
    await expect(phone.getByTestId("circle-invitation")).toHaveText("Free for ten minutes with Jessica?");
    await phone.getByTestId("circle-invitation").click();
    await expect(laptop.getByTestId("with-you")).toContainText(joiner.firstName);
  });

  await test.step("Beat 3: the session, together", async () => {
    await laptop.getByTestId("start-session").click();
    await laptop.getByTestId("standin-panel").waitFor();
    await expect(laptop.getByTestId("exercise-card")).toContainText("Lateral raise with a band");

    // Exercise 1: four good reps, one done wrong, then two good. Only reps that met the form are
    // counted, and the set goes on until six of them are done (D-051).
    await press(laptop, "standin-good-rep", 4);
    await expect(laptop.getByTestId("cue")).toHaveCount(0);
    await press(laptop, "standin-shrug-rep");
    await expect(laptop.getByTestId("rep-counter"), "the rep done wrong is not counted").toHaveText("4");
    await expect(laptop.getByTestId("cue"), "one cue, from the exercise file").toHaveText(/Shoulders down/);

    // The cheer from the phone shows during the set.
    await phone.getByTestId("circle-cheer").click();
    await expect(laptop.getByTestId("cheer")).toHaveText(`${joiner.firstName} is cheering you on.`);
    await press(laptop, "standin-good-rep");
    await expect(laptop.getByTestId("rep-counter"), "five good reps do not end the set").toHaveText("5");
    await expect(laptop.getByText("Exercise 1 of 3")).toBeVisible();
    await press(laptop, "standin-good-rep");

    // Exercises 2 and 3: six good reps each.
    await laptop.getByText("Exercise 2 of 3").waitFor();
    await press(laptop, "standin-good-rep", 6);
    await laptop.getByText("Exercise 3 of 3").waitFor();
    await press(laptop, "standin-good-rep", 6);
    await laptop.waitForURL((url) => !url.pathname.startsWith("/session"));
  });

  await test.step("Beat 4: the proof", async () => {
    const totals = await text(laptop, "today-totals");
    // The first exercise: 7 reps detected, 6 met the form (one shrug, redone), against a target of 6.
    expect(totals, "per exercise: detected, met the form, target").toMatch(/7.*6.*6/);
    // The circle member sees that he showed up, and no number.
    await expect(phone.getByTestId("circle-showed-up")).toHaveText("Jessica showed up today.");
    expect((await phone.locator("body").innerText()).trim()).toBe("Jessica showed up today.");
    expect(await phone.locator("body").innerText(), "no digit on the circle member's page").not.toMatch(/\d/);
  });

  await test.step("Beat 5: berries and the close", async () => {
    // berries-3 (D-249): 10 for showing up + 70 (bad reps lower nothing) + 20 for finishing = 100, +10% for the circle = 110,
    // doubled since the session was opened in the app directly and not through Tufi's link = 220.
    await expect(laptop.getByTestId("berries-total")).toContainText("220");
    await expect(laptop.getByText("You opened the app yourself · 2×")).toBeVisible();
    await expect(laptop.getByTestId("earlier-days")).toContainText(/sample data/i);
    await expect(laptop.getByTestId("physician-log-card")).toContainText(/ready/i);
    // The send button is there, and the demo does not tap it.
    await expect(laptop.getByTestId("physician-log-send")).toBeVisible();
    const log = (await (await laptop.request.get(`${baseURL}/api/member/scorecard`)).json()) as { physicianLogSentAt: string | null };
    expect(log.physicianLogSentAt, "nothing is sent before the member taps").toBeNull();
  });

  // Leave the database at the seeded start for whoever runs next.
  expect((await request.post("/api/demo/reset", { data: { key: demoKey } })).status()).toBe(200);
});
