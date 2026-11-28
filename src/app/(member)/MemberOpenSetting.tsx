"use client";

import { useEffect, type ReactNode } from "react";
import { clearOpenMark, setMemberOpen } from "../_lib/memberOpen";

/**
 * Hands the server's MEMBER_OPEN to the request module (for a 401, D-239) before the pages' reads start,
 * and takes the round trip's mark off the address once a member page draws signed in.
 */
export function MemberOpenSetting({ open, children }: { open: boolean; children: ReactNode }) {
  setMemberOpen(open);
  useEffect(() => {
    clearOpenMark();
  }, []);
  return children;
}
