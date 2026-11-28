// STUB: replace with fetch when the backend lane lands.
// Serves the in-memory fake at /stub-api/..., in the shapes of the contract's /api routes (D-200).
import { createStubBackend, type StubBackend } from "../../_stub/backend";

// One fake for the whole server, kept across hot reloads.
const holder = globalThis as typeof globalThis & { __tufiStubBackend?: StubBackend };
const backend = (holder.__tufiStubBackend ??= createStubBackend({ now: () => new Date().toISOString() }, { memberOpen: () => process.env.MEMBER_OPEN === "true" }));

// The fake answers only when the app was started for the screens lane's own checks.
const enabled = () => process.env.NEXT_PUBLIC_API_BASE === "/stub-api";
const notFound = () => Response.json({ error: { code: "not_found", message: "Not found." } }, { status: 404 });

export async function GET(request: Request, ctx: RouteContext<"/stub-api/[...path]">) {
  if (!enabled()) return notFound();
  const { path } = await ctx.params;
  const { status, body, location, setCookie } = backend.handle("GET", path, undefined, new URL(request.url).searchParams);
  // The open-member route (D-062): a 303 with the member's cookie, to an address inside the app.
  if (location) return new Response(null, { status, headers: { location: new URL(location, request.url).toString(), ...(setCookie ? { "set-cookie": setCookie } : {}) } });
  return Response.json(body, { status });
}

export async function POST(request: Request, ctx: RouteContext<"/stub-api/[...path]">) {
  if (!enabled()) return notFound();
  const { path } = await ctx.params;
  const body: unknown = await request.json().catch(() => undefined);
  const result = backend.handle("POST", path, body);
  return Response.json(result.body, { status: result.status, headers: result.setCookie ? { "set-cookie": result.setCookie } : undefined });
}
