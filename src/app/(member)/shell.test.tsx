// The member's shell (D-059, D-232): the sidebar's links, the page shown, the two badges, the header.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Page, Sidebar } from "@/components";
import { fullDayLabel, headerDayLabel } from "../_lib/format";
import { isActive, todayBadgeText } from "./MemberSidebar";

describe("the sidebar", () => {
  const html = renderToStaticMarkup(
    <Sidebar
      home="/?scorer=standin"
      name="Tufi"
      tagline="a layer of Mo, by Alan"
      groups={[
        { label: "Daily", items: [{ key: "today", href: "/?scorer=standin", text: "Today", active: true, badge: { text: "now", tone: "mint", testId: "nav-today-badge" }, testId: "nav-today" }] },
        { label: "Weekly", items: [{ key: "scorecard", href: "/scorecard", text: "Scorecard", active: false, badge: { text: "114", tone: "lavender", testId: "nav-scorecard-badge" }, testId: "nav-scorecard" }] },
      ]}
    />,
  );

  it("has real links, the page shown marked as current, and the badges", () => {
    expect(html).toMatch(/<a data-testid="nav-today" aria-current="page" class="[^"]*bg-background[^"]*" href="\/\?scorer=standin"><span>Today<\/span><span data-testid="nav-today-badge" class="[^"]*bg-mint[^"]*">now<\/span><\/a>/);
    expect(html).toMatch(/<a data-testid="nav-scorecard" class="[^"]*text-nav[^"]*" href="\/scorecard"><span>Scorecard<\/span><span data-testid="nav-scorecard-badge" class="[^"]*bg-lavender[^"]*">114<\/span><\/a>/);
    expect(html.match(/aria-current/g)).toHaveLength(1);
    expect(html).toContain("a layer of Mo, by Alan");
    expect(html).toMatch(/>Daily<\/span>.*>Weekly<\/span>/);
  });

  it("marks Today only on /, and the others on their own path", () => {
    expect([isActive("/", "/"), isActive("/session", "/"), isActive("/session", "/session"), isActive("/calendar", "/session")]).toEqual([true, false, true, false]);
  });

  it("the Today badge: the slot's start while it is later than the clock, 'now' otherwise, none without a slot (D-123, D-217)", () => {
    const slot = { start: "2026-11-27T15:00:00.000Z" };
    expect(todayBadgeText(slot, "2026-11-27T14:59:59.000Z")).toBe("16:00");
    expect(todayBadgeText(slot, "2026-11-27T15:00:00.000Z")).toBe("now");
    expect(todayBadgeText(slot, "2026-11-27T15:30:00.000Z")).toBe("now");
    expect(todayBadgeText(null, "2026-11-27T15:30:00.000Z")).toBeNull();
    expect(todayBadgeText(slot, null)).toBeNull();
  });
});

describe("the page header", () => {
  it("has the title, the subtitle and the notes over the content column", () => {
    const html = renderToStaticMarkup(
      <Page title="Today" subtitle="Saturday, November 28 · 1 slot found" note={<span>note</span>}>
        <p>content</p>
      </Page>,
    );
    expect(html).toMatch(/<main[^>]*><header[^>]*><div[^>]*><h1[^>]*>Today<\/h1><p[^>]*>Saturday, November 28 · 1 slot found<\/p><\/div><span>note<\/span><\/header><div[^>]*><p>content<\/p><\/div><\/main>/);
  });

  it("writes the days as the design does", () => {
    expect(headerDayLabel("2026-11-28")).toBe("Saturday, November 28");
    expect(`${fullDayLabel("2026-11-28")} to ${fullDayLabel("2026-12-04")}`).toBe("Saturday 28 November to Friday 4 December");
  });
});

describe("the query carried between member pages (D-203, the code review of D-059)", () => {
  it("every sidebar link carries the page's query, and Today's is the same from any page", async () => {
    const { sidebarGroups } = await import("./MemberSidebar");
    for (const pathname of ["/", "/calendar", "/scorecard", "/settings"]) {
      const groups = sidebarGroups({ pathname, query: "?scorer=standin", slotBadge: null, balance: 114 });
      const hrefs = groups.flatMap((g) => g.items.map((i) => i.href));
      expect(hrefs).toEqual(["/?scorer=standin", "/session?scorer=standin", "/calendar?scorer=standin", "/scorecard?scorer=standin", "/routine?scorer=standin", "/physician-log?scorer=standin", "/history?scorer=standin", "/settings?scorer=standin"]);
      expect(groups.map((g) => g.label)).toEqual(["Daily", "Weekly", "Your care", "You"]);
      expect(groups.flatMap((g) => g.items.filter((i) => i.active).map((i) => i.key))).toHaveLength(1);
    }
    // No query: plain paths.
    expect(sidebarGroups({ pathname: "/", query: "", slotBadge: null, balance: null }).flatMap((g) => g.items.map((i) => i.href))[2]).toBe("/calendar");
  });

  it("the open-member mark is never carried on", async () => {
    const { carriedQuery } = await import("../_lib/memberQuery");
    expect(carriedQuery("?scorer=standin&opened=1")).toBe("?scorer=standin");
    expect(carriedQuery("opened=1")).toBe("");
    expect(carriedQuery("")).toBe("");
  });
});
