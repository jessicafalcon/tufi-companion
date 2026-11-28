// D-053, D-222, D-236: with the slot's reason 'free_and_energy' the slot card on Today tags the slot
// "Free and with energy", and the week grid on /calendar writes the words inside the suggested slot's
// block, on two lines under "Suggested" and its start. With the reason 'free' (D-054) or no reason, the
// words are nowhere: the card's tag reads "Free in your calendar" (D-059).
// STUB: runs against the fake only, switched by a reset with stub: { slotPick: "energy" }, the fake's
// clock set to 16:00 (outside its windows) or 14:00 (inside one) today.
//   NEXT_PUBLIC_API_BASE=/stub-api PORT=3012 npm run dev   then   BASE_URL=http://localhost:3012 node src/app/_checks/d053-1-reason.mjs
import { API, BASE, check, finish, getJson, launch, parisToday, resetAt, shot } from "./browser.mjs";

const WORDS = "Free and with energy";
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const inside = () => page.evaluate(() => [...document.querySelectorAll('[data-inside="suggested"] text')].map((t) => t.textContent));
const legend = async () => (await page.getByTestId("week-calendar").locator("li").allInnerTexts()).map((t) => t.trim());
const bodyText = async () => (await page.locator("body").innerText()).replace(/\s+/g, " ");
const open = async () => {
  await page.goto(`${BASE}/?scorer=standin`);
  await page.getByTestId("slot-card").waitFor();
};
const openWeek = async () => {
  await page.goto(`${BASE}/calendar`);
  await page.getByTestId("week-calendar").waitFor();
};

console.log("The energy pick at 16:00, outside the stub's windows");
await resetAt(page, parisToday("16:00"), { slotPick: "energy" });
await open();
const today = await getJson("/member/today");
check("the day's slot is now and carries reason 'free_and_energy'", today.day.proposedSlot?.reason === "free_and_energy" && today.day.proposedSlot.start.startsWith(parisToday("16:00").slice(0, 16)), JSON.stringify(today.day.proposedSlot));
check(`the slot card writes "${WORDS}"`, (await page.getByTestId("slot-reason").innerText()) === WORDS);
check("once on the slot card, over the buttons", (await page.getByTestId("slot-card").innerText()).split(WORDS).length === 2 && (await page.evaluate(() => document.querySelector('[data-testid="slot-reason"]').getBoundingClientRect().top < document.querySelector('[data-testid="accept-slot"]').getBoundingClientRect().top)));
await page.screenshot({ path: shot("d053-1-reason-proposed.png"), fullPage: true });
await openWeek();
const entries = await legend();
check("the grid's legend keeps 'Suggested slot'", entries.includes("Suggested slot") && !entries.some((e) => e.includes(WORDS)), entries.join(" | "));
const lines = await inside();
// The block's height in the drawing's units (53 for three lines, D-236); on screen it scales with the column.
const blockHeight = await page.evaluate(() => document.querySelector('[data-testid="calendar-suggested"]').height.baseVal.value);
check("the suggested block holds 'Suggested' and its start, then 'Free and' / 'with energy', and is tall enough for them", lines.length === 3 && /^Suggested \d\d:\d\d$/.test(lines[0]) && lines.slice(1).join(" ") === WORDS && blockHeight >= 53, `${lines.join(" / ")}; ${blockHeight} units`);
await page.screenshot({ path: shot("d053-1-reason-week.png"), fullPage: true });
await open();
await page.getByTestId("accept-slot").click();
await page.getByTestId("accepted-slot").waitFor();
check("still written with the accepted slot", (await page.getByTestId("slot-reason").innerText()) === WORDS);

console.log("\nThe energy pick at 14:00, inside a window (D-054: still now, reason 'free')");
await resetAt(page, parisToday("14:00"), { slotPick: "energy" });
await open();
const inWindow = await getJson("/member/today");
check("the day's slot is now and carries reason 'free'", inWindow.day.proposedSlot?.reason === "free" && inWindow.day.proposedSlot.start.startsWith(parisToday("14:00").slice(0, 16)), JSON.stringify(inWindow.day.proposedSlot));
check("the words are nowhere on the screen, and the slot is tagged 'Free in your calendar'", !(await bodyText()).includes(WORDS) && (await page.getByTestId("slot-reason").count()) === 0 && (await page.getByTestId("slot-card").innerText()).includes("Free in your calendar"));
await openWeek();
check("on /calendar the words are nowhere, and the legend's entry is 'Suggested slot'", !(await bodyText()).includes("with energy") && (await legend()).includes("Suggested slot"), (await legend()).join(" | "));
await page.screenshot({ path: shot("d053-1-reason-free.png"), fullPage: true });

console.log("\nThe stub as before (no energy pick), at 16:00");
await resetAt(page, parisToday("16:00"));
await open();
const plain = await getJson("/member/today");
check("the day's slot has no reason", plain.day.proposedSlot && !("reason" in plain.day.proposedSlot), JSON.stringify(plain.day.proposedSlot));
check("the words are nowhere on the screen", !(await bodyText()).includes(WORDS) && (await page.getByTestId("slot-reason").count()) === 0);
await openWeek();
const plainLines = await inside();
check("on /calendar the block holds one line and the legend its entries, with no Missed (D-066)", plainLines.length === 1 && (await legend()).join(", ") === "Suggested slot, Busy, Free, Outside your hours", `${plainLines.join(" / ")}; ${(await legend()).join(", ")}`);
await page.screenshot({ path: shot("d053-1-reason-none.png"), fullPage: true });

await fetch(`${API}/demo/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "stub" }) });
await browser.close();
finish();
