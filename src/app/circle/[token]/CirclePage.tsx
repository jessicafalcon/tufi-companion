"use client";

import { useCallback } from "react";
import { api } from "../../_lib/api";
import { usePolling } from "../../_lib/usePolling";
import { useTap } from "../../_lib/useTap";
import { CircleView } from "./CircleView";

/** Polls the circle's view once a second and sends this person's taps. Used on a phone. */
export function CirclePage({ token }: { token: string }) {
  const load = useCallback(() => api.circleView(token), [token]);
  // A failed read keeps what the page showed. With an unknown link there is never data, and the page is empty.
  const { data, version, refresh } = usePolling(load, "the circle's view");
  // A refused or failed tap shows nothing: the page has fixed text only (D-202, D-205).
  const { busy, tap } = useTap(refresh, version);
  return (
    <CircleView
      view={data}
      busy={busy}
      onAccept={tap(() => api.circleAccept(token))}
      onDecline={tap(() => api.circleDecline(token))}
      onCheer={tap(() => api.circleCheer(token))}
    />
  );
}
