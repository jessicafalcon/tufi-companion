"use client";

import { useCallback, useRef } from "react";
import type { MemberCalendar } from "@/contract";
import { api } from "../../_lib/api";
import { useRead } from "../../_lib/useRead";

type Week = MemberCalendar | "failed";

/**
 * GET /member/calendar, read once for each value of `key` (D-051, D-220). Never polled: the route asks
 * Google. A failed read is not retried: the answer is "failed" and the failure goes to the console.
 * Null while it is being read. A second start for the same key (React's development mode runs a new
 * effect twice) gets the read already on its way, so the route is asked once (D-236).
 */
export function useWeek(key: string | null): Week | null {
  const asked = useRef<{ key: string | null; read: Promise<Week> | null }>({ key: null, read: null });
  const load = useCallback((): Promise<Week> => {
    if (asked.current.key === key && asked.current.read) return asked.current.read;
    const read = api.memberCalendar().catch((e: unknown): Week => {
      console.error("[tufi] reading the member's week failed", e);
      return "failed";
    });
    asked.current = { key, read };
    return read;
  }, [key]);
  return useRead(load, key, "the member's week").data;
}
