// Task 4.5, the screens' part (D-051, D-220), on /calendar since D-059 (D-232, D-236): the week with busy
// times, free time and the suggested slot in green (no missed slot since D-066), their words inside the
// blocks. Read once when a page opens (Today, for its tiles, and /calendar), never polled; Today reads it
// again after a skip. Today itself draws no grid. Once the session has started, /calendar draws no slot.
//
// Against the fake:
//   NEXT_PUBLIC_API_BASE=/stub-api PORT=3002 npm run dev      then      node src/app/_checks/4.5-week-calendar.mjs
// Against the real routes (it RESETS the database the server uses: never the demo's):
//   DATABASE_URL=... DEMO_RESET_ENABLED=true DEMO_KEY=local-demo-key MODEL_PROVIDER=recorded CALENDAR_DRIVER=fixture PORT=3003 npm run dev
//   then      BASE_URL=http://localhost:3003 REAL_KEY=local-demo-key node src/app/_checks/4.5-week-calendar.mjs
import { BASE, check, finish, launch, shot } from "./browser.mjs";

const REAL = process.env.REAL_KEY ?? null;
const KEY = REAL ?? "stub";
const PREFIX = REAL ? "/api" : "/stub-api";
const TAG = REAL ? "real" : "stub";
const reset = async () => {
  const r = await fetch(`${BASE}${PREFIX}/demo/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: KEY }) });
  if (!r.ok) throw new Error(`reset failed: ${r.status}`);
};
const parisDay = (d = new Date()) => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(d);
const parisTime = (d) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(d);
const minutes = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

console.log(`Against ${BASE}${PREFIX}: ${REAL ? "the real routes" : "the fake"}\n`);
await reset();
const browser = await launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await context.newPage();
const reads = { calendar: 0, today: 0 };
page.on("request", (r) => {
  if (r.method() !== "GET") return;
  if (r.url().includes(`${PREFIX}/member/calendar`)) reads.calendar += 1;
  if (r.url().includes(`${PREFIX}/member/today`)) reads.today += 1;
});

// Sign in through the demo page, as the presenter does.
await page.goto(`${BASE}/demo`);
if (!(await page.getByTestId("open-member").count())) {
  await page.getByTestId("demo-key").fill(KEY);
  await page.getByTestId("demo-key").press("Enter");
}
await page.getByTestId("open-member").click();
await page.waitForURL(`${BASE}/`);
await page.getByTestId("slot-card").waitFor();
await page.waitForTimeout(1500);
// The reads are counted from here: Today opened afresh.
reads.calendar = 0;
reads.today = 0;
await page.goto(`${BASE}/?scorer=standin`);
await page.getByTestId("slot-card").waitFor();
await page.getByTestId("looked-free").waitFor({ timeout: 5000 }).catch(() => {});

console.log("Today");
check("Today draws no week grid", (await page.getByTestId("week-calendar").count()) === 0);
check("Today read the week once when it opened, for its tiles", reads.calendar === 1, JSON.stringify(reads));

console.log("\nWhen /calendar opens");
reads.calendar = 0;
await page.goto(`${BASE}/calendar`);
const card = page.getByTestId("week-calendar");
await card.waitFor();
await page.waitForTimeout(1000);
const today = parisDay();
/** The blocks of one day's column, as "testid: label", in the order drawn. */
const column = (day) =>
  page.getByTestId(`calendar-day-${day}`).evaluate((g) => [...g.querySelectorAll("rect[data-testid]")].map((r) => `${r.dataset.testid}: ${r.getAttribute("aria-label")}`));
const days = await card.evaluate((c) => [...c.querySelectorAll('[data-testid^="calendar-day-"]')].map((g) => g.dataset.testid.replace("calendar-day-", "")));
const headings = await card.evaluate((c) => [...c.querySelectorAll('[data-testid^="calendar-day-"] > text')].map((t) => t.textContent));
check("the page read the week once when it opened", reads.calendar === 1, JSON.stringify(reads));
check("seven columns, today first", days.length === 7 && days[0] === today, days.join(", "));
check("headed 'Today' and its date, then a short weekday and date", headings[0] === `Today ${Number(today.slice(8))}` && headings.slice(1).every((h) => /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun) \d{1,2}$/.test(h)), headings.join(", "));
const first = await column(today);
const busyToday = first.filter((b) => b.startsWith("calendar-busy"));
check("today's busy blocks are the fixture's 07:30 to 08:15 and 09:00 to 09:45", JSON.stringify(busyToday) === JSON.stringify(["calendar-busy: Busy 07:30 to 08:15", "calendar-busy: Busy 09:00 to 09:45"]), busyToday.join(", "));
check("no missed slot is drawn in today's column (D-066)", !first.some((b) => /missed/i.test(b)), first.filter((b) => /missed/i.test(b)).join(", "));
const now = new Date();
const suggested = first.filter((b) => b.startsWith("calendar-suggested"));
const slotStart = suggested[0]?.match(/Suggested slot (\d\d:\d\d) to (\d\d:\d\d)/);
check(
  "one green slot in today's column, drawn from the screen's clock (the 'now' slot)",
  suggested.length === 1 && slotStart && Math.abs(minutes(slotStart[1]) - minutes(parisTime(now))) <= 1 && minutes(slotStart[2]) - minutes(slotStart[1]) === 10,
  `${suggested.join(", ")}; the clock reads ${parisTime(now)}`,
);
const free = first.filter((b) => b.startsWith("calendar-free"));
check("today's free time is drawn and starts no earlier than the read", free.length >= 1 && free.every((b) => minutes(b.match(/Available (\d\d:\d\d)/)[1]) >= minutes(parisTime(now)) - 1), free.join(", "));
check("a free block is visible", await page.getByTestId("calendar-free").first().isVisible());
const legend = (await card.locator("li").allInnerTexts()).map((t) => t.trim()).join(", ");
// "Outside your hours" last since D-242, when a day's hours are shorter than the week's axis (the stub's and slot-2's weekdays).
check("the legend reads Suggested slot, Busy, Free, Outside your hours", legend === "Suggested slot, Busy, Free, Outside your hours", legend);
check("the fixture answered, so the week is labelled sample data", (await page.getByTestId("calendar-sample").innerText()) === "sample data" && (await page.getByTestId("calendar-sample").isVisible()));
const fill = await page.getByTestId("calendar-busy").first().evaluate((r) => getComputedStyle(r).fill);
const white = await page.getByTestId("calendar-free").first().evaluate((r) => getComputedStyle(r).fill);
const green = await page.getByTestId("calendar-suggested").first().evaluate((r) => getComputedStyle(r).fill);
check("busy, free and the suggested slot in the tokens' colours (D-236)", fill === "rgb(214, 209, 200)" && white === "rgb(255, 255, 255)" && green === "rgb(43, 106, 76)", `${fill}, ${white}, ${green}`);
// D-221, D-236: readable from a distance. Sizes in screen pixels.
const sizes = await page.evaluate(() => {
  const box = (sel) => document.querySelector(sel)?.getBoundingClientRect() ?? null;
  const words = [...document.querySelectorAll('[data-inside="suggested"] text')].map((t) => t.textContent);
  // The drawing's units (D-236: at least 26) and screen pixels (D-221: at least 18 from a distance).
  const units = (sel) => document.querySelector(sel)?.height.baseVal.value ?? null;
  return { suggested: box('[data-testid="calendar-suggested"]')?.height, busy: box('[data-testid="calendar-busy"]')?.height, suggestedUnits: units('[data-testid="calendar-suggested"]'), words };
});
const suggestedWords = suggested[0]?.match(/Suggested slot (\d\d:\d\d)/)?.[1];
check("the suggested block is drawn at least 26 units high and 18 px on screen; a busy block keeps its height", sizes.suggestedUnits >= 26 && sizes.suggested >= 18 && sizes.busy < 45, JSON.stringify(sizes));
check("inside the green block: 'Suggested' and its start time", sizes.words.join(" ") === `Suggested ${suggestedWords}`, sizes.words.join(" / "));
const layout = await page.evaluate(() => {
  const grid = document.querySelector('[data-testid="week-calendar"] svg[role="group"]').getBoundingClientRect();
  const phone = document.querySelector('[data-testid="mirrored-phone"]')?.getBoundingClientRect() ?? null;
  return { gridRight: Math.round(grid.right), phoneLeft: phone ? Math.round(phone.left) : null, scrollWidth: document.documentElement.scrollWidth };
});
check("at 1440 by 900 the page has no sideways scroll, and the grid stays left of the mirrored phone", layout.scrollWidth <= 1440 && (layout.phoneLeft === null || layout.gridRight <= layout.phoneLeft), JSON.stringify(layout));
await card.scrollIntoViewIfNeeded();
await page.screenshot({ path: shot(`4.5-${TAG}-1-week.png`) });
await page.screenshot({ path: shot(`4.5-${TAG}-1b-week-full.png`), fullPage: true });

console.log("\nNot polled");
const before = { ...reads };
await page.waitForTimeout(3500);
check("in 3.5 s the day was read again, the week was not", reads.today - before.today >= 2 && reads.calendar === before.calendar && reads.calendar === 1, JSON.stringify(reads));

console.log("\nAfter a skip");
await page.goto(`${BASE}/?scorer=standin`);
await page.getByTestId("skip-slot").waitFor();
await page.waitForTimeout(1500);
reads.calendar = 0;
await page.getByTestId("skip-slot").click();
// The next slot is later than the skipped one; the skipped slots themselves are not listed (D-066).
await page.getByTestId("proposed-slot").waitFor({ timeout: 5000 }).catch(() => {});
await page.waitForTimeout(1500);
check("Today read the week once more after the skip", reads.calendar === 1, JSON.stringify(reads));
await page.goto(`${BASE}/calendar`);
await card.waitFor();
await page.waitForTimeout(1000);
const afterSkip = await column(today);
check("on /calendar: no missed slot, neither the 10:00 nor the one just skipped (D-066)", !afterSkip.some((b) => /missed/i.test(b)), afterSkip.filter((b) => /missed/i.test(b)).join(", "));
const nextSlot = (await page.locator('[data-testid="calendar-suggested"]').getAttribute("aria-label")) ?? "";
check("the next proposed slot is drawn in green", nextSlot.startsWith("Suggested slot "), nextSlot);
await page.screenshot({ path: shot(`4.5-${TAG}-2-after-skip.png`) });

console.log("\nAccepted, the circle asked, then the session");
await page.goto(`${BASE}/?scorer=standin`);
await page.getByTestId("accept-slot").click();
await page.getByTestId("invite-yes").waitFor();
await page.goto(`${BASE}/calendar`);
await card.waitFor();
check("once the slot is accepted, /calendar still draws it", (await page.getByTestId("calendar-suggested").count()) === 1);
await page.goto(`${BASE}/?scorer=standin`);
await page.getByTestId("invite-yes").click();
await page.getByTestId("start-session").waitFor();
await page.goto(`${BASE}/calendar`);
await card.waitFor();
check("while the circle is asked, /calendar still draws it", (await page.getByTestId("calendar-suggested").count()) === 1);
await page.goto(`${BASE}/?scorer=standin`);
await page.getByTestId("start-session").click();
await page.waitForURL((url) => url.pathname.startsWith("/session"));
await page.getByTestId("standin-good-rep").waitFor();
await page.goto(`${BASE}/calendar`);
await card.waitFor();
await page.waitForTimeout(1000);
check("from the start of the session /calendar draws the week with no slot", (await page.getByTestId("calendar-busy").count()) > 0 && (await page.getByTestId("calendar-suggested").count()) === 0);
await page.goto(`${BASE}/?scorer=standin`);
await page.getByTestId("session-active-card").waitFor();
check("and Today draws no week", (await page.getByTestId("week-calendar").count()) === 0);
await page.screenshot({ path: shot(`4.5-${TAG}-3-session-started.png`) });

await reset();
await browser.close();
finish();
