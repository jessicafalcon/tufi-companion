// D-053, D-223, D-236: the week grid on /calendar shades each day's low-energy hours in their own colour,
// over the free time and under the busy time, with one more legend entry and no written time; without
// the field the grid and its legend are as before.
// STUB: runs against the fake only, switched by a reset with stub: { slotPick: "energy" }.
//   NEXT_PUBLIC_API_BASE=/stub-api PORT=3012 npm run dev   then   BASE_URL=http://localhost:3012 node src/app/_checks/d053-2-low-energy.mjs
import { API, BASE, check, finish, getJson, launch, parisToday, resetAt, shot } from "./browser.mjs";

const reset = (stub) => fetch(`${API}/demo/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "stub", ...(stub ? { stub } : {}) }) });
const LEGEND = "Lower energy (watch, sample data)";

const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const legend = async () => (await page.getByTestId("week-calendar").locator("li").allInnerTexts()).map((t) => t.trim());

console.log("The stub switched to the energy pick, its clock at 16:00");
await resetAt(page, parisToday("16:00"), { slotPick: "energy" });
await page.goto(`${BASE}/calendar`);
await page.getByTestId("week-calendar").waitFor();
const calendar = await getJson("/member/calendar");
check("every day of the week's answer has lowEnergy intervals", calendar.days.every((d) => d.lowEnergy?.length > 0), calendar.days.map((d) => d.lowEnergy?.length).join(","));
const shaded = page.getByTestId("calendar-low-energy");
check("each interval is drawn", (await shaded.count()) === calendar.days.reduce((n, d) => n + d.lowEnergy.length, 0), `${await shaded.count()} blocks`);
const colours = await page.evaluate(() => {
  const fill = (id) => getComputedStyle(document.querySelector(`[data-testid="${id}"]`)).fill;
  const swatch = [...document.querySelectorAll('[data-testid="week-calendar"] li')].find((li) => li.textContent.startsWith("Lower energy")).querySelector("span");
  return { low: fill("calendar-low-energy"), busy: fill("calendar-busy"), free: fill("calendar-free"), suggested: fill("calendar-suggested"), swatch: getComputedStyle(swatch).backgroundColor };
});
check("in the token's amber, different from busy, available and the suggested slot", colours.low === "rgb(247, 230, 196)" && new Set([colours.low, colours.busy, colours.free, colours.suggested]).size === 4, JSON.stringify(colours));
check("the legend's swatch has the same colour", colours.swatch === colours.low, colours.swatch);
const labels = await shaded.evaluateAll((rects) => [...new Set(rects.flatMap((r) => [r.getAttribute("aria-label"), r.querySelector("title").textContent]))]);
check("each block is labelled 'Lower energy' and nothing else: no time", JSON.stringify(labels) === JSON.stringify(["Lower energy"]), labels.join(" | "));
const sizes = await shaded.evaluateAll((rects) => rects.slice(0, 3).map((r) => Math.round(r.getBoundingClientRect().height)));
check("readable from a distance: the first day's blocks are at least 30 px high", sizes.every((h) => h >= 30), sizes.join(", "));
// What is on top at the middle of a block: a busy block inside a window stays red, a free hour inside a window is amber.
const onTop = await page.evaluate(() => {
  const top = (r) => {
    // elementFromPoint answers only inside the viewport.
    r.scrollIntoView({ block: "center" });
    const b = r.getBoundingClientRect();
    return document.elementFromPoint(b.left + b.width / 2, b.top + b.height / 2)?.dataset.testid ?? null;
  };
  const columns = [...document.querySelectorAll('[data-testid^="calendar-day-"]')];
  const overlaps = (a, b) => a.top < b.bottom - 1 && a.bottom > b.top + 1;
  let busyInWindow = null;
  for (const c of columns) {
    const lows = [...c.querySelectorAll('[data-testid="calendar-low-energy"]')].map((r) => r.getBoundingClientRect());
    const busy = [...c.querySelectorAll('[data-testid="calendar-busy"]')].find((r) => lows.some((l) => l.top <= r.getBoundingClientRect().top && l.bottom >= r.getBoundingClientRect().bottom));
    if (busy) busyInWindow = top(busy);
  }
  // The 13:00 to 15:00 window of the last day, which the fake leaves free: its second at the weekend, its only one
  // on a weekday, whose hours are 09:00 to 17:00 (D-064, D-244).
  const last = columns.at(-1);
  const lastLows = last.querySelectorAll('[data-testid="calendar-low-energy"]');
  const low = lastLows.length === 1 ? lastLows[0] : lastLows[1];
  const free = [...last.querySelectorAll('[data-testid="calendar-free"]')].some((r) => overlaps(r.getBoundingClientRect(), low.getBoundingClientRect()));
  return { busyInWindow, lowOverFree: free ? top(low) : "no free time under it" };
});
check("a busy time inside a window stays on top; a free hour inside a window shows as lower energy", onTop.busyInWindow === "calendar-busy" && onTop.lowOverFree === "calendar-low-energy", JSON.stringify(onTop));
const entries = await legend();
// Since D-236 the legend reads Suggested slot, Planned nudge, Busy, Lower energy, Free; since D-066 no Missed.
check("the legend has the entry, after Busy", entries.indexOf(LEGEND) === entries.indexOf("Busy") + 1 && entries.filter((e) => e.startsWith("Lower energy")).length === 1, entries.join(" | "));
const slot = await page.getByTestId("calendar-suggested").evaluate((r) => {
  const b = r.getBoundingClientRect();
  const column = r.closest('[data-testid^="calendar-day-"]');
  return [...column.querySelectorAll('[data-testid="calendar-low-energy"]')].some((l) => l.getBoundingClientRect().top < b.top + 1 && l.getBoundingClientRect().bottom > b.top + 1);
});
check("at 16:00 the suggested slot is outside the shaded hours", slot === false);
const layout = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, legendBottom: Math.round(document.querySelector('[data-testid="week-calendar"] ul').getBoundingClientRect().bottom), cardBottom: Math.round(document.querySelector('[data-testid="week-calendar"]').getBoundingClientRect().bottom) }));
check("at 1440 by 900 no sideways scroll, and the legend stays inside the card", layout.scrollWidth <= 1440 && layout.legendBottom <= layout.cardBottom, JSON.stringify(layout));
await page.screenshot({ path: shot("d053-2-low-energy.png"), fullPage: true });

console.log("\nThe stub as before (no energy pick), at 16:00");
await resetAt(page, parisToday("16:00"));
await page.goto(`${BASE}/calendar`);
await page.getByTestId("week-calendar").waitFor();
const plain = await getJson("/member/calendar");
check("no day of the week's answer has the field", plain.days.every((d) => !("lowEnergy" in d)));
check("nothing is shaded, and the words are nowhere", (await shaded.count()) === 0 && !(await page.locator("body").innerText()).includes("Lower energy"));
const plainEntries = await legend();
// "Outside your hours" last since D-242: the stub's weekdays are shorter than its weekend.
check("the legend reads Suggested slot, Busy, Free, Outside your hours", plainEntries.join(", ") === "Suggested slot, Busy, Free, Outside your hours", plainEntries.join(", "));
await page.screenshot({ path: shot("d053-2-low-energy-none.png"), fullPage: true });

await reset();
await browser.close();
finish();
