// D-076: on the stub at 1280×800, where the session's counter and buttons sit (y of their bottom edge), and a screenshot.
//   MEMBER_OPEN=true NEXT_PUBLIC_API_BASE=/stub-api PORT=3002 npm run dev      then      node src/app/_checks/d076-session-y.mjs <out dir>
import { API, BASE, launch } from "./browser.mjs";

const out = process.argv[2];
await fetch(`${API}/demo/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "stub", stub: { circle: false, slotPick: "energy" } }) });
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
await page.goto(`${BASE}/session?scorer=standin`);
await page.getByTestId("finish-set").waitFor();
await page.waitForTimeout(2000);
for (const id of ["reference", "rep-card", "rep-counter", "finish-set", "end-session", "rep-list", "camera-stage"]) {
  const box = await page.getByTestId(id).boundingBox();
  console.log(id, box ? `x=${Math.round(box.x)} y=${Math.round(box.y)} bottom=${Math.round(box.y + box.height)}` : "none");
}
await page.screenshot({ path: `${out}/session.png` });
await browser.close();
