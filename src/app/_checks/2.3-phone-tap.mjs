// Task 2.3, done when: a tap on the phone page shows on the main screen within a second.
// The member's screen (laptop) and the circle member's page (phone) are two separate browsers.
import { devices } from "@playwright/test";
import { BASE, check, finish, launch, reset, shot } from "./browser.mjs";

const browser = await launch();
const RUNS = 10;
const times = [];

for (let run = 1; run <= RUNS; run++) {
  await reset();
  const laptop = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const phone = await (await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage();
  await laptop.goto(`${BASE}/`);
  await phone.goto(`${BASE}/circle/stub-circle-1`);
  const mirror = laptop.frameLocator('[data-testid="mirrored-phone"]');

  await laptop.getByTestId("accept-slot").click();
  await laptop.getByTestId("invite-yes").waitFor();
  if (run === 1) {
    check("before yes, the phone page is empty", (await phone.locator("body").innerText()).trim() === "");
    check("before yes, the mirrored frame is empty", (await mirror.locator("body").innerText()).trim() === "");
  }
  await laptop.getByTestId("invite-yes").click();
  await phone.getByTestId("circle-invitation").waitFor();
  await mirror.getByTestId("circle-invitation").waitFor();
  if (run === 1) {
    check("the phone shows the invitation and, under it, the decline button", (await phone.locator("body").innerText()).replace(/\s+/g, " ").trim() === "Free for ten minutes with Jessica? Not now");
    await laptop.screenshot({ path: shot("2.3-1-invited-laptop.png"), fullPage: true });
    await phone.screenshot({ path: shot("2.3-2-invited-phone.png") });
  }

  // The times are taken inside the pages, so the browser driver's own delays are not counted:
  // from the click event on the phone to the moment the text is in the laptop's page.
  await phone.evaluate(() => document.addEventListener("click", () => (window.__tappedAt = Date.now()), true));
  const seen = (frame, testId, text) =>
    frame.evaluate(
      ([id, wanted]) =>
        new Promise((resolve) => {
          const look = () => {
            const found = [...document.querySelectorAll(`[data-testid="${id}"]`)].some((e) => e.textContent.includes(wanted));
            if (found) resolve(Date.now());
            return found;
          };
          if (!look()) new MutationObserver(() => look()).observe(document.body, { childList: true, subtree: true, characterData: true });
        }),
      [testId, text],
    );
  const statusSeen = seen(laptop.mainFrame(), "circle-status-Camille", "joined");
  const mirrorSeen = seen(laptop.frames().find((f) => f.url().includes("/circle/")), "circle-joined", "You joined");
  // Spread the taps over the polling second, so the worst case is seen.
  await laptop.waitForTimeout(run * 97);
  await phone.getByTestId("circle-invitation").click();
  const tapped = await phone.evaluate(() => window.__tappedAt);
  const [status, mirrored] = [(await statusSeen) - tapped, (await mirrorSeen) - tapped];
  times.push({ status, mirrored });
  console.log(`run ${run}: tap on the phone -> "joined" on the member's screen after ${status} ms, in the mirrored frame after ${mirrored} ms`);

  if (run === 1) {
    check("the member's screen says who is with her", (await laptop.getByTestId("with-you").innerText()) === "Camille is with you.");
    check("the phone shows joined and the cheer button", (await phone.locator("body").innerText()).replace(/\s+/g, " ").trim() === "You joined. Jessica will see you are there. Cheer");
    check("the other two are still asked, waiting", (await laptop.getByText("asked, waiting").count()) === 2);
    await laptop.screenshot({ path: shot("2.3-3-joined-laptop.png"), fullPage: true });
    await phone.screenshot({ path: shot("2.3-4-joined-phone.png") });
  }
  await laptop.context().close();
  await phone.context().close();
}

const worst = Math.max(...times.flatMap((t) => [t.status, t.mirrored]));
check(`in ${RUNS} runs the tap showed on the main screen within a second`, worst <= 1000, `slowest ${worst} ms`);
await browser.close();
finish();
