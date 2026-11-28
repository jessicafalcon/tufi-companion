// Shared by every route: the error shape of the contract, and one place that turns
// a thrown error into a status. 401 not signed in, 404, 409 invalid transition, 422 invalid body.
import { ZodError, type z } from "zod";
import type { ApiError } from "@/contract";

type Code = ApiError["error"]["code"];

const statusOf: Record<Code, number> = {
  not_signed_in: 401,
  refused: 403,
  not_found: 404,
  invalid_transition: 409,
  not_free_now: 409,
  invalid_body: 422,
  server_error: 500,
};

export class HttpError extends Error {
  constructor(
    readonly code: Code,
    message: string,
  ) {
    super(message);
    this.name = "HttpError";
  }
}

export function errorResponse(code: Code, message: string): Response {
  const body: ApiError = { error: { code, message } };
  return Response.json(body, { status: statusOf[code] });
}

/**
 * An unexpected failure: status 500 and the code `server_error`, with no detail.
 * `server_error` is not one of the contract's five codes. None of those describes a fault of
 * the server, and `refused` (403) must stay distinct from it. This is a gap in the contract,
 * reported to the main session; a client that parses the body as `ApiError` sees an unknown code.
 */
export function serverErrorResponse(): Response {
  return Response.json({ error: { code: "server_error", message: "Something went wrong on the server." } }, { status: 500 });
}

/** Runs a route and maps what it throws. Anything unexpected is a 500 that is not `refused`. */
export async function respond(work: () => Promise<unknown>): Promise<Response> {
  return respondWith(async () => Response.json(await work()));
}

/** As `respond`, for a route that builds its own answer (a redirect). Errors are mapped the same way. */
export async function respondWith(work: () => Promise<Response>): Promise<Response> {
  try {
    return await work();
  } catch (error) {
    // HttpError, WorkflowError and InvalidTransitionError all carry one of the contract's codes.
    // The code is read from the error itself, not with instanceof: the dev server can load a
    // module twice, and then an error thrown by one copy is not an instance of the other.
    const code = (error as { code?: unknown } | null)?.code;
    if (error instanceof Error && typeof code === "string" && code in statusOf) {
      return errorResponse(code as Code, error.message);
    }
    if (error instanceof ZodError) return errorResponse("invalid_body", summary(error));
    console.error("route failed", error);
    return serverErrorResponse();
  }
}

/** Parses a JSON body with a contract schema. Throws a ZodError (422) when it does not fit. */
export async function readBody<S extends z.ZodType>(request: Request, schema: S): Promise<z.infer<S>> {
  let json: unknown;
  try {
    json = await request.json();
  } catch {
    throw new HttpError("invalid_body", "The body is not JSON.");
  }
  return schema.parse(json);
}

const summary = (error: ZodError) =>
  error.issues.map((issue) => `${issue.path.join(".") || "body"}: ${issue.message}`).join("; ");
