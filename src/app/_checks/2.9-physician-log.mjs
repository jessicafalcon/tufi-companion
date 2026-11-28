// Task 2.9, done when: the page shows today's and earlier days' numbers, tapping send writes an event,
// and nothing is shared before the tap.
import { API, BASE, check, finish, getJson, launch, reset, shot } from "./browser.mjs";

await reset();
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1200 } })).newPage();
const sends = [];
page.on("request", (r) => r.url().includes("/physician-log/send") && sends.push(r.method()));
const text = async (testId) => (await page.getByTestId(testId).innerText()).replace(/\s+/g, " ").trim();
const today = (await getJson("/member/today")).day.proposedSlot.start.slice(0, 10);
const sentEvents = async () => (await getJson("/member/provenance?subject=berries"), (await getJson("/member/scorecard")).physicianLogSentAt);

// A session: 18 reps, 15 within the form.
await page.goto(`${BASE}/?scorer=standin`);
await page.getByTestId("accept-slot").click();
await page.getByTestId("start-without").click();
for (const [exercise, shrugs] of [[1, 1], [2, 2], [3, 0]]) {
  await page.getByText(`Exercise ${exercise} of 3`).waitFor();
  for (let i = 0; i < 6; i++) await page.getByTestId(i < shrugs ? "standin-shrug-rep" : "standin-good-rep").click();
  // A rep with a shrug is not counted, so a set with one does not end by itself: "Finish set" sends the six (D-051, D-218).
  if (shrugs > 0) await page.getByTestId("finish-set").click();
}
await page.waitForURL((url) => url.pathname === "/scorecard"); // with or without the scorer query, kept since 9202f69
await page.getByTestId("physician-log-card").waitFor();
check("the scorecard's card reads ready, with a send button and 'not sent'", (await text("physician-log-state")) === "Log for a physician: ready" && (await page.getByTestId("physician-log-send").count()) === 1 && (await text("physician-log-not-sent")) === "Not sent. Nothing is shared until you tap send.");
await page.screenshot({ path: shot("2.9-1-ready-card.png"), fullPage: true });

await page.getByTestId("physician-log-open").click();
await page.waitForURL((url) => url.pathname === "/physician-log"); // with or without the scorer query, kept since 9202f69
await page.getByTestId(`log-day-${today}-table`).waitFor();
// Since D-059 (D-234): the serif line is the page's intro; the table's columns, "—" for none, the days newest first.
check("the page says what it is", (await text("physician-log-intro")) === "What was measured, day by day. It says nothing about a cause.");
check("today's numbers, per exercise, with what was outside the form", (await text(`log-day-${today}-table`)) === "Exercise Detected Met the form Target Outside the form Lateral raise with a band 6 5 6 shrug: 1 rep, 0.10 past the threshold on average Band pull-apart 6 4 6 shrug: 2 reps, 0.10 past the threshold on average Side tilt, ear towards shoulder 6 6 6 —", await text(`log-day-${today}-table`));
const dayCards = await page.locator('section[data-testid^="log-day-"]').evaluateAll((cards) => cards.map((c) => c.innerText.replace(/\s+/g, " ").slice(0, 60)));
check("today first, labelled measured, then three earlier days, each labelled sample data", dayCards.length === 4 && dayCards[0].startsWith("Today") && dayCards[0].includes("measured") && dayCards.slice(1).every((c) => c.includes("sample data")), JSON.stringify(dayCards));
check("an earlier day's numbers are shown, and a missed day reads No session", (await page.locator("main").innerText()).replace(/\s+/g, " ").includes("Lateral raise with a band 6 4 6 shrug: 2 reps, 0.08 past the threshold on average") && dayCards[2].includes("No session."));
check("the routine's review status is on the page, with its time", /^Validated by Alan's medical team, \d\d:\d\d$/.test(await text("log-routine-status")), await text("log-routine-status"));
check("nothing was shared before the tap: no send request, and the server holds no send", sends.length === 0 && (await sentEvents()) === null, `${sends.length} send requests`);
await page.screenshot({ path: shot("2.9-2-log-page.png"), fullPage: true });

await page.getByTestId("physician-log-send").click();
await page.getByTestId("physician-log-sent").waitFor({ timeout: 4000 });
const sentAt = (await getJson("/member/scorecard")).physicianLogSentAt;
check("tapping send made one POST /member/physician-log/send, and the server recorded it", sends.length === 1 && sends[0] === "POST" && typeof sentAt === "string", `physicianLogSentAt ${sentAt}`);
check("the page reads sent, to a simulated recipient, and the button is gone", /^Sent at \d\d:\d\d to a simulated recipient\. Nothing left the app\.$/.test(await text("physician-log-sent")) && (await page.getByTestId("physician-log-send").count()) === 0, await text("physician-log-sent"));
await page.screenshot({ path: shot("2.9-3-sent.png"), fullPage: true });

await page.getByTestId("log-back").click();
await page.getByTestId("physician-log-state").waitFor();
check("the scorecard's card reads sent as well", (await text("physician-log-state")) === "Log for a physician: sent" && (await page.getByTestId("physician-log-send").count()) === 0);
void API;

await reset();
await browser.close();
finish();
