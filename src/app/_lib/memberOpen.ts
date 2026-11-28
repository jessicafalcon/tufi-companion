// Opening the app as the member with MEMBER_OPEN (D-062, D-239): where a signed-out member screen goes,
// and the guard that stops it going round in circles. The setting comes from the member layout (a prop),
// never from a browser variable.

/** The demo page: the way in when the setting is off, and the fall back when the route cannot help. */
export const DEMO_PAGE = "/demo";
/**
 * The mark of one round trip through the route, kept on `next` (D-239, the code review): the route keeps
 * the query, so a page that comes back still signed out sees it and gives up. It needs no storage, so it
 * works in a browser that blocks cookies and storage alike.
 */
export const OPENED_PARAM = "opened";

let memberOpen = false;
/** Set by the member layout, from the server's setting. */
export function setMemberOpen(open: boolean): void {
  memberOpen = open;
}
export const isMemberOpen = () => memberOpen;

/** The route that signs the visitor in as the member and answers 303 to `next` (contract, section 7). */
export function openMemberUrl(apiBase: string, next: string): string {
  return `${apiBase}/demo/open-member?next=${encodeURIComponent(next)}`;
}

/** Splits "/path?a=1" into its path and its parameters. */
function split(here: string): { path: string; params: URLSearchParams } {
  const at = here.indexOf("?");
  return at < 0 ? { path: here, params: new URLSearchParams() } : { path: here.slice(0, at), params: new URLSearchParams(here.slice(at + 1)) };
}

/** `here` with the round trip's mark added: where the route sends the browser back. */
export function markedNext(here: string): string {
  const { path, params } = split(here);
  params.set(OPENED_PARAM, "1");
  return `${path}?${params.toString()}`;
}

/** `here` without the mark: the address a signed-in page shows, and what links carry on. */
export function withoutMark(here: string): string {
  const { path, params } = split(here);
  params.delete(OPENED_PARAM);
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

/** Whether to try the route, or give up: a page that already came back from it once gives up. */
export function nextOpenStep(here: string): "try" | "give-up" {
  return split(here).params.has(OPENED_PARAM) ? "give-up" : "try";
}

/**
 * The route's answer to the check (asked without following it): only a redirect means the visitor can be
 * signed in. A 404 (the setting off on the server), a 5xx, anything else, or no answer: the demo page.
 */
export function probeOutcome(answer: { type: string; status: number } | null): "go" | "demo" {
  if (!answer) return "demo";
  return answer.type === "opaqueredirect" || (answer.status >= 300 && answer.status < 400) ? "go" : "demo";
}

/**
 * Where a 401 sends the browser (D-214, D-239): a member route with the setting on, through the route
 * back to the page it is on; anything else (the setting off, the reviewer's routes) to the demo page.
 */
export function signInTarget({ apiPath, open, here, apiBase }: { apiPath: string; open: boolean; here: string; apiBase: string }): string {
  return open && apiPath.startsWith("/member/") ? openMemberUrl(apiBase, markedNext(here)) : DEMO_PAGE;
}

/**
 * Sends the browser through the route to `here`, marked. A page that already made the round trip and is
 * still signed out (cookies blocked, a cookie not taken) goes to the demo page; so does a route that does
 * not answer with a redirect. One round trip at most: the tab never loops (D-239).
 */
let opening = false;
export async function openMember(apiBase: string, here: string): Promise<void> {
  // Once per page: React's development mode starts an effect twice, and a 401 can come from two reads.
  if (opening) return;
  opening = true;
  if (nextOpenStep(here) === "give-up") {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(DEMO_PAGE);
    return;
  }
  const target = openMemberUrl(apiBase, markedNext(here));
  const answer = await fetch(target, { redirect: "manual", cache: "no-store" }).catch(() => null);
  if (probeOutcome(answer) === "demo") {
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(DEMO_PAGE);
    return;
  }
  window.location.replace(target);
}

/** A member page drew signed in: the mark of the round trip leaves the address bar, nothing reloads. */
export function clearOpenMark(): void {
  const here = `${window.location.pathname}${window.location.search}`;
  const clean = withoutMark(here);
  if (clean !== here) window.history.replaceState(window.history.state, "", `${clean}${window.location.hash}`);
}
