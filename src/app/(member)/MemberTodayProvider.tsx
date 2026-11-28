"use client";

import { createContext, useCallback, useContext, type ReactNode } from "react";
import type { MemberToday } from "@/contract";
import { api } from "../_lib/api";
import { parisDay } from "../_lib/format";
import { usePolling } from "../_lib/usePolling";

type Value = {
  today: MemberToday | null;
  /** The day in Paris when `today` was read, to write "today" and "Wednesday". */
  todayDay: string | null;
  /** The instant `today` was read: the screens' clock. It moves with every good read, once a second. */
  readAt: string | null;
  /** Grows with every good read. */
  version: number;
  reconnecting: boolean;
  refresh: () => Promise<number>;
};

const Context = createContext<Value | null>(null);

/** One poll of GET /member/today, once a second, shared by the member's screens. */
export function MemberTodayProvider({ children }: { children: ReactNode }) {
  const load = useCallback(async () => {
    const today = await api.memberToday();
    const readAt = new Date().toISOString();
    return { today, todayDay: parisDay(readAt), readAt };
  }, []);
  const { data, version, reconnecting, refresh } = usePolling(load, "the member's day");
  return <Context value={{ today: data?.today ?? null, todayDay: data?.todayDay ?? null, readAt: data?.readAt ?? null, version, reconnecting, refresh }}>{children}</Context>;
}

export function useMemberToday(): Value {
  const value = useContext(Context);
  if (!value) throw new Error("useMemberToday is used outside the member's screens.");
  return value;
}
