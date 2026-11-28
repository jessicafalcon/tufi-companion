// [fix] D-210: while Tufi's comparison on the scorecard is the template, the screen reads the scorecard
// again at 6, 9, 29 and 32 seconds and then stops; a model sentence replaces the text in place.
// Runs against the stub (NEXT_PUBLIC_API_BASE=/stub-api), in real time: about two minutes.
import { API, BASE, check, finish, launch, shot } from "./browser.mjs";

const browser = await launch();
const post = (path, body = {}) => fetch(`${API}${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());

/** A finished session of one rep, made through the API, then the scorecard opened fresh. */
async function scorecardWith(comparison) {
  await post("/demo/reset", { key: "stub", stub: { comparison } });
  await fetch(`${API}/member/today`);
  await post("/member/slot/accept");
  const { sessionId, exercises } = await post("/member/session/start", { scorer: "standin" });
  const rep = { repId: crypto.randomUUID(), exerciseId: exercises[0].id, setIndex: 0, repIndex: 0, durationMs: 2000, measurements: {}, faults: [], metForm: true, exerciseVersion: exercises[0].version };
  await post("/member/session/sets", { sessionId, exerciseId: exercises[0].id, setIndex: 0, frameRate: null, reps: [rep] });
  await post("/member/session/finish", { sessionId, reason: "ended_early" });

  const page = await (await browser.newContext({ viewport: { width: 1440, height: 1100 } })).newPage();
  const reads = [];
  let first = 0;
  page.on("request", (r) => {
    if (!r.url().endsWith("/member/scorecard")) return;
    if (reads.length === 0) first = Date.now();
    reads.push(Math.round((Date.now() - first) / 1000));
  });
  await page.goto(`${BASE}/scorecard`);
  await page.getByTestId("comparison").waitFor();
  // Mark the elements now on screen, and record every element added to or removed from the page from here on.
  await page.evaluate(() => {
    for (const id of ["comparison", "berries-total", "today-totals", "earlier-days", "physician-log-card"]) document.querySelector(`[data-testid="${id}"]`).__mark = id;
    window.__changes = [];
    new MutationObserver((records) => {
      for (const r of records) {
        const elements = [...r.addedNodes, ...r.removedNodes].filter((n) => n.nodeType === 1 && !n.closest?.("nextjs-portal") && n.nodeName !== "NEXTJS-PORTAL");
        if (elements.length > 0) window.__changes.push(`${r.target.nodeName}: ${elements.map((n) => n.nodeName).join(",")}`);
      }
    }).observe(document.querySelector("main"), { childList: true, subtree: true });
  });
  const state = () =>
    page.evaluate(() => ({
      comparison: document.querySelector('[data-testid="comparison"]').innerText.replace(/\s+/g, " "),
      berries: document.querySelector('[data-testid="berries-total"]').innerText,
      sameElements: ["comparison", "berries-total", "today-totals", "earlier-days", "physician-log-card"].every((id) => document.querySelector(`[data-testid="${id}"]`).__mark === id),
      elementChanges: window.__changes,
      physician: document.querySelector('[data-testid="physician-log-state"]').innerText,
      // Since D-235 the earlier days are rows of "Day by day", one per day.
      earlierRows: document.querySelectorAll('[data-testid^="earlier-days-row-"]').length,
    }));
  return { page, reads, state };
}

// --- Template, then the model's sentence from the third read ---------------------------------------
{
  console.log("\nTemplate first, the model's sentence from the third read");
  const { page, reads, state } = await scorecardWith(3);
  const before = await state();
  check("the template's sentence is shown first", before.comparison === "Stub comparison, written by the template.", before.comparison);
  await page.getByText("Stub comparison, written by the model.").waitFor({ timeout: 15000 });
  const after = await state();
  check("the model's sentence replaced it, after reads at 0, 6 and 9 seconds", JSON.stringify(reads) === "[0,6,9]", JSON.stringify(reads));
  check("in place: the same elements are on screen, and none was added or removed", after.sameElements && after.elementChanges.length === 0, JSON.stringify(after.elementChanges));
  check("berries, earlier days and the physician card are as before", after.berries === before.berries && after.earlierRows === before.earlierRows && after.physician === "Log for a physician: ready");
  await page.screenshot({ path: shot("fix-comparison-model.png"), fullPage: true });
  await page.waitForTimeout(30000);
  check("no further read in the next 30 seconds", reads.length === 3, JSON.stringify(reads));
  await page.context().close();
}

// --- Template that stays the template (a provider that is down, or the recorded provider) -----------
{
  console.log("\nTemplate that stays the template");
  const { page, reads, state } = await scorecardWith("template");
  const before = await state();
  await page.waitForTimeout(34000);
  check("four further reads, at 6, 9, 29 and 32 seconds", JSON.stringify(reads) === "[0,6,9,29,32]", JSON.stringify(reads));
  await page.waitForTimeout(20000);
  const after = await state();
  check("then none: still five reads 20 seconds later", reads.length === 5, JSON.stringify(reads));
  check("nothing on the page changed at all", JSON.stringify(after) === JSON.stringify(before) && after.elementChanges.length === 0, JSON.stringify(after));
  check("the send button was not touched", (await page.getByTestId("physician-log-send").count()) === 1 && (await (await fetch(`${API}/member/scorecard`)).json()).physicianLogSentAt === null);
  await page.context().close();
}

// --- The model's sentence at first --------------------------------------------------------------------
{
  console.log("\nThe model's sentence at first");
  const { page, reads, state } = await scorecardWith("model");
  check("the model's sentence is shown", (await state()).comparison === "Stub comparison, written by the model.");
  await page.waitForTimeout(12000);
  check("no further read in 12 seconds", reads.length === 1, JSON.stringify(reads));
  await page.context().close();
}

await post("/demo/reset", { key: "stub" });
await browser.close();
finish();
