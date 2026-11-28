// Task 3.8, the screens' part. Done when: a flagged rep replays as a moving figure (D-219: a body with guidance) on the
// reviewer page, no image is stored, and with the opt-in off no joint positions are sent.
// It drives the stand-in scorer, whose trace is a made-up figure (D-215): the camera scorer's trace
// is the scorer lane's part.
//
// Against the fake:
//   NEXT_PUBLIC_API_BASE=/stub-api PORT=3002 npm run dev      then      node src/app/_checks/3.8-trace.mjs
// Against the real routes (it RESETS the database the server uses: never the demo's):
//   DATABASE_URL=... DEMO_RESET_ENABLED=true DEMO_KEY=local-demo-key MODEL_PROVIDER=recorded CALENDAR_DRIVER=fixture SCORER_DEFAULT=standin PORT=3003 npm run dev
//   then      BASE_URL=http://localhost:3003 REAL_KEY=local-demo-key node src/app/_checks/3.8-trace.mjs
import { BASE, check, finish, launch, shot } from "./browser.mjs";

const REAL = process.env.REAL_KEY ?? null;
const KEY = REAL ?? "stub";
const PREFIX = REAL ? "/api" : "/stub-api";
const TAG = REAL ? "real" : "stub";
const post = (path, body) => fetch(`${BASE}${PREFIX}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const resetDemo = async () => {
  const r = await post("/demo/reset", { key: KEY });
  if (!r.ok) throw new Error(`reset failed: ${r.status}`);
};
const words = async (locator) => (await locator.innerText()).replace(/\s+/g, " ").trim();

const browser = await launch();
console.log(`Against ${BASE}${PREFIX}: ${REAL ? "the real routes" : "the fake"}\n`);

async function signIn(page, role) {
  await page.goto(`${BASE}/demo`);
  if (!(await page.getByTestId(`open-${role}`).count())) {
    await page.getByTestId("demo-key").fill(KEY);
    await page.getByTestId("demo-key").press("Enter");
  }
  await page.getByTestId(`open-${role}`).click();
  await page.waitForURL(`${BASE}${role === "member" ? "/" : "/reviewer"}`);
}

/** In the page, with its cookie: what a route answers. */
const read = (page, path) =>
  page.evaluate(async (url) => {
    const r = await fetch(url, { cache: "no-store" });
    return { status: r.status, body: await r.json().catch(() => null) };
  }, `${PREFIX}${path}`);

/**
 * The member sets the trace setting on the routine card, then does a stand-in session: one rep
 * with a shrug and one good rep in the first exercise, one good rep in each of the others.
 * Returns the text of every request body the session sent.
 */
async function memberSession(optIn) {
  const context = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await context.newPage();
  const sent = [];
  const answers = [];
  page.on("request", (r) => r.method() === "POST" && r.url().includes("/member/") && sent.push({ path: r.url().replace(`${BASE}${PREFIX}`, ""), text: r.postData() ?? "" }));
  page.on("response", (r) => r.request().method() === "POST" && answers.push(`${r.url().replace(`${BASE}${PREFIX}`, "")} ${r.status()}`));
  await signIn(page, "member");
  // The trace setting is on the routine page since D-059 (D-237); the session starts from Today.
  await page.goto(`${BASE}/routine`);
  const box = page.getByTestId("trace-opt-in");
  await box.waitFor();
  // Tick, untick, and leave it as wanted: every change goes through POST /member/trace-opt-in.
  if ((await box.isChecked()) === optIn) {
    await box.click();
    await page.waitForFunction((want) => document.querySelector('[data-testid="trace-opt-in"]').checked === want, !optIn);
  }
  await box.click();
  await page.waitForFunction((want) => document.querySelector('[data-testid="trace-opt-in"]').checked === want, optIn);
  const today = await read(page, "/member/today");
  check(`the tick box on the routine card set the setting ${optIn ? "on" : "off"}: POST /member/trace-opt-in 200, and GET /member/today says so`, answers.includes("/member/trace-opt-in 200") && today.body.routine.traceOptIn === optIn, `traceOptIn: ${today.body.routine.traceOptIn}`);

  await page.goto(`${BASE}/?scorer=standin`);
  await page.getByTestId("accept-slot").click();
  await page.getByTestId("start-without").click();
  await page.getByTestId("standin-panel").waitFor();
  await page.getByTestId("standin-shrug-rep").click();
  await page.getByTestId("cue").waitFor();
  await page.getByTestId("standin-good-rep").click();
  await page.getByTestId("finish-set").click();
  await page.getByText("Exercise 2 of 3").waitFor();
  await page.getByTestId("standin-good-rep").click();
  await page.getByTestId("finish-set").click();
  await page.getByText("Exercise 3 of 3").waitFor();
  await page.getByTestId("standin-good-rep").click();
  await page.getByTestId("finish-set").click();
  await page.waitForURL((url) => url.pathname.startsWith("/scorecard"));
  const session = sent.filter((r) => r.path.startsWith("/member/session/"));
  check("the session sent three sets and finished", answers.filter((a) => a === "/member/session/sets 200").length === 3 && answers.includes("/member/session/finish 200"), session.map((r) => r.path.replace("/member/session/", "")).join(", "));
  return { context, page, session };
}

async function openReviewer() {
  const context = await browser.newContext({ viewport: { width: 1280, height: 1000 } });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await signIn(page, "reviewer");
  await page.getByTestId("flagged-reps").waitFor();
  await page.evaluate(() => (window.__loadedOnce = true)); // Lost if the page is ever reloaded.
  return { context, page, errors };
}

const frameNumber = async (page) => Number((await words(page.getByTestId("trace-frame"))).match(/^Frame (\d+) of \d+$/)?.[1]);
/** The moving figure's parts (D-219), each as its name and its shape's numbers. */
const figure = (page) =>
  page.getByTestId("trace-figure").evaluate((svg) =>
    [...svg.querySelectorAll('[data-layer="figure"] [data-part]')].map((el) => `${el.getAttribute("data-part")}${el.getAttribute("data-tinted") ? "*" : ""} ${el.getAttribute("d") ?? `${el.getAttribute("cx")} ${el.getAttribute("cy")}`}`.slice(0, 48)).join(" | "),
  );
/** What the figure is made of: the parts of each layer, the guide line, and anything that is not an SVG shape. */
const anatomy = (page) =>
  page.getByTestId("trace-figure").evaluate((svg) => ({
    parts: [...svg.querySelectorAll('[data-layer="figure"] [data-part]')].map((el) => el.getAttribute("data-part")),
    tinted: [...svg.querySelectorAll('[data-layer="figure"] [data-tinted="true"]')].map((el) => el.getAttribute("data-part")),
    ghost: [...svg.querySelectorAll('[data-layer="first-frame"] [data-part]')].length,
    ghostTinted: svg.querySelectorAll('[data-layer="first-frame"] [data-tinted]').length,
    guide: svg.querySelectorAll('line[data-layer="guide"][stroke-dasharray]').length,
    lines: svg.querySelectorAll("line").length,
    dots: svg.querySelectorAll("circle").length,
    other: [...svg.querySelectorAll("*")].filter((el) => !["g", "path", "ellipse", "line"].includes(el.tagName)).map((el) => el.tagName),
    label: svg.getAttribute("aria-label"),
  }));

// --- The setting on: the flagged rep carries its trace, and the reviewer page replays it --------
console.log("Opt-in on");
{
  await resetDemo();
  const member = await memberSession(true);
  const sets = member.session.filter((r) => r.path === "/member/session/sets").map((r) => JSON.parse(r.text));
  const reps = sets.flatMap((s) => s.reps);
  const traced = reps.filter((r) => "trace" in r);
  check("the sets carried four reps; only the rep with a shrug has a trace", reps.length === 4 && traced.length === 1 && traced[0].faults[0]?.checkpointId === "shrug", `reps with a trace: ${traced.length} of ${reps.length}`);
  const trace = traced[0]?.trace;
  const numbersOnly = trace && Object.keys(trace).sort().join() === "fps,frames" && trace.frames.every((f) => Object.keys(f).sort().join() === "points,t" && f.points.every((p) => p.length === 2 && p.every((n) => typeof n === "number")));
  check("the trace is numbers only: fps, and per frame a time and pairs of coordinates", numbersOnly === true, trace ? `${trace.frames.length} frames, ${trace.frames[0].points.length} points each, ${trace.fps} fps` : "no trace");

  const reviewer = await openReviewer();
  const { page } = reviewer;
  await page.getByTestId("flagged-rep").first().waitFor({ timeout: 5000 });
  const listed = await read(page, "/reviewer/flagged-reps");
  check("GET /reviewer/flagged-reps returned that one rep", listed.status === 200 && listed.body.length === 1 && listed.body[0].repId === traced[0].repId, JSON.stringify(listed.body));
  check("the reviewer page lists one flagged rep: exercise, checkpoint, how far off", (await page.getByTestId("flagged-rep").count()) === 1, await words(page.getByTestId("flagged-rep").first()));
  check("no figure before a rep is chosen", (await page.getByTestId("trace-figure").count()) === 0);
  const queueBefore = await words(page.locator("main").first().locator('[data-testid="queue-empty"], [data-testid="request-card"]').first());

  // A trace that fails to load: one line, and the queue above stays.
  await page.route(/\/reviewer\/reps\/[^/]+\/trace$/, (route) => route.fulfill({ status: 500, contentType: "application/json", body: '{"error":{"code":"server_error","message":"boom"}}' }));
  await page.getByTestId(`show-trace-${traced[0].repId}`).click();
  await page.getByTestId("trace-failed").waitFor();
  const queueAfter = await words(page.locator("main").first().locator('[data-testid="queue-empty"], [data-testid="request-card"]').first());
  check("a trace that fails to load is one fixed line, with no figure", (await words(page.getByTestId("trace-failed"))) === "This trace could not be loaded." && (await page.getByTestId("trace-figure").count()) === 0);
  check("the queue above it is as it was, and the list stays", queueAfter === queueBefore && (await page.getByTestId("flagged-rep").count()) === 1 && reviewer.errors.length === 0, `queue: "${queueAfter.slice(0, 60)}"`);
  await page.unroute(/\/reviewer\/reps\/[^/]+\/trace$/);

  // The replay.
  await page.getByTestId(`show-trace-${traced[0].repId}`).click();
  await page.getByTestId("trace-figure").waitFor();
  const started = Date.now();
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="trace-frame"]').textContent.match(/\d+/)[0]) >= 4);
  const early = { frame: await frameNumber(page), lines: await figure(page) };
  await page.screenshot({ path: shot(`3.8-${TAG}-1-replay-early.png`), fullPage: true });
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="trace-frame"]').textContent.match(/\d+/)[0]) >= 14);
  const middle = { frame: await frameNumber(page), lines: await figure(page) };
  await page.screenshot({ path: shot(`3.8-${TAG}-2-replay-middle.png`), fullPage: true });
  check("the figure moves: the frame number grows and the body's parts change place", middle.frame > early.frame && middle.lines !== early.lines && early.lines.split(" | ").length === 8, `frame ${early.frame} -> ${middle.frame}`);
  const body = await anatomy(page);
  check("a human figure: torso, neck, shoulders, four arm parts and a head; no joint dot, no stick", JSON.stringify(body.parts) === JSON.stringify(["torso", "neck", "shoulders", "leftUpperArm", "leftForearm", "rightUpperArm", "rightForearm", "head"]) && body.dots === 0 && body.lines === 1 && body.other.length === 0, JSON.stringify(body));
  check("the guidance for a shrug: the first frame faint behind it, untinted; the shoulders and neck tinted; one dashed line", body.ghost === 8 && body.ghostTinted === 0 && JSON.stringify(body.tinted.sort()) === '["neck","shoulders"]' && body.guide === 1 && body.label === "Figure of the rep");
  const caption = await words(page.getByTestId("trace-caption"));
  check("a caption under the figure names the checkpoint with the cue the route gave", caption === `shrug: ${listed.body[0].cue}` && typeof listed.body[0].cue === "string", caption);
  console.log(`     frame ${early.frame}: ${early.lines}`);
  console.log(`     frame ${middle.frame}: ${middle.lines}`);
  await page.getByText(`Frame ${trace.frames.length} of ${trace.frames.length}`).waitFor({ timeout: 6000 });
  const took = Date.now() - started;
  const own = trace.frames.at(-1).t - trace.frames[0].t;
  check("it plays at the trace's own timing and stops on the last frame", Math.abs(took - own) < 700 && (await words(page.getByTestId("trace-play-pause"))) === "Play", `the trace is ${own} ms long; the replay took ${took} ms (driver time)`);

  await page.getByTestId("trace-replay").click();
  await page.waitForFunction(() => Number(document.querySelector('[data-testid="trace-frame"]').textContent.match(/\d+/)[0]) >= 6);
  await page.getByTestId("trace-play-pause").click();
  const paused = await frameNumber(page);
  await page.waitForTimeout(500);
  check("replay starts again from the first frame, and pause holds the frame", paused >= 6 && paused < trace.frames.length && (await frameNumber(page)) === paused && (await words(page.getByTestId("trace-play-pause"))) === "Play", `paused at frame ${paused}`);
  await page.getByTestId("trace-play-pause").click();
  await page.getByText(`Frame ${trace.frames.length} of ${trace.frames.length}`).waitFor({ timeout: 6000 });
  check("play carries on to the last frame", (await frameNumber(page)) === trace.frames.length);

  // The same trace as if it had been flagged for the raise's range: the list's answer is rewritten in
  // this browser only, with the lateral raise's own cue for that checkpoint.
  const RANGE_CUE = "Stop when your hands reach shoulder height.";
  await page.route(/\/reviewer\/flagged-reps$/, async (route) => {
    const answer = await (await route.fetch()).json();
    await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(answer.map((r) => ({ ...r, checkpointId: "range", cue: RANGE_CUE }))) });
  });
  await page.getByText(`range: ${RANGE_CUE}`).waitFor({ timeout: 5000 });
  const ranged = await anatomy(page);
  const guideY = await page.getByTestId("trace-figure").evaluate((svg) => {
    const l = svg.querySelector('line[data-layer="guide"]');
    return { y1: l.getAttribute("y1"), y2: l.getAttribute("y2"), x1: l.getAttribute("x1") };
  });
  check("for the range: the arms tinted, and the dashed line level across the frame", JSON.stringify(ranged.tinted.sort()) === '["leftForearm","leftUpperArm","rightForearm","rightUpperArm"]' && guideY.y1 === guideY.y2 && guideY.x1 === "0", JSON.stringify(guideY));
  await page.screenshot({ path: shot(`3.8-${TAG}-2b-replay-range.png`), fullPage: true });
  await page.unroute(/\/reviewer\/flagged-reps$/);
  await page.getByText(`shrug: ${listed.body[0].cue}`).waitFor({ timeout: 5000 });

  const media = await page.evaluate(() => document.querySelectorAll("img, video, canvas, image, picture, object, embed").length);
  check("the page holds no image, no video and no canvas: the figure is SVG shapes", media === 0 && (await page.getByTestId("trace-figure").evaluate((svg) => svg.querySelectorAll("path, ellipse").length)) >= 16, `media elements: ${media}`);
  check("the stand-in's figure is labelled as sample data", (await words(page.getByTestId("flagged-reps"))).includes("sample data") && (await words(page.getByTestId("trace-standin"))) === "Drawn by the stand-in buttons, not recorded from a camera.");
  const stored = await read(page, `/reviewer/reps/${traced[0].repId}/trace`);
  check("what the server keeps for the rep is those numbers and nothing else", stored.status === 200 && JSON.stringify(stored.body.frames.map((f) => f.points)) === JSON.stringify(trace.frames.map((f) => f.points)) && Object.keys(stored.body).sort().join() === "fps,frames", `keys: ${Object.keys(stored.body).sort().join()}; ${JSON.stringify(stored.body).length} characters`);
  console.log(`     the card reads: "${await words(page.getByTestId("flagged-reps"))}"`);

  // The member switches the setting off: the rep leaves the reviewer's list, without a reload.
  await member.page.goto(`${BASE}/routine`);
  await member.page.getByTestId("trace-opt-in").click();
  await page.getByTestId("flagged-empty").waitFor({ timeout: 5000 });
  const gone = await read(page, `/reviewer/reps/${traced[0].repId}/trace`);
  check("when the member switches the setting off, the rep and its figure leave the reviewer page, with no reload", (await page.getByTestId("trace-figure").count()) === 0 && (await page.getByTestId("flagged-rep").count()) === 0 && gone.status === 404 && (await page.evaluate(() => window.__loadedOnce)) === true, `the trace route now answers ${gone.status}`);
  check("no error was thrown on the reviewer page", reviewer.errors.length === 0, reviewer.errors.join("; "));
  await member.context.close();
  await reviewer.context.close();
}

// --- The setting off: the same session sends no joint positions, and the list stays empty -------
console.log("\nOpt-in off");
{
  await resetDemo();
  const member = await memberSession(false);
  const text = member.session.map((r) => r.text).join("\n");
  const reps = member.session.filter((r) => r.path === "/member/session/sets").flatMap((r) => JSON.parse(r.text).reps);
  check("the same session: four reps, one of them flagged", reps.length === 4 && reps.filter((r) => r.faults.length > 0).length === 1);
  check("no request of the session holds a trace: not the key, not a frame, not a point", !/trace|frames|points|fps/.test(text) && reps.every((r) => !("trace" in r)), `${text.length} characters sent in ${member.session.length} requests`);

  const reviewer = await openReviewer();
  await reviewer.page.waitForTimeout(2500); // Two polls and more.
  const listed = await read(reviewer.page, "/reviewer/flagged-reps");
  check("GET /reviewer/flagged-reps is empty", listed.status === 200 && listed.body.length === 0, JSON.stringify(listed.body));
  check("the reviewer page says one plain line, and lists nothing", (await words(reviewer.page.getByTestId("flagged-empty"))) === "No flagged rep has a trace." && (await reviewer.page.getByTestId("flagged-rep").count()) === 0);
  const flagged = reps.find((r) => r.faults.length > 0);
  const none = await read(reviewer.page, `/reviewer/reps/${flagged.repId}/trace`);
  check("there is no trace to read for the flagged rep", none.status === 404, `answered ${none.status}`);
  // Switching the setting on afterwards brings nothing back: nothing was sent.
  await member.page.goto(`${BASE}/routine`);
  await member.page.getByTestId("trace-opt-in").click();
  await member.page.waitForFunction(() => document.querySelector('[data-testid="trace-opt-in"]').checked === true);
  await reviewer.page.waitForTimeout(2500);
  const later = await read(reviewer.page, "/reviewer/flagged-reps");
  check("switching the setting on afterwards lists nothing: no joint positions were ever sent", later.body.length === 0 && (await reviewer.page.getByTestId("flagged-rep").count()) === 0);
  await reviewer.page.screenshot({ path: shot(`3.8-${TAG}-3-opt-in-off.png`), fullPage: true });
  await member.context.close();
  await reviewer.context.close();
}

await resetDemo();
await browser.close();
finish();
