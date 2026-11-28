// Task 2.8, done when: clicking the berry total shows the events and the rule version behind it.
import { devices } from "@playwright/test";
import { API, BASE, check, finish, launch, reset, shot } from "./browser.mjs";

await reset();
const browser = await launch();
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1200 } })).newPage();
const phone = await (await browser.newContext({ ...devices["iPhone 13"], defaultBrowserType: undefined })).newPage();
const gets = [];
page.on("response", (r) => r.url().includes("/member/provenance") && gets.push(`${r.url().replace(API, "")} ${r.status()}`));
const text = async (testId) => (await page.getByTestId(testId).innerText()).replace(/\s+/g, " ").trim();

await page.goto(`${BASE}/?scorer=standin`);
await phone.goto(`${BASE}/circle/stub-circle-1`);

// The slot sentence: the facts and the check result behind it.
await page.getByTestId("where-slot").click();
await page.getByTestId("provenance-facts").waitFor();
check("the slot sentence shows who wrote it and the check's result", (await text("provenance-writer")) === "Written by the template" && (await text("provenance-check")) === "check not passed", `${await text("provenance-writer")}; ${await text("provenance-check")}; ${await text("provenance-check-reason")}`);
check("it shows the facts given for the sentence", (await text("provenance-facts")).includes('"memberFirstName": "Jessica"') && (await text("provenance-facts")).includes('"exerciseCount": 3'));
check("it shows the slot rule and its version", (await text("provenance-rule")) === "Slot rule" && (await text("provenance-rule-version")) === "version slot-stub@00000000");
await page.screenshot({ path: shot("2.8-1-slot-sentence.png"), fullPage: true });
await page.getByTestId("provenance-close").click();
check("Close removes the card", (await page.getByTestId("provenance").count()) === 0);

// A session of 21 reps, 18 within the form (three redone), with the circle: 90, then 99 (contract, section 5).
await page.getByTestId("accept-slot").click();
await page.getByTestId("invite-yes").click();
await phone.getByTestId("circle-invitation").click();
await page.getByTestId("with-you").waitFor();
await page.getByTestId("start-session").click();
for (const [exercise, shrugs] of [[1, 1], [2, 2], [3, 0]]) {
  await page.getByText(`Exercise ${exercise} of 3`).waitFor();
  // Each rep with a shrug is redone: the set ends by itself at six that met the form (D-051, D-218; berries-2).
  for (let i = 0; i < shrugs + 6; i++) await page.getByTestId(i < shrugs ? "standin-shrug-rep" : "standin-good-rep").click();
}
await page.waitForURL((url) => url.pathname === "/scorecard"); // with or without the scorer query, kept since 9202f69
await page.getByTestId("berries-total").waitFor();
check("nothing was read about the berries before the click", !gets.some((g) => g.includes("subject=berries")));

await page.getByTestId("berries-total").click();
await page.getByTestId("provenance-events").waitFor();
check("the click read GET /member/provenance?subject=berries", gets.includes("/member/provenance?subject=berries 200"), gets.join(", "));
check("the rule and its version are shown", (await text("provenance-rule")) === "Berry rule" && (await text("provenance-rule-version")) === "version berries-stub@00000000", `${await text("provenance-rule")}, ${await text("provenance-rule-version")}`);
const events = await page.getByTestId("provenance-event-type").allInnerTexts();
check("the events behind the total are listed in order", events.join(", ") === "circle_joined, session_started, set_recorded, set_recorded, set_recorded, session_scored, showed_up, berries_awarded", events.join(", "));
const awarded = (await page.getByTestId("provenance-events").locator("li").last().innerText()).replace(/\s+/g, " ");
check("the berries_awarded event carries the breakdown and the rule version", awarded.includes('"total":99') && awarded.includes('"boost":9') && awarded.includes('"ruleVersion":"berries-stub@00000000"') && awarded.includes("Tufi's rules"), awarded);
check("the card sits under the berries, and the total above it still reads 99", (await text("berries-total")) === "99");
await page.screenshot({ path: shot("2.8-2-berries.png"), fullPage: true });

await page.getByTestId("where-totals").click();
await page.getByText("Where today's counts came from").waitFor();
await page.getByTestId("provenance-events").waitFor();
check("today's counts show their own events and rule", gets.includes("/member/provenance?subject=totals 200") && (await text("provenance-rule")).startsWith("Rep judgement"));

await reset();
await browser.close();
finish();
