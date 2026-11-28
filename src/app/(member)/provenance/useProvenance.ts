"use client";

import { useCallback, useRef, useState } from "react";
import type { Provenance } from "@/contract";
import { api } from "../../_lib/api";
import type { ProvenanceSubjectName } from "./ProvenanceView";

/** Reads GET /member/provenance when a subject is opened. Not polled. */
export function useProvenance() {
  const [open, setOpen] = useState<{ subject: ProvenanceSubjectName; provenance: Provenance | null; failed: boolean } | null>(null);
  const latest = useRef(0);

  const show = useCallback((subject: ProvenanceSubjectName) => {
    const mine = ++latest.current;
    setOpen({ subject, provenance: null, failed: false });
    api
      .provenance(subject)
      .then((provenance) => {
        if (mine === latest.current) setOpen({ subject, provenance, failed: false });
      })
      .catch((e: unknown) => {
        console.error("[tufi] reading where this came from failed", e);
        if (mine === latest.current) setOpen({ subject, provenance: null, failed: true });
      });
  }, []);

  const close = useCallback(() => {
    latest.current += 1;
    setOpen(null);
  }, []);

  return { open, show, close };
}
