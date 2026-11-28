// Where GET /api/demo/open-member sends the browser after signing it in (D-062, D-137): a path inside
// the app, or `/`. The answer is a relative path, so no host is ever written into the redirect.

const PLACEHOLDER = "http://placeholder.invalid";

/** The path to send the browser to: `next` when it is a path inside the app, normalised; otherwise `/`. */
export function safeNextPath(next: string | null | undefined): string {
  if (!next || next[0] !== "/" || next[1] === "/" || next[1] === "\\") return "/";
  // Browsers drop tabs and newlines and read `\` as `/`, so none of them, and no space, is allowed anywhere.
  if (/[\u0000- \u007f\\]/.test(next)) return "/";
  let url: URL;
  try {
    url = new URL(next, PLACEHOLDER);
  } catch {
    return "/";
  }
  if (url.origin !== PLACEHOLDER) return "/";
  const path = `${url.pathname}${url.search}${url.hash}`;
  // Normalising can make `//`: `/.//evil.example` becomes `//evil.example`, which a browser reads as another host.
  if (!path.startsWith("/") || path.startsWith("//")) return "/";
  return path;
}
