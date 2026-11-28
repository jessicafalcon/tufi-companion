// The /demo page (D-049, D-213): it asks for the demo key once per tab, loads the links with it,
// signs in through the server (the page writes no cookie), and resets with the same key.
// STUB: this runs against the fake's POST /demo/accounts and POST /demo/sign-in. The fake's member
// and reviewer routes do not check the cookie, so nothing here shows the real routes' signature check.
import { BASE, check, finish, getJson, launch, reset, shot } from "./browser.mjs";

await reset();
const browser = await launch();
const context = await browser.newContext({ viewport: { width: 1280, height: 1100 } });
const page = await context.newPage();
const cookie = async () => (await context.cookies()).find((c) => c.name === "tufi_account");
const words = async (p = page) => (await p.locator("main").innerText()).replace(/\s+/g, " ").trim();
const stored = (p = page) => p.evaluate(() => JSON.stringify(Object.fromEntries(Object.entries(sessionStorage))));
// Every request to a demo route, and every address the tab was at.
const sent = [];
const addresses = [];
const watch = (p) => {
  p.on("request", (r) => r.url().includes("/demo/") && sent.push(`${r.method()} ${r.url().replace(BASE, "")} ${r.postData() ?? ""}`.trim()));
  p.on("framenavigated", (f) => f === p.mainFrame() && addresses.push(f.url().replace(BASE, "")));
};
watch(page);
const count = (what) => sent.filter((s) => s.startsWith(what)).length;

console.log("Before a key");
await page.goto(`${BASE}/demo`);
await page.getByTestId("demo-key").waitFor();
check("the page asks for the key and shows nothing else", (await words()) === "Tufi demo stub data: the API is not connected yet Demo key Demo key Show the links", await words());
check("no link, no name and no request for the accounts before a key is given", (await page.locator("main a").count()) === 0 && !(await words()).includes("Jessica") && sent.length === 0, JSON.stringify(sent));
check("what is typed is hidden, and the button is disabled without a key", (await page.getByTestId("demo-key").getAttribute("type")) === "password" && (await page.getByTestId("demo-key-button").isDisabled()));
check("the open GET of the accounts is gone", (await fetch(`${BASE}/stub-api/demo/accounts`)).status === 404);
await page.screenshot({ path: shot("demo-1-key.png"), fullPage: true });

console.log("\nA wrong key, then the right one");
await page.getByTestId("demo-key").fill("a wrong key");
await page.getByTestId("demo-key-button").click();
await page.getByTestId("demo-key-result").waitFor();
check("a wrong key is not accepted: the fixed line, no links, nothing kept", (await page.getByTestId("demo-key-result").innerText()) === "The key was not accepted." && (await page.locator("main a").count()) === 0 && (await stored()) === "{}", await stored());
check("the typed key is not shown on the page", !(await page.locator("body").innerText()).includes("a wrong key"));
await page.getByTestId("demo-key").fill("stub");
await page.getByTestId("demo-key").press("Enter");
await page.getByTestId("open-member").waitFor();
const links = await page.getByTestId("circle-links").locator("a").evaluateAll((as) => as.map((a) => `${a.getAttribute("href")} | ${a.textContent}`));
check("the key loads the three circle links, each written out in full", links.length === 3 && links.every((l, i) => l === `/circle/stub-circle-${i + 1} | ${BASE}/circle/stub-circle-${i + 1}`), JSON.stringify(links));
check("the accounts were asked for with the key in the body of a POST", sent.join(" ; ") === 'POST /stub-api/demo/accounts {"key":"a wrong key"} ; POST /stub-api/demo/accounts {"key":"stub"}', sent.join(" ; "));
check("the key field is gone: the key is asked once", (await page.locator("main input").count()) === 0);
check("the key is kept in this tab's sessionStorage, under one name", (await stored()) === '{"tufi_demo_key":"stub"}', await stored());
check("no account cookie before a button is used", (await cookie()) === undefined);
await page.screenshot({ path: shot("demo-2-links.png"), fullPage: true });

await page.reload();
await page.getByTestId("open-member").waitFor();
check("after a reload the links are back without typing the key", count("POST /stub-api/demo/accounts") === 3 && (await page.locator("main input").count()) === 0);

console.log("\nOpen as Jessica");
await page.getByTestId("open-member").click();
await page.waitForURL(`${BASE}/`);
await page.getByTestId("accept-slot").waitFor();
check("the button sends one sign-in with the key and the role", sent.at(-1) === 'POST /stub-api/demo/sign-in {"key":"stub","role":"member"}' && count("POST /stub-api/demo/sign-in") === 1, sent.at(-1));
const memberCookie = await cookie();
console.log(`     cookie as the browser holds it: httpOnly=${memberCookie?.httpOnly} sameSite=${memberCookie?.sameSite} path=${memberCookie?.path} lifetime=${memberCookie ? Math.round((memberCookie.expires - Date.now() / 1000) / 3600) : "-"} h`);
check("the server set the cookie, HttpOnly and SameSite=Lax", memberCookie?.httpOnly === true && memberCookie?.sameSite === "Lax" && memberCookie?.path === "/");
check("the page's scripts cannot read it: document.cookie is empty", (await page.evaluate(() => document.cookie)) === "");
await page.getByTestId("accept-slot").click();
await page.getByTestId("invite-yes").waitFor();

await page.goto(`${BASE}/demo`);
await page.getByTestId("circle-link-Camille").click();
await page.waitForURL(`${BASE}/circle/stub-circle-1`);
check("a circle link opens that person's page", true);

// The Google Calendar sign-in (D-124) is a link the browser goes to, never a fetch. Since D-238 it is on
// the member's settings, not on /demo. The request is answered here and never reaches the server, so no
// sign-in is started by this check.
console.log("\nThe calendar link");
await page.goto(`${BASE}/demo`);
await page.getByTestId("open-member").waitFor();
check("the member's card has only the member's button: the calendar link moved to /settings", (await page.getByTestId("demo-member").locator("button, a").evaluateAll((els) => els.map((e) => e.textContent).join(" | "))) === "Open as Jessica" && (await page.getByTestId("connect-google-calendar").count()) === 0);
const calendarRequests = [];
await page.route("**/api/calendar/google/start", (route) => {
  const r = route.request();
  calendarRequests.push(`${r.method()} ${r.url().replace(BASE, "")} ${r.resourceType()} navigation=${r.isNavigationRequest()} cookie=${(r.headers().cookie ?? "").includes("tufi_account=")}`);
  return route.fulfill({ status: 200, contentType: "text/plain", body: "answered by the check" });
});
await page.goto(`${BASE}/settings`);
const calendarLink = page.getByTestId("connect-google-calendar");
await calendarLink.waitFor();
await page.waitForTimeout(1000);
check("on /settings, the Google Calendar row offers 'Connect' while the fixture answers", (await page.getByTestId("settings-google").innerText()).replace(/\s+/g, " ").trim() === "Google Calendar Not connected · Tufi uses a sample calendar Connect");
check("it is an anchor to the start route", (await calendarLink.evaluate((a) => `${a.tagName} ${a.getAttribute("href")}`)) === "A /api/calendar/google/start");
check("nothing asked for the route before the click (no prefetch)", calendarRequests.length === 0, JSON.stringify(calendarRequests));
await calendarLink.click();
await page.waitForURL(`${BASE}/api/calendar/google/start`);
check("the click is one navigation of the page, not a fetch, and it carries the cookie the member's button got", calendarRequests.length === 1 && calendarRequests[0] === "GET /api/calendar/google/start document navigation=true cookie=true", JSON.stringify(calendarRequests));
await page.unroute("**/api/calendar/google/start");

console.log("\nOpen as the reviewer");
await page.goto(`${BASE}/demo`);
await page.getByTestId("open-reviewer").click();
await page.waitForURL(`${BASE}/reviewer`);
await page.getByTestId("queue-empty").waitFor();
const reviewerCookie = await cookie();
check("the button sends one sign-in as the reviewer, and the server replaces the cookie", sent.at(-1) === 'POST /stub-api/demo/sign-in {"key":"stub","role":"reviewer"}' && reviewerCookie?.httpOnly === true && reviewerCookie.value !== memberCookie.value, sent.at(-1));

console.log("\nThe reset");
await page.goto(`${BASE}/demo`);
await page.getByTestId("demo-reset-button").waitFor();
check("the reset has no field of its own and is ready", (await page.getByTestId("demo-reset").locator("input").count()) === 0 && (await page.getByTestId("demo-reset-button").isEnabled()));
check("the day has moved on before the reset", (await getJson("/member/today")).day.state === "circle_suggested");
await page.getByTestId("demo-reset-button").click();
await page.getByText("The demo is back at its start.").waitFor();
check("one tap resets the demo with the key given once", (await getJson("/member/today")).day.state === "slot_proposed" && sent.at(-1) === 'POST /stub-api/demo/reset {"key":"stub"}' && count("POST /stub-api/demo/reset") === 1, sent.at(-1));
check("the links are still there after the reset", (await page.getByTestId("circle-links").locator("a").count()) === 3);
await page.screenshot({ path: shot("demo-3-reset.png"), fullPage: true });

console.log("\nA sign-in that fails, and one the server refuses");
await page.route("**/demo/sign-in", (route) => route.abort());
await page.getByTestId("open-member").click();
await page.getByTestId("demo-sign-in-result").waitFor();
check("a sign-in that does not get through says so and stays on the page, key kept", (await page.getByTestId("demo-sign-in-result").innerText()) === "That did not go through. Please try again." && page.url() === `${BASE}/demo` && (await stored()) === '{"tufi_demo_key":"stub"}');
await page.unroute("**/demo/sign-in");
await page.route("**/demo/sign-in", (route) => route.fulfill({ status: 403, contentType: "application/json", body: '{"error":{"code":"refused","message":"no"}}' }));
await page.getByTestId("open-member").click();
await page.getByTestId("demo-key-result").waitFor();
check("a sign-in answered 403 forgets the key and asks for it again", (await words()) === "Tufi demo stub data: the API is not connected yet Demo key Demo key Show the links The key was not accepted." && (await stored()) === "{}" && page.url() === `${BASE}/demo`, await words());
await page.unroute("**/demo/sign-in");
await page.screenshot({ path: shot("demo-4-refused.png"), fullPage: true });

console.log("\nThe key and the addresses");
const other = await context.newPage();
await other.goto(`${BASE}/demo`);
await other.getByTestId("demo-key").waitFor();
check("a second tab of the same browser asks for the key itself", (await stored(other)) === "{}" && (await other.locator("main a").count()) === 0);
console.log(`     addresses the first tab was at: ${[...new Set(addresses)].join("  ")}`);
check("no address the tab was at carries a query string, so no key", addresses.length > 0 && addresses.every((a) => !a.includes("?")));
check("every demo request is a POST with the key in its body", sent.length > 0 && sent.every((s) => /^POST \/stub-api\/demo\/(accounts|sign-in|reset) \{"key":/.test(s) && !s.split(" ")[1].includes("?")));

await browser.close();
finish();
