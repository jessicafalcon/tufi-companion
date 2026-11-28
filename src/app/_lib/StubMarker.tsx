import { Label } from "@/components";
import { API_IS_STUB } from "./api";

// STUB: replace with fetch when the backend lane lands. This marker disappears with API_BASE = "/api".
/** Shown on the member's screens while they run on the fake API. Never on the circle member's page. */
export function StubMarker() {
  return API_IS_STUB ? <Label tone="warn">stub data: the API is not connected yet</Label> : null;
}
