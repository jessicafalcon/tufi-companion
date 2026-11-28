// Task 2.4, done when: button presses log reps and finish a set
// (POST .../member/session/sets, then .../member/session/finish).
import { devices } from "@playwright/test";
import { BASE, check, finish, getJson, launch, reset, shot } from "./browser.mjs";

await reset();
const browser = await launch();
const laptop = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
const phone = await (await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage();
const posts = [];
laptop.on("response", (r) => {
  if (r.request().method() === "POST") posts.push(`${r.url().replace(`${BASE}/stub-api`, "")} ${r.status()}`);
});
const counter = () => laptop.getByTestId("rep-counter").innerText();
const press = async (testId, times = 1) => {
  for (let i = 0; i < times; i++) await laptop.getByTestId(testId).click();
};

// Up to the session, with the scorer chosen by the query parameter.
await laptop.goto(`${BASE}/?scorer=standin`);
await phone.goto(`${BASE}/circle/stub-circle-1`);
await laptop.getByTestId("accept-slot").click();
await laptop.getByTestId("invite-yes").click();
await phone.getByTestId("circle-invitation").click();
await laptop.getByTestId("with-you").waitFor();
await laptop.getByTestId("start-session").click();
await laptop.getByTestId("standin-panel").waitFor();
check("the session screen opened with ?scorer=standin", laptop.url().endsWith("/session?scorer=standin"), laptop.url());
check("POST /member/session/start answered 200", posts.includes("/member/session/start 200"));
check("no note about a missing scorer", (await laptop.getByTestId("scorer-note").count()) === 0);
check("first exercise, counter at 0", (await laptop.getByTestId("exercise-card").innerText()).includes("Lateral raise with a band") && (await counter()) === "0");

// Exercise 1: four good reps, one with a shrug, two good. Only the reps that met the form are counted (D-051).
await press("standin-good-rep", 4);
check("four presses, counter at 4", (await counter()) === "4");
check("no cue after good reps", (await laptop.getByTestId("cue").count()) === 0);
await press("standin-shrug-rep");
check("a rep with a shrug does not move the counter and shows one cue", (await counter()) === "4" && (await laptop.getByTestId("cue").count()) === 1, await laptop.getByTestId("cue").innerText());
await laptop.screenshot({ path: shot("2.4-1-cue.png"), fullPage: true });
check("no set sent before the target", !posts.some((p) => p.startsWith("/member/session/sets")));
await press("standin-good-rep");
check("five good reps of six: counter at 5, the set goes on", (await counter()) === "5" && (await laptop.getByTestId("exercise-card").innerText()).includes("Lateral raise with a band") && !posts.some((p) => p.startsWith("/member/session/sets")), await counter());
await press("standin-good-rep");
await laptop.getByText("Exercise 2 of 3").waitFor();
check("the sixth good rep ended the set: POST /member/session/sets 200", posts.filter((p) => p === "/member/session/sets 200").length === 1);
check("second exercise, counter back at 0, cue cleared", (await laptop.getByTestId("exercise-card").innerText()).includes("Band pull-apart") && (await counter()) === "0" && (await laptop.getByTestId("cue").count()) === 0);

// Exercise 2: three reps, a cheer from the phone, then "finish set".
await press("standin-good-rep", 3);
await phone.getByTestId("circle-cheer").click();
const cheered = Date.now();
await laptop.getByTestId("cheer").waitFor({ timeout: 5000 });
check("the cheer shows on the member's screen during the set", (await laptop.getByTestId("cheer").innerText()) === "Camille is cheering you on.", `${Date.now() - cheered} ms after the tap, driver time`);
await laptop.screenshot({ path: shot("2.4-2-cheer.png"), fullPage: true });
await laptop.getByTestId("finish-set").click();
await laptop.getByText("Exercise 3 of 3").waitFor();
check("finish set sent the second set", posts.filter((p) => p === "/member/session/sets 200").length === 2);

// Exercise 3: six reps end the set and the session.
await press("standin-good-rep", 6);
await laptop.waitForURL((url) => !url.pathname.startsWith("/session"));
check("the requests of the session, in order", posts.slice(posts.indexOf("/member/session/start 200")).join(", ") === "/member/session/start 200, /member/session/sets 200, /member/session/sets 200, /member/session/sets 200, /member/session/finish 200", posts.join(", "));

const card = await getJson("/member/scorecard");
check(
  "the server holds every rep: 7/6, 3/3, 6/6 detected/met the form",
  JSON.stringify(card.today.totals.map((t) => [t.detected, t.metForm, t.target])) === "[[7,6,6],[3,3,6],[6,6,6]]",
  JSON.stringify(card.today.totals),
);
check("the day is finished", (await getJson("/member/today")).day.state === "berries_awarded");
await phone.getByTestId("circle-showed-up").waitFor();
check("the phone shows the fixed text and no number", (await phone.locator("body").innerText()).trim() === "Jessica showed up today.");

// The camera scorer is joined now (D-309), so asking for the camera no longer falls back to the stand-in.

await reset();
await browser.close();
finish();
