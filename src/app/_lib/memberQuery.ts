// The query carried from one member page to the next (D-203, the code review of D-059): `?scorer=standin`
// and its like stay on every link and move between member pages. The open-member mark never does (D-239).
import { OPENED_PARAM } from "./memberOpen";

/** "?scorer=standin" from a location's search, without the open-member mark; "" when nothing is left. */
export function carriedQuery(search: string): string {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  params.delete(OPENED_PARAM);
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** A member page's address with the carried query. */
export const withQuery = (path: string, query: string): string => `${path}${query}`;

/** A member page's address with the carried query and one parameter set, such as `via=tufi` (D-249, D-076). */
export function withParam(path: string, query: string, key: string, value: string): string {
  const params = new URLSearchParams(query.startsWith("?") ? query.slice(1) : query);
  params.set(key, value);
  return `${path}?${params.toString()}`;
}
