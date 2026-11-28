// D-048: a reloaded session screen reads GET /member/session and carries on at the first set not yet recorded.
// Runs against the fake at /stub-api, NOT the real route (the backend lane builds it).
import { API, BASE, check, finish, getJson, launch, reset, shot } from "./browser.mjs";

const browser = await launch();
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const laptop = await context.newPage();
const requests = [];
laptop.on("response", (r) => {
  const path = r.url().replace(API, "");
  if (r.url().startsWith(API) && path.startsWith("/member/session")) requests.push(`${r.request().method()} ${path} ${r.status()}`);
});
const counter = () => laptop.getByTestId("rep-counter").innerText();
const press = async (times) => {
  for (let i = 0; i < times; i++) await laptop.getByTestId("standin-good-rep").click();
};
const toSession = async () => {
  await reset();
  await laptop.goto(`${BASE}/?scorer=standin`);
  await laptop.getByTestId("accept-slot").click();
  await laptop.getByTestId("start-without").click();
  await laptop.getByTestId("standin-panel").waitFor();
};

console.log("A reload in the middle of the second exercise");
await toSession();
await press(6);
await laptop.getByText("Exercise 2 of 3").waitFor();
await press(2);
check("before the reload: exercise 2, two reps on the counter", (await counter()) === "2");
requests.length = 0;
await laptop.reload();
await laptop.getByTestId("standin-panel").waitFor();
check("the screen read the running session and started no second one", requests.join(", ") === "GET /member/session 200", requests.join(", "));
check("it carries on at exercise 2 of 3", (await laptop.getByTestId("exercise-position").innerText()) === "Exercise 2 of 3" && (await laptop.getByTestId("exercise-card").innerText()).includes("Band pull-apart"));
check("the two reps of the unfinished set are lost: the counter is at 0", (await counter()) === "0");
check("the 'already running' line is not shown", (await laptop.getByTestId("session-refused").count()) === 0);
await laptop.screenshot({ path: shot("fix-resume-1-after-reload.png"), fullPage: true });

console.log("\nLeaving for the main screen and coming back");
await press(3);
await laptop.goto(`${BASE}/?scorer=standin`);
await laptop.getByTestId("open-session").click();
await laptop.getByTestId("standin-panel").waitFor();
check("'Go to the session' carries on at exercise 2 of 3", (await laptop.getByTestId("exercise-position").innerText()) === "Exercise 2 of 3");

console.log("\nA reload that asks for the camera, in a session started with the stand-in");
await laptop.goto(`${BASE}/session?scorer=camera`);
await laptop.getByTestId("exercise-card").waitFor();
await laptop.getByTestId("standin-panel").waitFor();
check("the stand-in's buttons are shown, and no camera panel", (await laptop.getByTestId("camera-panel").count()) === 0);

console.log("\nThe session can be finished after the reload");
await press(6);
await laptop.getByText("Exercise 3 of 3").waitFor();
await press(6);
await laptop.waitForURL((url) => url.pathname === "/scorecard");
const card = await getJson("/member/scorecard");
check("the server holds 6, 6 and 6 reps: the reps before the reload count, the lost ones do not", JSON.stringify(card.today.totals.map((t) => t.detected)) === "[6,6,6]", JSON.stringify(card.today.totals));
check("the day is finished", (await getJson("/member/today")).day.state === "berries_awarded");

console.log("\nA reload after the last set was sent and before the finish");
await toSession();
await press(6);
await laptop.getByText("Exercise 2 of 3").waitFor();
await press(6);
await laptop.getByText("Exercise 3 of 3").waitFor();
// The finish is lost once: the set reaches the server, the screen is reloaded before the finish does.
let dropped = 0;
await laptop.route(`${API}/member/session/finish`, (route) => {
  dropped += 1;
  return route.abort();
});
await press(6);
await laptop.getByTestId("session-stalled").waitFor({ timeout: 10000 });
await laptop.unroute(`${API}/member/session/finish`);
const before = await getJson("/member/session");
check("every set is recorded and the session is still running", before !== null && before.recordedSets.length === 3 && dropped === 4, `${before?.recordedSets.length} sets, ${dropped} lost finishes`);
requests.length = 0;
await laptop.reload();
await laptop.waitForURL((url) => url.pathname === "/scorecard");
check("the reloaded screen finished the session and went to the scorecard", requests.join(", ") === "GET /member/session 200, POST /member/session/finish 200", requests.join(", "));
check("the day is finished", (await getJson("/member/today")).day.state === "berries_awarded");
check("no session is running any more: the route answers null", (await getJson("/member/session")) === null);

await reset();
await browser.close();
finish();
