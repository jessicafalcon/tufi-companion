"use client";

import type { Scorecard } from "@/contract";
import { api } from "../../_lib/api";
import { useRead } from "../../_lib/useRead";
import { useMemberToday } from "../MemberTodayProvider";

/**
 * The waits before each further read of the scorecard while Tufi's comparison is the template (D-210).
 * In seconds after the first answer: 6, 9, 29, 32. They follow the backend's waits before it tries a
 * failed model call again (5 s, then 20 s; `RETRY_WAITS_SECONDS` in src/model/retry.ts): one read
 * starts the new attempt, the next collects it. After the fourth, reading stops.
 */
export const COMPARISON_REREAD_WAITS_MS = [6000, 3000, 20000, 3000] as const;

/** True while the comparison on the card was written by the template and a model sentence may still come. */
export const comparisonIsTemplate = (card: Scorecard) => card.comparison?.source === "template";

/**
 * GET /member/scorecard is not a polled route: it is read again whenever the day's state, which
 * the member's screens already poll, changes, and until it holds today's result once the day is scored.
 * One read for the whole member shell (`ScorecardProvider`): the sidebar's berry badge, the scorecard and
 * the physician log share it, so the route is not asked twice for the same thing (D-232, D-235).
 */
export function useScorecardRead() {
  const { today } = useMemberToday();
  const dayState = today?.day.state ?? null;
  const scored = dayState === "scored" || dayState === "berries_awarded";
  const { data, reload } = useRead(api.scorecard, dayState, "the scorecard", {
    complete: (card) => !scored || card.today !== null,
    followUp: { wanted: comparisonIsTemplate, delaysMs: COMPARISON_REREAD_WAITS_MS },
  });
  return { card: data, reload };
}
