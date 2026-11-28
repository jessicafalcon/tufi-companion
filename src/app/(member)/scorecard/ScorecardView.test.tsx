// Task 2.5: the scorecard shows what the server returned, and adds nothing up itself.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Scorecard } from "@/contract";
import { ScorecardView } from "./ScorecardView";

const names = { "lateral-raise-band": "Lateral raise with a band", "band-pull-apart": "Band pull-apart", "side-tilt": "Side tilt, ear towards shoulder" };

const before: Scorecard = Scorecard.parse({
  today: null,
  earlierDays: [
    { day: "2026-11-24", detected: 18, metForm: 11, target: 18, berries: 73, isSample: true },
    { day: "2026-11-25", detected: 0, metForm: 0, target: 18, berries: 0, isSample: true },
    { day: "2026-11-26", detected: 18, metForm: 13, target: 18, berries: 81, isSample: false },
  ],
  berryBalance: 154,
  comparison: null,
  physicianLogReady: false,
  physicianLogSentAt: null,
});

const after: Scorecard = Scorecard.parse({
  ...before,
  today: {
    totals: [
      { exerciseId: "lateral-raise-band", detected: 6, metForm: 5, target: 6 },
      { exerciseId: "band-pull-apart", detected: 6, metForm: 4, target: 6 },
      { exerciseId: "side-tilt", detected: 6, metForm: 6, target: 6 },
    ],
    berries: { showedUp: 10, form: 58, finished: 20, base: 88, boost: 9, total: 97, rewarded: true },
    circleJoined: true,
  },
  berryBalance: 251,
  comparison: { text: "Today you met the form on more reps than on Tuesday.", source: "template", callId: null },
  physicianLogReady: true,
});

const render = (card: Scorecard) => renderToStaticMarkup(<ScorecardView card={card} exerciseNames={names} todayDay="2026-11-27" busy={false} tapFailed={false} onBack={() => {}} onOpenLog={() => {}} onSendLog={() => {}} onWhere={() => {}} where={null} />);
const row = (html: string, testId: string) => (html.match(new RegExp(`<tr data-testid="${testId}">(.*?)</tr>`))?.[1] ?? "").replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim();
/** The words of a day row of "Day by day" (D-235), and its bar's label. */
const dayRow = (html: string, testId: string) => {
  const from = html.lastIndexOf("<", html.indexOf(`data-testid="${testId}"`));
  const ends = [html.indexOf('<div data-testid="', from + 1), html.indexOf("</section>", from)].filter((i) => i > 0);
  const part = html.slice(from, Math.min(...ends));
  return { text: part.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ").trim(), bar: part.match(/aria-label="([^"]+)"/)?.[1] };
};
const balance = (html: string) => html.match(/data-testid="berry-balance"[^>]*><span[^>]*>(\d+)</)?.[1];

describe("scorecard", () => {
  it("before a session: no numbers for today, earlier days listed, no physician card", () => {
    const html = render(before);
    expect(html).toContain("No session yet today.");
    expect(html).not.toContain('data-testid="berries-card"');
    expect(html).not.toContain("Log for a physician");
    expect(balance(html)).toBe("154");
  });

  it("labels an earlier day as sample data exactly when the server says it is", () => {
    const html = render(before);
    expect(dayRow(html, "earlier-days-row-2026-11-24")).toEqual({ text: "Tuesday sample data 11 of 18 73 berries", bar: "11 of 18 reps met the form, 18 detected" });
    expect(dayRow(html, "earlier-days-row-2026-11-25")).toEqual({ text: "Wednesday sample data · no session — 0 berries", bar: "0 of 18 reps met the form, 0 detected" });
    expect(dayRow(html, "earlier-days-row-2026-11-26")).toEqual({ text: "Yesterday 13 of 18 81 berries", bar: "13 of 18 reps met the form, 18 detected" });
  });

  it("after a session: per exercise the reps detected, the reps that met the form and the target", () => {
    const html = render(after);
    expect(row(html, "today-totals-row-lateral-raise-band")).toBe("Lateral raise with a band 6 5 6");
    expect(row(html, "today-totals-row-band-pull-apart")).toBe("Band pull-apart 6 4 6");
    expect(row(html, "today-totals-row-side-tilt")).toBe("Side tilt, ear towards shoulder 6 6 6");
  });

  it("shows the berries with the circle's boost, the comparison and the physician card", () => {
    const html = render(after);
    expect(html).toMatch(/<button[^>]*data-testid="berries-total"[^>]*>97</);
    expect(html).toMatch(/data-testid="berries-boost"[^>]*>\+9</);
    for (const line of ["Showed up", "Reps that met the form", "Finished every set", "Someone from your circle joined"]) expect(html).toContain(line);
    expect(html).toContain("Today you earned 97 berries.");
    expect(html).toContain("Log for a physician: ready");
    expect(balance(html)).toBe("251");
  });

  it("leaves out the boost line when nobody joined", () => {
    const html = render({ ...after, today: { ...after.today!, circleJoined: false, berries: { ...after.today!.berries, boost: 0, total: 88 } } });
    expect(html).not.toContain("Someone from your circle joined");
  });

  it("computes nothing: numbers that do not add up are shown as the server sent them", () => {
    const html = render({ ...after, today: { ...after.today!, berries: { showedUp: 1, form: 2, finished: 3, base: 4, boost: 5, total: 777, rewarded: true } }, berryBalance: 3 });
    expect(html).toMatch(/data-testid="berries-total"[^>]*>777</);
    expect(html).toMatch(/data-testid="berries-boost"[^>]*>\+5</);
    expect(balance(html)).toBe("3");
  });
});

describe("the scorecard without the circle (D-053, D-224)", () => {
  const renderHidden = (card: Scorecard) =>
    renderToStaticMarkup(<ScorecardView card={card} exerciseNames={names} todayDay="2026-11-27" busy={false} tapFailed={false} onBack={() => {}} onOpenLog={() => {}} onSendLog={() => {}} onWhere={() => {}} where={null} circleShown={false} />);
  // What the server sends with the circle hidden: nobody joined, no boost.
  const alone: Scorecard = { ...after, today: { ...after.today!, circleJoined: false, berries: { ...after.today!.berries, boost: 0, total: 88 } }, berryBalance: 242 };

  it("has no line about the circle or its boost, and shows the server's berries unchanged", () => {
    const html = renderHidden(alone);
    expect(html.toLowerCase()).not.toContain("circle");
    expect(html).not.toContain("berries-boost");
    expect(html).toMatch(/data-testid="berries-total"[^>]*>88</);
    for (const line of ["Showed up", "Reps that met the form", "Finished every set", "Session"]) expect(html).toContain(line);
    expect(balance(html)).toBe("242");
    // The same card as the one shown with the circle when nobody joined.
    expect(html).toBe(render(alone));
  });

  it("names no boost even if the server still says someone joined, and does not recompute the total", () => {
    const html = renderHidden(after); // circleJoined: true, boost 9, total 97
    expect(html.toLowerCase()).not.toContain("circle");
    expect(html).not.toContain("berries-boost");
    expect(html).toMatch(/data-testid="berries-total"[^>]*>97</);
    expect(balance(html)).toBe("251");
  });

  it("with the circle shown, which is the default, keeps the boost line", () => {
    expect(render(after)).toMatch(/data-testid="berries-boost"[^>]*>\+9</);
    expect(render(after)).toContain("Someone from your circle joined");
  });
});

describe("the scorecard in the journal design (D-059, D-235)", () => {
  const view = (card: Scorecard, slotStart: string | null = null) =>
    renderToStaticMarkup(<ScorecardView card={card} exerciseNames={names} todayDay="2026-11-27" slotStart={slotStart} busy={false} tapFailed={false} onBack={() => {}} onOpenLog={() => {}} onSendLog={() => {}} onWhere={() => {}} where={null} />);
  const texts = (html: string) => html.replace(/<[^>]*>/g, "|").split("|").filter((w) => w.trim() !== "");
  const at = (html: string, ids: string[]) => ids.map((id) => html.indexOf(`data-testid="${id}"`));

  it("puts the parts in the design's order, with the physician card and the buttons last", () => {
    const html = view(after);
    const order = at(html, ["today-earned", "week-tiles", "today-card", "day-by-day", "berries-card", "physician-log-card", "scorecard-back"]);
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
  });

  it("the serif line is today's berries (D-075); before a session a fixed line from the data takes its place", () => {
    expect(view(after)).toMatch(/<h2 data-testid="today-earned"[^>]*>Today you earned 97 berries\.<\/h2>/);
    expect(view(after)).not.toContain("Today you met the form on more reps than on Tuesday.");
    expect(view(before, "16:05")).toMatch(/data-testid="scorecard-empty-line"[^>]*>Today&#x27;s slot is at 16:05\. Nothing logged yet\.</);
    expect(view(before)).toMatch(/data-testid="scorecard-empty-line"[^>]*>Nothing logged yet today\.</);
    // A session and no comparison: the berries' line all the same.
    const pending = view({ ...after, comparison: null });
    expect(pending).toContain('data-testid="today-earned"');
    expect(pending).not.toContain("scorecard-empty-line");
  });

  it("the week's tiles: the balance, the days with a session, the reps that met the form, with the sample tag", () => {
    const tile = (html: string, id: string) => texts(html.slice(html.indexOf(`data-testid="${id}"`), html.indexOf("</div>", html.indexOf(`data-testid="${id}"`))).replace(/^[^>]*>/, ""));
    // Before: two earlier days with reps of three, and today without; 24 of 54.
    expect([tile(view(before), "berry-balance"), tile(view(before), "week-days"), tile(view(before), "week-reps")]).toEqual([["154", "berry balance"], ["2 of 4", "days with a session"], ["24 of 54", "reps met the form"]]);
    // After: today adds a day, 15 of 18.
    expect([tile(view(after), "week-days"), tile(view(after), "week-reps")]).toEqual([["3 of 4", "days with a session"], ["39 of 72", "reps met the form"]]);
    expect(view(before)).toContain('data-testid="week-sample"');
    const own = { ...before, earlierDays: before.earlierDays.map((d) => ({ ...d, isSample: false })) };
    expect(view(own)).not.toContain('data-testid="week-sample"');
  });

  it("today's table keeps the order detected, met the form, target; and its row in 'Day by day' is last", () => {
    const html = view(after);
    expect(texts(html.slice(html.lastIndexOf("<", html.indexOf('data-testid="today-totals"')), html.indexOf("</table>"))).slice(0, 4)).toEqual(["Exercise", "Detected", "Met the form", "Target"]);
    expect(dayRow(html, "day-row-today")).toEqual({ text: "Today 15 of 18 97 berries", bar: "15 of 18 reps met the form, 18 detected" });
    expect(html.indexOf('data-testid="day-row-today"')).toBeGreaterThan(html.indexOf('data-testid="earlier-days-row-2026-11-26"'));
    expect(dayRow(view(before, "16:05"), "day-row-today")).toEqual({ text: "Today slot at 16:05 —", bar: "No session yet today" });
    // No slot later today and no session: no tag, never "today" under "Today".
    expect(dayRow(view(before), "day-row-today")).toEqual({ text: "Today —", bar: "No session yet today" });
  });

  it("the bar's two parts are shares of the larger of detected and target, so a redone rep never overflows it", () => {
    const over = { ...before, earlierDays: [{ day: "2026-11-26", detected: 24, metForm: 18, target: 18, berries: 90, isSample: false }] };
    const html = view(over);
    const rects = [...html.slice(html.indexOf('data-testid="earlier-days-row-2026-11-26"')).matchAll(/<rect x="([\d.]+)" y="0" width="([\d.]+)"/g)].slice(0, 2).map((m) => [Number(m[1]), Number(m[2])]);
    expect(rects).toEqual([[0, 75], [75, 25]]);
  });

  it("today's berries: the three lines, the session's total as the clickable number, and the line about missed days", () => {
    const html = view(after);
    const box = html.slice(html.lastIndexOf("<", html.indexOf('data-testid="berries-card"')), html.indexOf("</section>", html.indexOf('data-testid="berries-card"')));
    expect(texts(box)).toEqual(["Today&#x27;s berries", "Showed up", "10", "Reps that met the form", "58", "Finished every set", "20", "Someone from your circle joined", "+9", "Session", "97", "A missed day earns zero. Berries already earned are never taken away."]);
    expect(box).toContain('data-testid="berries-breakdown"');
    expect(box).toMatch(/<button type="button" data-testid="berries-total"[^>]*>97<\/button>/);
    // Not shown before the session.
    expect(view(before)).not.toContain("berries-card");
    // A session not rewarded keeps its line.
    const notRewarded = view({ ...after, today: { ...after.today!, berries: { showedUp: 0, form: 0, finished: 0, base: 0, boost: 0, total: 0, rewarded: false } } });
    expect(notRewarded).toContain("Not rewarded: one rewarded session a day.");
    expect(notRewarded).not.toContain("Showed up");
  });

  it("one way to the log, the physician card's, and 'Back to today' alone at the bottom", () => {
    const html = view(after);
    expect(html).not.toContain("scorecard-open-log");
    expect(html).not.toContain("Open the physician log");
    expect(html.match(/data-testid="physician-log-open"/g)).toHaveLength(1);
    expect(html).toMatch(/<button type="button" data-testid="scorecard-back" class="[^"]*bg-accent[^"]*">Back to today<\/button>/);
  });
});

it("shows the bonus for opening the app yourself separately from the circle bonus", () => {
  const card = Scorecard.parse({ ...after, today: { ...after.today, berries: { showedUp: 10, form: 70, finished: 20, base: 100, boost: 120, openedByMemberBonus: 110, total: 220, rewarded: true } } });
  const html = render(card);
  expect(html).toContain("You opened the app yourself · 2×");
  expect(html).toContain("+110");
  expect(html).toMatch(/data-testid="berries-boost"[^>]*>\+10</);
});
