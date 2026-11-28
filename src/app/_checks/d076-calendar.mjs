// D-076: on the stub at 1280×800, the calendar's screenshot, its legend, and where a planned block and the Now block lead.
//   MEMBER_OPEN=true NEXT_PUBLIC_API_BASE=/stub-api PORT=3002 npm run dev      then      node src/app/_checks/d076-calendar.mjs <out dir>
import { API, BASE, launch } from "./browser.mjs";

const out = process.argv[2];
const reset = () => fetch(`${API}/demo/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "stub", stub: { circle: false, slotPick: "energy" } }) });
await reset();
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
await page.goto(`${BASE}/calendar?scorer=standin`);
await page.getByTestId("week-calendar").waitFor();
await page.waitForTimeout(1500);
await page.screenshot({ path: `${out}/calendar.png` });
console.log("legend:", (await page.locator('[aria-label="Legend"] li').allInnerTexts()).join(", "));
console.log("now block words:", (await page.locator('[data-inside="suggested"] text').allTextContents()).join(" / "));
console.log("planned blocks:", await page.getByTestId("calendar-planned").count());
await page.getByTestId("calendar-planned").first().click();
await page.waitForURL(/\/session/);
console.log("planned click ->", page.url().replace(BASE, ""));
await reset();
await page.goto(`${BASE}/calendar?scorer=standin`);
await page.getByTestId("calendar-suggested").waitFor();
await page.getByTestId("calendar-suggested").click();
await page.waitForURL(/\/session/);
console.log("now click ->", page.url().replace(BASE, ""));
await reset();
await browser.close();
