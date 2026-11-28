"use client";

import { useSearchParams } from "next/navigation";
import { carriedQuery } from "../_lib/memberQuery";

/** The query this member page carries on to the next (D-203): its own, without the open-member mark. */
export function useCarriedQuery(): string {
  return carriedQuery(useSearchParams().toString());
}
