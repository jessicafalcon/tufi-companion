// D-054, D-225, D-236: each day's planned slot is marked in the week grid on /calendar by a lavender block
// with "Planned" and its start inside, at its true place, with one legend entry; it is left out where the
// suggested slot is drawn; no missed slot is drawn (D-066). Without planned slots the grid
// is as before.
// STUB: runs against the fake only, switched by a reset with stub: { slotPick: "energy" } and the fake's clock set.
//   NEXT_PUBLIC_API_BASE=/stub-api PORT=3012 npm run dev   then   BASE_URL=http://localhost:3012 node src/app/_checks/d054-1-planned.mjs
import { API, BASE, check, finish, getJson, launch, parisToday, resetAt, shot } from "./browser.mjs";

const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const legend = async () => (await page.getByTestId("week-calendar").locator("li").allInnerTexts()).map((t) => t.trim());
const open = async () => {
  await page.goto(`${BASE}/calendar`);
  await page.getByTestId("week-calendar").waitFor();
};
const parisTime = (iso) => new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso));
/** Each planned marker on screen: its label, its words, its box and its column's box. */
const markers = () =>
  page.evaluate(() =>
    [...document.querySelectorAll('[data-testid="calendar-planned"]')].map((r) => {
      const b = r.getBoundingClientRect();
      // The words are in an aria-hidden SVG laid over the block, clipped to it (D-236).
      const words = r.nextElementSibling;
      const text = words.querySelector("text");
      const t = text.getBoundingClientRect();
      return { day: r.closest('[data-testid^="calendar-day-"]').dataset.testid.slice(-10), label: r.getAttribute("aria-label"), title: r.querySelector("title").textContent, words: words.textContent, hidden: words.getAttribute("aria-hidden"), top: b.top, height: b.height, units: r.height.baseVal.value, wordsInside: t.left >= b.left && t.right <= b.right + 1 && t.top >= b.top - 1 && t.bottom <= b.bottom + 1, fill: getComputedStyle(r).fill, wordsFill: getComputedStyle(text).fill };
    }),
  );

console.log("The energy pick at 16:00: a planned slot on each day");
await resetAt(page, parisToday("16:00"), { slotPick: "energy" });
await open();
const calendar = await getJson("/member/calendar");
const planned = calendar.days.map((d) => d.plannedSlot);
check("every day of the week's answer has a plannedSlot", planned.every(Boolean), planned.map((p) => p && parisTime(p.start)).join(", "));
const drawn = await markers();
check("each is drawn in its day's column", drawn.length === 7 && drawn.every((m, i) => m.day === calendar.days[i].day), `${drawn.length} markers`);
check("each reads 'Planned' and its start, inside the block, and is labelled the same", drawn.every((m, i) => m.words === `Planned ${parisTime(planned[i].start)}` && m.label === m.words && m.title === m.words && m.hidden === "true" && m.wordsInside), drawn.map((m) => m.words).join(" | "));
const colours = await page.evaluate(() => Object.fromEntries(["busy", "free", "low-energy", "suggested"].map((k) => [k, getComputedStyle(document.querySelector(`[data-testid="calendar-${k}"]`)).fill])));
check("in the token's lavender, different from every other block, with words in the lavender text colour", drawn.every((m) => m.fill === "rgb(236, 234, 251)" && m.wordsFill === "rgb(75, 63, 160)") && !Object.values(colours).includes("rgb(236, 234, 251)"), JSON.stringify({ planned: drawn[0].fill, ...colours }));
// D-236: at least 26 units in the drawing; D-225: at least 18 px on screen, whatever the column's width.
check("readable from a distance: each marker is at least 26 units high and 18 px on screen", drawn.every((m) => m.units >= 26 && m.height >= 18), drawn.map((m) => `${m.units}u/${Math.round(m.height * 10) / 10}px`).join(", "));
// Its true place: the same height on screen as the 08:30 the axis gives (between the 07:00 and 09:00 lines).
const axis = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-testid="week-calendar"] svg g[aria-hidden] line')].slice(0, 2).map((l, i) => [i === 0 ? "h07" : "h09", l.getBoundingClientRect().top])));
const expectedTop = axis.h07 + ((axis.h09 - axis.h07) * 1.5) / 2;
check("at its true start on the time axis (08:30 on the second day)", parisTime(planned[1].start) === "08:30" && Math.abs(drawn[1].top - expectedTop) <= 1, `top ${Math.round(drawn[1].top)} px, 08:30 is at ${Math.round(expectedTop)} px`);
const entries = await legend();
check("the legend has one entry 'Planned nudge', after 'Suggested slot'", entries[1] === "Planned nudge" && entries.filter((e) => e.includes("Planned")).length === 1, entries.join(" | "));
const swatch = await page.evaluate(() => getComputedStyle([...document.querySelectorAll('[data-testid="week-calendar"] li')].find((li) => li.textContent === "Planned nudge").querySelector("span")).backgroundColor);
check("its swatch has the marker's colour", swatch === "rgb(236, 234, 251)", swatch);
const today = calendar.days[0].day;
const onTop = await page.evaluate((day) => {
  const column = document.querySelector(`[data-testid="calendar-day-${day}"]`);
  const children = [...column.children];
  // Each block is a group of its rect and its words (D-236): the order of the groups is the order drawn.
  const at = (sel) => children.findIndex((c) => c.matches(sel) || c.querySelector(sel));
  return { planned: at('[data-testid="calendar-planned"]'), missed: at('[data-testid="calendar-missed"]'), missedWord: at('[data-inside="missed"]'), suggested: at('[data-testid="calendar-suggested"]') };
}, today);
check("today: drawn before the suggested slot, and no missed slot or its word (D-066)", onTop.planned >= 0 && onTop.planned < onTop.suggested && onTop.missed === -1 && onTop.missedWord === -1, JSON.stringify(onTop));
const layout = await page.evaluate(() => ({ scrollWidth: document.documentElement.scrollWidth, legendBottom: Math.round(document.querySelector('[data-testid="week-calendar"] ul').getBoundingClientRect().bottom), cardBottom: Math.round(document.querySelector('[data-testid="week-calendar"]').getBoundingClientRect().bottom) }));
check("at 1440 by 900 no sideways scroll, and the legend stays inside the card", layout.scrollWidth <= 1440 && layout.legendBottom <= layout.cardBottom, JSON.stringify(layout));
await page.getByTestId("week-calendar").scrollIntoViewIfNeeded();
await page.screenshot({ path: shot("d054-1-planned.png"), fullPage: true });

console.log("\nThe clock at 08:31: the suggested slot is drawn where today's planned slot is");
await resetAt(page, parisToday("08:30"), { slotPick: "energy" });
await open();
const early = await markers();
const suggested = await page.getByTestId("calendar-suggested").getAttribute("aria-label");
check("today's planned slot is still in the week's answer", parisTime((await getJson("/member/calendar")).days[0].plannedSlot.start) === "08:30");
check("today's marker is not drawn; the other six days keep theirs", early.length === 6 && !early.some((m) => m.day === today), `${early.length} markers; ${suggested}`);
check("the legend keeps its entry", (await legend()).includes("Planned nudge"));
await page.screenshot({ path: shot("d054-1-planned-same-time.png"), fullPage: true });

console.log("\nThe stub as before (no energy pick), at 16:00");
await resetAt(page, parisToday("16:00"));
await open();
check("no day of the week's answer has the field", (await getJson("/member/calendar")).days.every((d) => !("plannedSlot" in d)));
check("no marker, and the word is nowhere", (await page.getByTestId("calendar-planned").count()) === 0 && !(await page.locator("body").innerText()).includes("Planned"));
// "Outside your hours" last since D-242: the stub's weekdays are shorter than its weekend.
check("the legend reads Suggested slot, Busy, Free, Outside your hours", (await legend()).join(", ") === "Suggested slot, Busy, Free, Outside your hours", (await legend()).join(", "));

await fetch(`${API}/demo/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "stub" }) });
await browser.close();
finish();
