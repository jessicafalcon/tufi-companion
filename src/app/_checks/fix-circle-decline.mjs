// The circle page's "Not now" button (D-049): it shows only while the invitation is open, one tap
// sends one decline, and the page is then empty, on the phone and in the mirrored frame.
//   NEXT_PUBLIC_API_BASE=/stub-api PORT=3002 npm run dev      then      node src/app/_checks/fix-circle-decline.mjs
import { devices } from "@playwright/test";
import { BASE, check, finish, getJson, launch, reset, shot } from "./browser.mjs";

const browser = await launch();
const words = async (page) => (await page.locator("body").innerText()).replace(/\s+/g, " ").trim();

async function open() {
  await reset();
  const laptop = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const phone = await (await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage();
  const declines = [];
  phone.on("request", (r) => r.method() === "POST" && r.url().endsWith("/decline") && declines.push(r.url().replace(BASE, "")));
  await laptop.goto(`${BASE}/`);
  await phone.goto(`${BASE}/circle/stub-circle-1`);
  const mirror = laptop.frameLocator('[data-testid="mirrored-phone"]');
  await laptop.getByTestId("accept-slot").click();
  await laptop.getByTestId("invite-yes").waitFor();
  return { laptop, phone, mirror, declines };
}
const close = async ({ laptop, phone }) => {
  await laptop.context().close();
  await phone.context().close();
};

console.log("One tap on \"Not now\"");
{
  const s = await open();
  const { laptop, phone, mirror, declines } = s;
  check("before the invitation there is no button", (await phone.getByTestId("circle-decline").count()) === 0 && (await words(phone)) === "");
  await laptop.getByTestId("invite-yes").click();
  await phone.getByTestId("circle-decline").waitFor();
  await mirror.getByTestId("circle-decline").waitFor();
  check("the phone shows the invitation, then \"Not now\" under it, and no other word", (await words(phone)) === "Free for ten minutes with Jessica? Not now", await words(phone));

  const box = async (id) => phone.getByTestId(id).boundingBox();
  const [invite, decline] = [await box("circle-invitation"), await box("circle-decline")];
  const style = (id) => phone.getByTestId(id).evaluate((e) => { const c = getComputedStyle(e); return `${c.backgroundColor} / ${c.fontSize}`; });
  const gap = Math.round(decline.y - (invite.y + invite.height));
  console.log(`     invitation: ${Math.round(invite.width)} x ${Math.round(invite.height)} px, ${await style("circle-invitation")}`);
  console.log(`     "Not now":  ${Math.round(decline.width)} x ${Math.round(decline.height)} px, ${await style("circle-decline")}; ${gap} px below the invitation`);
  check("\"Not now\" is under the invitation, with a gap, and is the smaller of the two", gap >= 16 && decline.height < invite.height);
  check("the invitation is filled and \"Not now\" is not", (await style("circle-invitation")).split(" / ")[0] !== (await style("circle-decline")).split(" / ")[0]);
  // A thumb that lands in the middle of the invitation, or anywhere on it, accepts and does not decline.
  const hit = (x, y) => phone.evaluate(([px, py]) => document.elementFromPoint(px, py)?.closest("button")?.dataset.testid ?? null, [x, y]);
  check("the bottom edge of the invitation still belongs to the invitation", (await hit(invite.x + invite.width / 2, invite.y + invite.height - 1)) === "circle-invitation");
  check("the middle of the gap belongs to neither button", (await hit(invite.x + invite.width / 2, invite.y + invite.height + gap / 2)) === null);
  await phone.screenshot({ path: shot("decline-1-invited-phone.png") });
  await laptop.screenshot({ path: shot("decline-2-invited-laptop.png"), fullPage: true });

  // Two taps in the same instant: the second is ignored while the first is being sent.
  await phone.getByTestId("circle-decline").evaluate((b) => { b.click(); b.click(); });
  await phone.getByTestId("circle-decline").waitFor({ state: "detached" });
  await phone.waitForTimeout(1500);
  check("one decline was sent", declines.length === 1 && declines[0] === "/stub-api/circle/stub-circle-1/decline", JSON.stringify(declines));
  check("the phone page is then empty", (await words(phone)) === "" && (await phone.locator("main button").count()) === 0, `words "${await words(phone)}", ${await phone.locator("main button").count()} buttons`);
  await mirror.getByTestId("circle-decline").waitFor({ state: "detached" });
  check("the mirrored frame on the member's screen is empty too", (await mirror.locator("body").innerText()).trim() === "");
  await laptop.getByTestId("circle-status-Camille").getByText("declined").waitFor();
  check("the member's screen lists her as declined, as before this change", (await laptop.getByTestId("circle-status-Camille").innerText()) === "declined");
  check("the other two are still asked, waiting", (await laptop.getByText("asked, waiting").count()) === 2);
  const view = await getJson("/circle/stub-circle-1");
  check("the circle's view says declined", view.invitation === "declined", JSON.stringify(view));
  await phone.screenshot({ path: shot("decline-3-declined-phone.png") });
  await laptop.screenshot({ path: shot("decline-4-declined-laptop.png"), fullPage: true });
  await phone.reload();
  await phone.waitForTimeout(1500);
  check("reloaded, the page is still empty", (await words(phone)) === "");
  await close(s);
}

console.log("\nA decline that fails, and one that is refused");
{
  const s = await open();
  const { laptop, phone, declines } = s;
  await laptop.getByTestId("invite-yes").click();
  await phone.getByTestId("circle-decline").waitFor();
  await phone.route("**/circle/stub-circle-1/decline", (route) => route.abort());
  await phone.getByTestId("circle-decline").click();
  await phone.waitForTimeout(1500);
  check("a decline that does not get through adds no word: the invitation and the button stay", (await words(phone)) === "Free for ten minutes with Jessica? Not now" && declines.length === 1, await words(phone));
  check("and the button can be tapped again", await phone.getByTestId("circle-decline").isEnabled());
  await phone.unroute("**/circle/stub-circle-1/decline");
  await phone.route("**/circle/stub-circle-1/decline", (route) => route.fulfill({ status: 500, contentType: "application/json", body: '{"error":{"code":"server_error","message":"boom"}}' }));
  await phone.getByTestId("circle-decline").click();
  await phone.waitForTimeout(1500);
  check("a decline answered 500 adds no word either", (await words(phone)) === "Free for ten minutes with Jessica? Not now", await words(phone));
  await phone.unroute("**/circle/stub-circle-1/decline");

  // Refused: the invitation was accepted from elsewhere just before the tap (409).
  await phone.route("**/stub-api/circle/stub-circle-1", (route) => (route.request().method() === "GET" ? route.abort() : route.continue()));
  await fetch(`${BASE}/stub-api/circle/stub-circle-1/accept`, { method: "POST" });
  // The page has not read the new state yet, so the button is still there: the tap is answered 409.
  const answered = phone.waitForResponse((r) => r.url().endsWith("/decline"));
  await phone.getByTestId("circle-decline").click();
  check("the server refuses the decline with 409", (await answered).status() === 409 && declines.length === 3, `${declines.length} declines sent in this part`);
  await phone.unroute("**/stub-api/circle/stub-circle-1");
  await phone.getByTestId("circle-joined").waitFor();
  check("a refused decline shows the state as it is, and no other word", (await words(phone)) === "You joined. Jessica will see you are there. Cheer", await words(phone));
  check("the circle's view still says joined", (await getJson("/circle/stub-circle-1")).invitation === "joined");
  await close(s);
}

await browser.close();
finish();
