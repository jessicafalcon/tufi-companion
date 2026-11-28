// [fix] Screens survive failed requests: the verifier's findings 2 to 7, each with one request made to fail.
import { devices } from "@playwright/test";
import { API, BASE, check, finish, launch, reset, shot } from "./browser.mjs";

const browser = await launch();
const post = (path) => fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
const RAW = /HTTP \d|\{"|invalid_|Invalid input|expected|ZodError|Failed to fetch|TypeError/;

/** Opens the member's screen in a fresh context, with the console kept. */
async function member(path = "/?scorer=standin") {
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(m.text()));
  await page.goto(`${BASE}${path}`);
  return { context, page, consoleErrors };
}

/** Watches a page's text for `ms`, and returns every distinct text seen. */
async function watchText(frameOrPage, ms) {
  return frameOrPage.evaluate(
    (duration) =>
      new Promise((resolve) => {
        const seen = new Set();
        const look = () => seen.add(document.body.innerText.replace(/\s+/g, " ").trim());
        look();
        const observer = new MutationObserver(look);
        observer.observe(document.body, { childList: true, subtree: true, characterData: true });
        setTimeout(() => (observer.disconnect(), resolve([...seen])), duration);
      }),
    ms,
  );
}

/** Makes the next `count` requests matching `match` fail. `how` is "abort" or a status code. */
async function failNext(target, match, count, how = "abort", method = null) {
  let left = count;
  let seen = 0;
  await target.route(match, async (route) => {
    if (method && route.request().method() !== method) return route.continue();
    seen += 1;
    if (left <= 0) return route.continue();
    left -= 1;
    return how === "abort" ? route.abort("connectionreset") : route.fulfill({ status: how, contentType: "application/json", body: JSON.stringify({ error: { code: "refused", message: "SECRET SERVER DETAIL" } }) });
  });
  return { seen: () => seen, stop: () => target.unroute(match) };
}

async function toSession(page, phone) {
  await page.getByTestId("accept-slot").click();
  await page.getByTestId("invite-yes").click();
  if (phone) {
    await phone.getByTestId("circle-invitation").click();
    await page.getByTestId("with-you").waitFor();
  } else await page.getByTestId("start-session").waitFor();
  await page.getByTestId("start-session").click();
  await page.getByTestId("standin-panel").waitFor();
}

// --- Finding 2: a failed POST of a set is retried; giving up is calm and can be tried again ---------
{
  console.log("\nFinding 2: a set whose request fails");
  await reset();
  const { context, page } = await member();
  await toSession(page, null);
  const once = await failNext(page, "**/stub-api/member/session/sets", 1, "abort");
  for (let i = 0; i < 6; i++) await page.getByTestId("standin-good-rep").click();
  await page.getByText("Exercise 2 of 3").waitFor({ timeout: 5000 });
  check("one aborted request for a set: the screen sent it again and moved on", once.seen() === 2, `${once.seen()} requests`);
  await once.stop();

  const always = await failNext(page, "**/stub-api/member/session/sets", 99, 500);
  for (let i = 0; i < 6; i++) await page.getByTestId("standin-good-rep").click();
  await page.getByTestId("session-stalled").waitFor({ timeout: 8000 });
  const text = (await page.locator("main").innerText()).replace(/\s+/g, " ");
  check("after four failed tries the screen says so calmly, with a way to try again", always.seen() === 4 && text.includes("The connection dropped. Your reps are kept.") && text.includes("Try again"), `${always.seen()} tries`);
  check("no raw error text, and nothing about resetting", !RAW.test(text) && !/SECRET|Reset the demo/.test(text));
  check("the reps are still on screen", (await page.getByTestId("rep-counter").innerText()) === "6");
  await page.screenshot({ path: shot("fix-2-stalled.png"), fullPage: true });
  await always.stop();
  await page.getByTestId("session-retry").click();
  await page.getByText("Exercise 3 of 3").waitFor({ timeout: 5000 });
  for (let i = 0; i < 6; i++) await page.getByTestId("standin-good-rep").click();
  await page.waitForURL((url) => url.pathname === "/scorecard"); // with or without the scorer query, kept since 9202f69
  await page.getByTestId("today-totals").waitFor();
  const totals = (await (await fetch(`${API}/member/scorecard`)).json()).today.totals.map((t) => t.detected);
  check("after trying again the session finished, and every rep counted once", JSON.stringify(totals) === "[6,6,6]", JSON.stringify(totals));
  await context.close();
}

// --- Finding 3: the scorecard recovers from failed reads -------------------------------------------
{
  console.log("\nFinding 3: the scorecard's read fails");
  await reset();
  const { context, page } = await member();
  const watcher = await context.newPage();
  await watcher.goto(`${BASE}/scorecard`);
  await watcher.getByTestId("no-session").waitFor();
  await toSession(page, null);
  const failing = await failNext(watcher, "**/stub-api/member/scorecard", 2, 500);
  await page.getByTestId("standin-good-rep").click();
  await page.getByTestId("end-session").click();
  await watcher.getByTestId("today-totals").waitFor({ timeout: 8000 });
  check("two failed reads after the session: the scorecard read again and shows today", failing.seen() >= 3 && (await watcher.getByTestId("no-session").count()) === 0, `${failing.seen()} reads`);
  check("no raw error text on the scorecard", !RAW.test(await watcher.locator("main").innerText()));
  await failing.stop();

  // Opening the scorecard when its first read fails.
  const fresh = await context.newPage();
  const first = await failNext(fresh, "**/stub-api/member/scorecard", 1, "abort");
  await fresh.goto(`${BASE}/scorecard`);
  await fresh.getByTestId("today-totals").waitFor({ timeout: 8000 });
  check("a failed first read: the scorecard still appears", first.seen() >= 2);
  await context.close();
}

// --- Finding 4: a failed poll blanks neither the circle page nor the mirrored frame -----------------
{
  console.log("\nFinding 4: a poll of the circle's view fails");
  await reset();
  const { context, page } = await member();
  const phone = await (await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage();
  await phone.goto(`${BASE}/circle/stub-circle-1`);
  await page.getByTestId("accept-slot").click();
  await page.getByTestId("invite-yes").click();
  await phone.getByTestId("circle-invitation").click();
  await phone.getByTestId("circle-joined").waitFor();
  const frame = page.frames().find((f) => f.url().includes("/circle/"));
  await page.frameLocator('[data-testid="mirrored-phone"]').getByTestId("circle-joined").waitFor();

  const onPhone = await failNext(phone, "**/stub-api/circle/**", 2, "abort");
  const inFrame = await failNext(page, "**/stub-api/circle/**", 2, 500);
  const [phoneTexts, frameTexts] = await Promise.all([watchText(phone, 3500), watchText(frame, 3500)]);
  check("the phone page kept its text through two failed polls", onPhone.seen() >= 3 && phoneTexts.length === 1 && phoneTexts[0] === "You joined. Jessica will see you are there. Cheer", JSON.stringify(phoneTexts));
  check("the mirrored frame kept its text through two failed polls", inFrame.seen() >= 3 && frameTexts.length === 1 && frameTexts[0] === "You joined. Jessica will see you are there. Cheer", JSON.stringify(frameTexts));
  await onPhone.stop();

  // Every poll failing for five seconds: the circle page still shows only its fixed text.
  const dead = await failNext(phone, "**/stub-api/circle/**", 99, "abort");
  const long = await watchText(phone, 5000);
  check("with every poll failing for 5 s the phone page shows the same fixed text and no other word", long.length === 1 && long[0] === "You joined. Jessica will see you are there. Cheer", JSON.stringify(long));
  await dead.stop();
  await phone.context().close();
  await context.close();
}

// --- Finding 5: no raw error text; "Reconnecting…" after several failures; detail in the console ----
{
  console.log("\nFinding 5: polls of the member's day fail, or do not match the contract");
  await reset();
  const { context, page, consoleErrors } = await member();
  await page.getByTestId("accept-slot").waitFor();
  // Since D-059 Today also reads the week once (its tiles) and the shell the scorecard once (its badge):
  // the baseline is taken once both have arrived, so only the failed polls can change the screen.
  await page.getByTestId("looked-free").waitFor();
  await page.getByTestId("nav-scorecard-badge").waitFor();
  const before = (await page.locator("main").innerText()).replace(/\s+/g, " ");

  const one = await failNext(page, "**/stub-api/member/today", 1, 500);
  let texts = await watchText(page.mainFrame(), 2500);
  check("one poll answered 500: the screen did not change at all", one.seen() >= 2 && texts.length === 1 && texts[0].includes(before.slice(0, 80)), `${texts.length} distinct texts`);
  await one.stop();

  let malformed = 2;
  await page.route("**/stub-api/member/today", (route) => (malformed-- > 0 ? route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ member: { firstName: 7 }, nonsense: true }) }) : route.continue()));
  texts = await watchText(page.mainFrame(), 3000);
  check("two answers that do not match the contract: the screen did not change, and no JSON was printed", texts.length === 1 && !texts.some((t) => RAW.test(t)), `${texts.length} distinct texts`);
  await page.unroute("**/stub-api/member/today");

  const dead = await failNext(page, "**/stub-api/member/today", 99, "abort");
  await page.getByTestId("reconnecting").waitFor({ timeout: 6000 });
  const during = (await page.locator("body").innerText()).replace(/\s+/g, " ");
  check('after several failures in a row: one small line "Reconnecting…", the data kept, no raw text', (await page.getByTestId("reconnecting").innerText()) === "Reconnecting…" && (await page.getByTestId("history-card").innerText()).includes("Tight neck") && !RAW.test(during));
  await page.screenshot({ path: shot("fix-5-reconnecting.png"), fullPage: true });
  await dead.stop();
  await page.getByTestId("reconnecting").waitFor({ state: "detached", timeout: 4000 });
  check("the line goes with the next good poll", true);
  check("the detail went to the console", consoleErrors.some((t) => t.includes("[tufi] reading the member's day failed")), `${consoleErrors.filter((t) => t.includes("[tufi]")).length} console lines`);
  await context.close();
}

// --- Finding 6: a poll in flight during a tap does not undo the tap ------------------------------------
{
  console.log("\nFinding 6: a slow poll that was sent before a tap");
  await reset();
  const { context, page } = await member();
  await page.getByTestId("accept-slot").waitFor();
  // Hold the next poll for 1.5 s and then answer it with what the server said before the tap.
  let held = 0;
  await page.route("**/stub-api/member/today", async (route) => {
    if (held > 0) return route.continue();
    held = 1;
    const stale = await (await fetch(`${API}/member/today`)).text();
    await new Promise((r) => setTimeout(r, 1500));
    held = 2;
    await route.fulfill({ status: 200, contentType: "application/json", body: stale });
  });
  while (held === 0) await page.waitForTimeout(50);
  const watching = page.evaluate(
    () =>
      new Promise((resolve) => {
        let reappeared = false;
        let suggested = false;
        const observer = new MutationObserver(() => {
          if (document.querySelector('[data-testid="invite-yes"]')) suggested = true;
          if (suggested && document.querySelector('[data-testid="accept-slot"]')) reappeared = true;
        });
        observer.observe(document.body, { childList: true, subtree: true });
        setTimeout(() => (observer.disconnect(), resolve({ reappeared, suggested })), 3500);
      }),
  );
  await page.getByTestId("accept-slot").click();
  const result = await watching;
  check("the stale answer arrived after the tap", held === 2);
  check("the tap's result stayed: the accept button never came back", result.suggested && !result.reappeared, JSON.stringify(result));
  check("the screen still shows the circle suggestion", (await page.getByTestId("invite-yes").count()) === 1);
  await context.close();
}

// --- Finding 7: refusals, messages, and double clicks -------------------------------------------------
{
  console.log("\nFinding 7: a tap that fails, a tap the server refuses, and two clicks at once");
  await reset();
  const { context, page } = await member();
  await page.getByTestId("accept-slot").waitFor();

  // A tap that fails (500): one fixed line, cleared by the next good poll without another tap.
  const failing = await failNext(page, "**/stub-api/member/slot/accept", 1, 500, "POST");
  await page.getByTestId("accept-slot").click();
  await page.getByTestId("tap-failed").waitFor({ timeout: 3000 });
  const line = await page.getByTestId("tap-failed").innerText();
  check("a failed tap shows one fixed line, not the server's message", line === "That did not go through. Please try again." && !/SECRET/.test(await page.locator("body").innerText()), line);
  await page.screenshot({ path: shot("fix-7-tap-failed.png"), fullPage: true });
  await page.getByTestId("tap-failed").waitFor({ state: "detached", timeout: 3000 });
  check("the line was cleared by the next good poll, with no further tap", (await page.getByTestId("accept-slot").count()) === 1);
  await failing.stop();

  // The state moved on elsewhere (another window accepted): the tap is refused with 409 and nothing is shown.
  let posts = 0;
  await page.route("**/stub-api/member/slot/accept", async (route) => {
    posts += 1;
    await post("/member/slot/accept"); // someone else got there first
    await route.continue(); // this one is now refused by the server with 409
  });
  await page.getByTestId("accept-slot").click();
  await page.getByTestId("invite-yes").waitFor({ timeout: 3000 });
  check("a tap refused because the state had moved on shows no error and the new state", posts === 1 && (await page.getByTestId("tap-failed").count()) === 0);
  await page.unroute("**/stub-api/member/slot/accept");

  // Two clicks in the same tick send one request.
  const invites = [];
  page.on("request", (r) => r.url().endsWith("/member/circle/invite") && invites.push(r.method()));
  await page.getByTestId("invite-yes").evaluate((button) => {
    button.click();
    button.click();
  });
  await page.getByTestId("start-session").waitFor({ timeout: 3000 });
  await page.waitForTimeout(500);
  check("two clicks in the same tick sent one request and showed no error", invites.length === 1 && (await page.getByTestId("tap-failed").count()) === 0, `${invites.length} request(s)`);
  await context.close();
}

await reset();
await browser.close();
finish();
