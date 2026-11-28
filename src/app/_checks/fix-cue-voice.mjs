// The voice that says the cue (D-212), in Google Chrome itself (the bundled Chromium has no voices).
// Nothing is heard while this runs: before the page loads, `speechSynthesis.speak` is wrapped so
// every utterance has volume 0, and what the page asked for is written down. The browser's real
// synthesis still runs, so `started` below means Chrome accepted the utterance and began it.
// The scorer is the stand-in with ?voice=on: the camera scorer needs a person in front of a camera.
import { chromium } from "@playwright/test";
import { BASE, check, finish, launch, reset, shot } from "./browser.mjs";

const spy = () => {
  window.__voice = [];
  const speech = window.speechSynthesis;
  if (!speech) return;
  const speak = speech.speak.bind(speech);
  const cancel = speech.cancel.bind(speech);
  speech.speak = (u) => {
    const entry = { text: u.text, voice: u.voice?.name ?? null, localService: u.voice?.localService ?? null, lang: u.lang, event: "none yet" };
    window.__voice.push(entry);
    u.volume = 0;
    u.addEventListener("start", () => (entry.event = "started"));
    u.addEventListener("error", (e) => (entry.event = `error: ${e.error}`));
    speak(u);
  };
  speech.cancel = () => {
    window.__voice.push({ cancel: true });
    cancel();
  };
};

let browser;
let which = "Google Chrome";
try {
  browser = await chromium.launch({ channel: "chrome", headless: true });
} catch {
  which = "the bundled Chromium (Google Chrome was not found)";
  browser = await launch();
}

async function toSession(query) {
  await reset();
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  await page.addInitScript(spy);
  const requests = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.goto(`${BASE}/${query}`);
  await page.getByTestId("accept-slot").click();
  await page.getByTestId("start-without").click();
  await page.getByTestId("standin-panel").waitFor();
  const spoken = async () => (await page.evaluate(() => window.__voice)).filter((v) => !v.cancel);
  const all = () => page.evaluate(() => window.__voice);
  return { page, spoken, all, requests };
}

// 1. The stand-in with ?voice=on.
{
  const { page, spoken, all, requests } = await toSession("?scorer=standin&voice=on");
  console.log(`browser: ${which}, ${await page.evaluate(() => navigator.userAgent.match(/Chrome\/[\d.]+/)?.[0])}`);
  // The page itself asked for the voices when the scorer started. How long until Chrome has them:
  const t0 = Date.now();
  await page.waitForFunction(() => speechSynthesis.getVoices().length > 0, null, { timeout: 5000 }).catch(() => {});
  console.log(`voices listed ${Date.now() - t0} ms after the stand-in's buttons appeared`);
  const voices = await page.evaluate(() => speechSynthesis.getVoices().map((v) => ({ name: v.name, lang: v.lang, local: v.localService, default: v.default })));
  const english = voices.filter((v) => /^en([-_]|$)/i.test(v.lang));
  console.log(`voices offered: ${voices.length}; English: ${english.length}, of which on-device: ${english.filter((v) => v.local).length}, not on-device: ${english.filter((v) => !v.local).map((v) => v.name).join(", ") || "none"}`);
  console.log(`the browser's default voice: ${voices.filter((v) => v.default).map((v) => `${v.name} [${v.lang}] on-device=${v.local}`).join(", ") || "none"}`);
  check("the session screen kept ?voice=on from the slot screen", page.url().endsWith("/session?scorer=standin&voice=on"), page.url());

  await page.getByTestId("standin-good-rep").click();
  check("a good rep: nothing said", (await spoken()).length === 0);
  await page.getByTestId("standin-shrug-rep").click();
  await page.getByTestId("cue").waitFor();
  const cue = await page.getByTestId("cue").innerText();
  await page.waitForTimeout(500);
  let said = await spoken();
  check("a rep with a shrug: the cue on screen is said, once", said.length === 1 && said[0].text === cue, JSON.stringify(said));
  check("with an on-device English voice", said[0]?.localService === true && /^en([-_]|$)/i.test(said[0]?.lang ?? ""), `${said[0]?.voice} [${said[0]?.lang}]`);
  check("Chrome began saying it", said[0]?.event === "started", said[0]?.event);
  await page.screenshot({ path: shot("fix-cue-voice-1-cue.png"), fullPage: true });
  await page.waitForTimeout(1200);
  check("the cue staying on screen is not said again", (await spoken()).length === 1);
  await page.getByTestId("standin-shrug-rep").click();
  await page.waitForTimeout(500);
  said = await spoken();
  check("the same cue for the next rep is said again", said.length === 2 && said[1].text === cue && said[1].event === "started", JSON.stringify(said[1]));
  await page.getByTestId("standin-good-rep").click();
  await page.getByTestId("cue").waitFor({ state: "detached" });
  check("a good rep clears the cue and stops the voice", (await all()).at(-1)?.cancel === true && (await spoken()).length === 2);
  check("the counter is at 2: the two good reps, not the two with a shrug (D-051)", (await page.getByTestId("rep-counter").innerText()) === "2");
  const elsewhere = requests.filter((u) => !u.startsWith(BASE));
  check("no request left for anywhere but the app", elsewhere.length === 0, elsewhere.join(", "));
  await page.context().close();
}

// 2. The stand-in without ?voice: silent, as in the demo test.
{
  const { page, all } = await toSession("?scorer=standin");
  await page.getByTestId("standin-shrug-rep").click();
  await page.getByTestId("cue").waitFor();
  await page.waitForTimeout(500);
  check("stand-in, no ?voice: the cue shows, and neither speak() nor cancel() is ever called", (await all()).length === 0, JSON.stringify(await all()));
  await page.context().close();
}

// 3. A browser with no speech synthesis at all: the session runs as before.
{
  await reset();
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    Object.defineProperty(window, "speechSynthesis", { value: undefined, configurable: true });
  });
  await page.goto(`${BASE}/?scorer=standin&voice=on`);
  await page.getByTestId("accept-slot").click();
  await page.getByTestId("start-without").click();
  await page.getByTestId("standin-shrug-rep").click();
  await page.getByTestId("cue").waitFor();
  check("no speechSynthesis: the cue shows, the counter stays at 0, no error on the page", (await page.evaluate(() => window.speechSynthesis)) === undefined && (await page.getByTestId("rep-counter").innerText()) === "0" && errors.length === 0, errors.join("; "));
  await page.context().close();
}

// 4. A synthesis whose speak() throws.
{
  await reset();
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.addInitScript(() => {
    window.__thrown = 0;
    window.speechSynthesis.speak = () => {
      window.__thrown += 1;
      throw new Error("speak broke");
    };
  });
  await page.goto(`${BASE}/?scorer=standin&voice=on`);
  await page.getByTestId("accept-slot").click();
  await page.getByTestId("start-without").click();
  await page.getByTestId("standin-shrug-rep").click();
  await page.getByTestId("cue").waitFor();
  await page.getByTestId("standin-shrug-rep").click();
  check("speak() throws: it was called and threw, the cue shows, the counter stays at 0, no error on the page", (await page.evaluate(() => window.__thrown)) === 2 && (await page.getByTestId("rep-counter").innerText()) === "0" && errors.length === 0, `thrown ${await page.evaluate(() => window.__thrown)}; ${errors.join("; ")}`);
  await page.context().close();
}

await browser.close();
finish();
