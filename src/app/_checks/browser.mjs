// Helpers for the screens lane's browser checks. They run against a dev server:
//   NEXT_PUBLIC_API_BASE=/stub-api PORT=3002 npm run dev      then      node src/app/_checks/2.2-invite.mjs
// They run against the in-memory fake, which exists only when the server is started with that variable.
// These are not the demo test (task 2.6, tests/e2e/). They show one task's "done when" each.
// STUB: they reset and read the fake at /stub-api; point them at /api when the backend lane lands.
import { existsSync, mkdirSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { chromium } from "@playwright/test";

export const BASE = process.env.BASE_URL ?? "http://localhost:3002";
export const API = `${BASE}/stub-api`;
export const SHOTS = "test-results/screens";

/** Starts Chromium. If the build this Playwright expects is missing, uses any installed headless build. */
export async function launch() {
  try {
    return await chromium.launch();
  } catch {
    const cache = join(homedir(), "Library/Caches/ms-playwright");
    const dir = readdirSync(cache).find((d) => d.startsWith("chromium_headless_shell-"));
    const executablePath = dir && join(cache, dir, "chrome-headless-shell-mac-arm64/chrome-headless-shell");
    if (!executablePath || !existsSync(executablePath)) throw new Error("No Chromium found. Run: npx playwright install chromium");
    return await chromium.launch({ executablePath });
  }
}

export async function reset() {
  const response = await fetch(`${API}/demo/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "stub" }) });
  if (!response.ok) throw new Error(`reset failed: ${response.status}`);
}

export async function getJson(path) {
  return (await fetch(`${API}${path}`)).json();
}

export function shot(name) {
  mkdirSync(SHOTS, { recursive: true });
  return join(SHOTS, name);
}

/** The instant at which the clock in Paris shows `time` ("16:00") today. */
export function parisToday(time) {
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris" }).format(new Date());
  const guess = new Date(`${day}T${time}:00Z`);
  const wall = new Date(`${guess.toLocaleString("sv-SE", { timeZone: "Europe/Paris" }).replace(" ", "T")}Z`);
  return new Date(guess.getTime() - (wall.getTime() - guess.getTime())).toISOString();
}

/**
 * STUB: resets the fake with stub options, its clock set to `at` (D-225), and sets the page's own clock
 * a minute later, so a check shows the same day at any hour of the night. Timers keep running.
 */
export async function resetAt(page, at, stub = {}) {
  const response = await fetch(`${API}/demo/reset`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ key: "stub", stub: { ...stub, at } }) });
  if (!response.ok) throw new Error(`reset failed: ${response.status}`);
  await page.clock.setFixedTime(new Date(Date.parse(at) + 60_000));
}

let failed = false;
export function check(label, condition, detail = "") {
  if (!condition) failed = true;
  console.log(`${condition ? "ok  " : "FAIL"} ${label}${detail ? `  (${detail})` : ""}`);
}
export function finish() {
  console.log(failed ? "RESULT: failed" : "RESULT: passed");
  process.exit(failed ? 1 : 0);
}
