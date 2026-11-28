// D-075: screenshots of the member's pages and /demo at 1280×800 on the stub (MEMBER_OPEN=true).
//   MEMBER_OPEN=true NEXT_PUBLIC_API_BASE=/stub-api PORT=3002 npm run dev      then      node src/app/_checks/d075-shots.mjs <out dir> [page ...]
import { API, BASE, launch } from "./browser.mjs";

const out = process.argv[2];
const only = process.argv.slice(3);
const pages = { demo: "/demo", today: "/?scorer=standin", history: "/history", session: "/session?scorer=standin", calendar: "/calendar", scorecard: "/scorecard", routine: "/routine", settings: "/settings", "physician-log": "/physician-log" };
await fetch(`${API}/demo/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "stub", stub: { circle: false, slotPick: "energy" } }) });
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
for (const [name, path] of Object.entries(pages)) {
  if (only.length && !only.includes(name)) continue;
  await page.goto(`${BASE}${path}`);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `${out}/${name}.png` });
  console.log(name, page.url());
}
await browser.close();
