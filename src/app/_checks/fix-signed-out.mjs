// A signed-out screen goes back to the demo page (D-214). A 401 on a member's or a reviewer's
// route sends the browser to /demo, once; nothing else does.
//
// Against the fake, where the 401 is made in the browser (the fake does not check who calls):
//   NEXT_PUBLIC_API_BASE=/stub-api PORT=3002 npm run dev      then      node src/app/_checks/fix-signed-out.mjs
// Against the real routes, where the server itself answers 401 (a database that is not the demo's):
//   DATABASE_URL=... DEMO_RESET_ENABLED=true DEMO_KEY=local-demo-key MODEL_PROVIDER=recorded CALENDAR_DRIVER=fixture PORT=3003 npm run dev
//   then      BASE_URL=http://localhost:3003 REAL_KEY=local-demo-key node src/app/_checks/fix-signed-out.mjs
import { BASE, check, finish, launch, shot } from "./browser.mjs";

const REAL = process.env.REAL_KEY ?? null;
const KEY = REAL ?? "stub";
const PREFIX = REAL ? "/api" : "/stub-api";
const post = (path, body) => fetch(`${BASE}${PREFIX}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const resetDemo = async () => {
  const r = await post("/demo/reset", { key: KEY });
  if (!r.ok) throw new Error(`reset failed: ${r.status}`);
};
const circleUrl = (await (await post("/demo/accounts", { key: KEY })).json()).circle[0].url;
const signedRoutes = /\/(stub-api|api)\/(member|reviewer)\//;
const unauthorized = { status: 401, contentType: "application/json", body: '{"error":{"code":"not_signed_in","message":"Not signed in. Open /demo first."}}' };
const broken = { status: 500, contentType: "application/json", body: '{"error":{"code":"server_error","message":"boom"}}' };

const browser = await launch();
console.log(`Against ${BASE}${PREFIX}: ${REAL ? "the real routes" : "the fake"}\n`);

/** A fresh browser with one tab that records where it went and what the signed routes answered. */
async function open() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await context.newPage();
  const seen = { addresses: [], answers: [], afterDemo: [] };
  // Every load of a document in the tab. (A same-document change of the address is not a load.)
  page.on("request", (r) => r.isNavigationRequest() && r.frame() === page.mainFrame() && seen.addresses.push(r.url().replace(BASE, "")));
  page.on("response", (r) => signedRoutes.test(r.url()) && seen.answers.push(r.status()));
  page.on("request", (r) => signedRoutes.test(r.url()) && page.url() === `${BASE}/demo` && seen.afterDemo.push(r.url().replace(BASE, "")));
  return { context, page, seen };
}
const toDemo = (seen) => seen.addresses.filter((a) => a === "/demo").length;
const words = async (page) => (await page.locator("main").first().innerText()).replace(/\s+/g, " ").trim();
const report = (seen) => `went: ${seen.addresses.join(" -> ")}; answers: ${seen.answers.join(",")}`;
/** Signs in as the member through the /demo page, as a presenter does. */
async function signIn(page, role = "member") {
  await page.goto(`${BASE}/demo`);
  if (!(await page.getByTestId(`open-${role}`).count())) {
    await page.getByTestId("demo-key").fill(KEY);
    await page.getByTestId("demo-key").press("Enter");
  }
  await page.getByTestId(`open-${role}`).click();
  await page.waitForURL(`${BASE}${role === "member" ? "/" : "/reviewer"}`);
}
/** The tab is at /demo, it stays there, and the demo page asks the signed routes nothing. */
async function landed(label, { page, seen }, extra = "") {
  await page.waitForURL(`${BASE}/demo`, { timeout: 8000 }).catch(() => {});
  await page.waitForTimeout(2500);
  const at = page.url().replace(BASE, "");
  check(label, at === "/demo" && toDemo(seen) === 1 && seen.afterDemo.length === 0, `${report(seen)}${extra}`);
}

await resetDemo();

console.log("A 401 goes to /demo, once");
{
  // A browser that never signed in, or holds the bare account id the old /demo page wrote.
  const s = await open();
  await s.context.addCookies([{ name: "tufi_account", value: "00000000-0000-4000-8000-000000000001", url: BASE }]);
  if (!REAL) await s.context.route(signedRoutes, (route) => route.fulfill(unauthorized));
  await s.page.goto(`${BASE}/`);
  await landed("a poll: the member's main screen with an unsigned cookie", s);
  check("the presenter is at the key card, with no new word", (await words(s.page)).replace(" stub data: the API is not connected yet", "") === "Tufi demo Demo key Demo key Show the links", await words(s.page));
  await s.page.screenshot({ path: shot(`signed-out-1-key-card${REAL ? "-real" : ""}.png`), fullPage: true });
  // And from there the way back in works.
  if (!REAL) await s.context.unroute(signedRoutes);
  await signIn(s.page);
  await s.page.getByTestId("history-card").waitFor();
  await s.page.waitForTimeout(2500);
  check("after the key and \"Open as Jessica\" the member's screen stays, with its data", s.page.url() === `${BASE}/` && (await s.page.getByTestId("accept-slot").count()) === 1, report(s.seen));
  await s.context.close();
}
for (const [path, name] of [
  ["/scorecard", "a one-off read and the poll: the scorecard"],
  ["/physician-log", "a one-off read and the poll: the log for a physician"],
  ["/reviewer", "a poll: the reviewer page"],
  ["/session", "the session screen"],
  ["/session?scorer=standin", "the session screen with the stand-in"],
]) {
  const s = await open();
  if (!REAL) await s.context.route(signedRoutes, (route) => route.fulfill(unauthorized));
  await s.page.goto(`${BASE}${path}`);
  await landed(`${name} (${path}), with no cookie`, s);
  await s.context.close();
}
{
  // Only the one-off read is answered 401; the poll of the day is good.
  const s = await open();
  await signIn(s.page);
  await s.page.getByTestId("history-card").waitFor();
  s.seen.addresses.length = 0;
  await s.context.route(/\/(stub-api|api)\/member\/scorecard/, (route) => route.fulfill(unauthorized));
  await s.page.goto(`${BASE}/scorecard`);
  await landed("a one-off read alone (the scorecard answered 401 in the browser, the poll good)", s);
  await s.context.close();
}
{
  // A tap. The poll is held back so that the tap is the first request to be answered 401.
  const s = await open();
  await signIn(s.page);
  await s.page.getByTestId("accept-slot").waitFor();
  // Since D-059 Today reads the week once (its tiles) and the shell the scorecard once (its badge):
  // both are answered before the count starts, so the tap is the only request left to answer.
  await s.page.getByTestId("looked-free").waitFor();
  await s.page.getByTestId("nav-scorecard-badge").waitFor();
  s.seen.addresses.length = 0;
  s.seen.answers.length = 0;
  await s.context.route(/\/(stub-api|api)\/member\/today/, () => {});
  if (REAL) await s.context.clearCookies();
  else await s.context.route(/\/(stub-api|api)\/member\/slot\/accept/, (route) => route.fulfill(unauthorized));
  await s.page.getByTestId("accept-slot").click();
  await landed(`a tap: "accept the slot" ${REAL ? "after the cookie was removed" : "answered 401 in the browser"}`, s);
  check("the tap was the only request answered, with 401", s.seen.answers.join(",") === "401", s.seen.answers.join(","));
  await s.context.close();
}
if (REAL) {
  const s = await open();
  await signIn(s.page);
  await s.page.getByTestId("history-card").waitFor();
  s.seen.addresses.length = 0;
  s.seen.answers.length = 0;
  await s.context.clearCookies();
  await landed("signed in, then the cookie goes: the next poll leaves for /demo", s);
  check("the key is still held by the tab, so the links are there without typing", (await s.page.getByTestId("open-member").count()) === 1);
  await s.context.close();

  const r = await open();
  await signIn(r.page);
  r.seen.addresses.length = 0;
  await r.page.goto(`${BASE}/reviewer`);
  await landed("signed in as the member, opening /reviewer: the reviewer's routes answer 401", r);
  await r.context.close();
}

console.log("\nWhat does not leave the screen");
{
  const s = await open();
  await s.context.route(signedRoutes, (route) => route.fulfill(broken));
  await s.page.goto(`${BASE}/`);
  await s.page.waitForTimeout(4500);
  check("a 500 on every read: the member's screen stays, as before (D-205)", s.page.url() === `${BASE}/` && toDemo(s.seen) === 0 && /Reconnecting… .*Loading$/.test(await words(s.page)), `"${await words(s.page)}"; ${report(s.seen)}`);
  await s.context.close();
}
{
  const s = await open();
  await signIn(s.page);
  await s.page.getByTestId("accept-slot").waitFor();
  s.seen.addresses.length = 0;
  for (const [answer, name, line] of [
    [broken, "a 500", "That did not go through. Please try again."],
    [{ ...broken, status: 409, body: '{"error":{"code":"invalid_transition","message":"no"}}' }, "a 409", null],
  ]) {
    await s.context.route(/\/(stub-api|api)\/member\/slot\/accept/, (route) => route.fulfill(answer));
    await s.page.getByTestId("accept-slot").click();
    // The line is cleared by the next good poll, so it is looked for at once.
    const shown = await s.page.getByText("That did not go through. Please try again.").waitFor({ timeout: 1200 }).then(() => true, () => false);
    check(`${name} on a tap: the screen stays, ${line ? "with its fixed line" : "and shows nothing"}`, s.page.url() === `${BASE}/` && toDemo(s.seen) === 0 && shown === (line !== null), report(s.seen));
    await s.context.unroute(/\/(stub-api|api)\/member\/slot\/accept/);
    await s.page.waitForTimeout(1200);
  }
  await s.context.route(signedRoutes, (route) => route.abort());
  await s.page.waitForTimeout(4500);
  check("requests that do not get through: the screen stays", s.page.url() === `${BASE}/` && toDemo(s.seen) === 0, report(s.seen));
  await s.context.close();
}
{
  const s = await open();
  const circleAnswers = [];
  s.page.on("response", (r) => r.url().includes("/circle/") && r.request().resourceType() !== "document" && circleAnswers.push(r.status()));
  await s.context.route(/\/(stub-api|api)\/circle\//, (route) => route.fulfill(unauthorized));
  await s.page.goto(`${BASE}${circleUrl}`);
  await s.page.waitForTimeout(3500);
  check("the circle's page, every read answered 401 in the browser: it stays, empty", s.page.url() === `${BASE}${circleUrl}` && toDemo(s.seen) === 0 && circleAnswers.length >= 2 && circleAnswers.every((a) => a === 401) && (await words(s.page)) === "", `${circleAnswers.length} x 401; went: ${s.seen.addresses.join(" -> ")}`);
  await s.context.close();
}
{
  const s = await open();
  await s.page.goto(`${BASE}${circleUrl}`);
  await s.page.waitForTimeout(2500);
  check("the circle's page with no cookie, untouched: it stays, and asks the signed routes nothing", s.page.url() === `${BASE}${circleUrl}` && toDemo(s.seen) === 0 && s.seen.answers.length === 0);
  await s.context.close();
}
{
  const s = await open();
  await s.context.route(/\/(stub-api|api)\/demo\//, (route) => route.fulfill(unauthorized));
  await s.page.goto(`${BASE}/demo`);
  await s.page.getByTestId("demo-key").fill("anything");
  await s.page.getByTestId("demo-key").press("Enter");
  await s.page.getByTestId("demo-key-result").waitFor();
  await s.page.waitForTimeout(1500);
  check("the /demo page, its own request answered 401: one load of /demo, no loop, the usual line", s.seen.addresses.join(",") === "/demo" && (await s.page.getByTestId("demo-key-result").innerText()) === "The key was not accepted." && s.seen.answers.length === 0, report(s.seen));
  await s.context.close();
}

await resetDemo();
await browser.close();
finish();
