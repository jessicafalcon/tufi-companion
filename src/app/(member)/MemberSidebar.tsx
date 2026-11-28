"use client";

import { usePathname } from "next/navigation";
import { Sidebar, type SidebarGroup } from "@/components";
import { timeLabel } from "../_lib/format";
import { withQuery } from "../_lib/memberQuery";
import { useMemberToday } from "./MemberTodayProvider";
import { useScorecard } from "./scorecard/ScorecardProvider";
import { useCarriedQuery } from "./useCarriedQuery";

// The member's sidebar (D-059, D-232; the groups as before D-075, with Your history under You, the larger mascot and the tagline: D-076). The Today badge is the proposed slot's start, or "now" when that
// start is not later than the screen's clock (D-123, D-217). The Scorecard badge is the berry balance,
// from the shell's one read of the scorecard (read when the shell opens and when the day's state changes;
// never every second).

/** The Today badge: the proposed slot's start while it is later than the screen's clock, "now" otherwise, none without a slot. */
export function todayBadgeText(slot: { start: string } | null, now: string | null): string | null {
  if (!slot || !now) return null;
  return Date.parse(slot.start) > Date.parse(now) ? timeLabel(slot.start) : "now";
}

export const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

type Badge = SidebarGroup["items"][number]["badge"];

/**
 * The sidebar's groups (D-059). Every link carries the page's query, so `?scorer=standin` survives a visit
 * to any member page (D-203, the code review of D-059).
 */
const itemOf =
  (pathname: string, query: string) =>
  (key: string, href: string, text: string, badge: Badge = null) => ({
    key,
    href: withQuery(href, query),
    text,
    active: isActive(pathname, href),
    badge,
    testId: `nav-${key}`,
  });

export function sidebarGroups({ pathname, query, slotBadge, balance }: { pathname: string; query: string; slotBadge: string | null; balance: number | null }): SidebarGroup[] {
  const item = itemOf(pathname, query);
  return [
    {
      label: "Daily",
      items: [item("today", "/", "Today", slotBadge ? { text: slotBadge, tone: "mint", testId: "nav-today-badge" } : null), item("session", "/session", "Session")],
    },
    {
      label: "Weekly",
      items: [item("calendar", "/calendar", "Calendar"), item("scorecard", "/scorecard", "Scorecard", balance !== null ? { text: String(balance), tone: "lavender", testId: "nav-scorecard-badge" } : null)],
    },
    {
      label: "Your care",
      items: [item("routine", "/routine", "Routine"), item("physician-log", "/physician-log", "Physician log")],
    },
    { label: "You", items: [item("history", "/history", "Your history"), item("settings", "/settings", "Settings")] },
  ];
}

export function MemberSidebar({ query }: { query: string }) {
  const pathname = usePathname();
  const { today, readAt } = useMemberToday();
  // The berry balance from the shell's one read of the scorecard (ScorecardProvider).
  const { card } = useScorecard();
  const groups = sidebarGroups({ pathname, query, slotBadge: todayBadgeText(today?.day.proposedSlot ?? null, readAt), balance: card ? card.berryBalance : null });
  return <Sidebar home={withQuery("/", query)} name="Tufi" tagline="A layer of Mo by Sofia, Jessica, Fabricio and Nicolas" logo="/brand/tufi.png" groups={groups} />;
}

/** The sidebar with the page's query, without the open-member mark. `useSearchParams` needs a Suspense boundary around it. */
export function MemberSidebarWithQuery() {
  return <MemberSidebar query={useCarriedQuery()} />;
}
