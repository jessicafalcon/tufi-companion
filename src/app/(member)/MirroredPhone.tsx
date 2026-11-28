"use client";

import { PhoneFrame } from "@/components";
import { mirroredPhoneUrl } from "./circleShown";
import { useMemberToday } from "./MemberTodayProvider";

/** The first circle member's page, in a frame beside the member's screen. Only in the demo, and not when the circle is hidden (D-224). */
export function MirroredPhone() {
  const { today } = useMemberToday();
  const url = mirroredPhoneUrl(today);
  return url ? <PhoneFrame src={url} caption="A circle member's phone, mirrored" testId="mirrored-phone" /> : null;
}
