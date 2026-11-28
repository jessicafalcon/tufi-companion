// The circle can be hidden (D-053, CIRCLE_ENABLED=false): the server then sends an empty
// `MemberToday.circle`, and the member's screens say nothing about the circle (D-224).
// These are the screens' only tests of it. Nothing of the circle's own page is touched.
import { circleTexts, type MemberToday } from "@/contract";

type Today = Pick<MemberToday, "circle"> | null;

/** True when the day has circle members, and while the day has not been read yet. */
export const circleShown = (today: Today): boolean => today === null || today.circle.length > 0;

/** The address of the circle member's page mirrored beside the member's screen, or none. */
export function mirroredPhoneUrl(today: Pick<MemberToday, "circle" | "demo"> | null): string | undefined {
  return today && circleShown(today) ? today.demo?.circlePageUrls[0] : undefined;
}

/** The cheer line of the session screen, or none: no cheer yet, already hidden, or the circle is hidden. */
export function cheerLine(today: Pick<MemberToday, "circle" | "session"> | null, hiddenCheerAt: string | null): string | null {
  const cheer = today?.session?.lastCheer;
  if (!today || !cheer || !circleShown(today) || cheer.at === hiddenCheerAt) return null;
  return circleTexts.cheerOnMemberScreen(cheer.fromFirstName);
}
