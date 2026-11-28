"use client";

import { useEffect } from "react";
import { API_BASE } from "../_lib/api";
import { openMember } from "../_lib/memberOpen";

/**
 * Drawn by the member layout in place of the page when the visitor must be signed in first (D-062, D-239):
 * it sends the browser through the route, back to the page and query asked for. It shows nothing.
 */
export function OpenMember() {
  useEffect(() => {
    void openMember(API_BASE, `${window.location.pathname}${window.location.search}`);
  }, []);
  return null;
}
