// CIRCLE_ENABLED=false (D-053) hides the circle: its routes and the member's invitation answer 404.
// Nothing is removed: the states, the tables, the seed and the circle's code stay.
import { circleEnabled } from "@/db/workflow/circle";
import { HttpError } from "./http";

/** Throws the route's 404 when the circle is hidden. Called first, before the token or the cookie is read. */
export function circleOr404(message: string): void {
  if (!circleEnabled()) throw new HttpError("not_found", message);
}

/** The same words as for a token that is unknown or has expired, so a hidden circle tells nothing more. */
export const NO_SUCH_LINK = "This link is not valid.";
