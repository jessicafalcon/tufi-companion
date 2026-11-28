"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useScorecardRead } from "./useScorecard";

type Value = ReturnType<typeof useScorecardRead>;

const Context = createContext<Value | null>(null);

/** The one read of GET /member/scorecard for the member's screens: the sidebar's badge and the pages share it. */
export function ScorecardProvider({ children }: { children: ReactNode }) {
  return <Context value={useScorecardRead()}>{children}</Context>;
}

export function useScorecard(): Value {
  const value = useContext(Context);
  if (!value) throw new Error("useScorecard is used outside the member's screens.");
  return value;
}
