import { describe, expect, it } from "vitest";
import { ApiError } from "@/contract";
import { WorkflowError } from "@/db/workflow/errors";
import { HttpError, respond } from "./http";

describe("how a route's error becomes a response", () => {
  it("a refusal is 403 with the code refused", async () => {
    const response = await respond(async () => {
      throw new WorkflowError("refused", "Not now.");
    });
    expect(response.status).toBe(403);
    expect(ApiError.parse(await response.json()).error).toEqual({ code: "refused", message: "Not now." });
  });

  it("an unexpected error is 500, is not called refused, and shows no detail", async () => {
    const quiet = console.error;
    console.error = () => {};
    try {
      const response = await respond(async () => {
        throw new Error("connection to 10.0.0.5 lost: password=hunter2");
      });
      expect(response.status).toBe(500);
      const body = await response.json();
      expect(body).toEqual({ error: { code: "server_error", message: "Something went wrong on the server." } });
      expect(body.error.code).not.toBe("refused");
    } finally {
      console.error = quiet;
    }
  });

  it("a database error code is not mistaken for one of ours", async () => {
    const quiet = console.error;
    console.error = () => {};
    try {
      const response = await respond(async () => {
        throw Object.assign(new Error("duplicate key"), { code: "23505" });
      });
      expect(response.status).toBe(500);
    } finally {
      console.error = quiet;
    }
  });

  it("the other codes keep their statuses", async () => {
    const status = async (error: Error) => (await respond(async () => { throw error; })).status;
    expect(await status(new HttpError("not_signed_in", "x"))).toBe(401);
    expect(await status(new WorkflowError("not_found", "x"))).toBe(404);
    expect(await status(new WorkflowError("invalid_body", "x"))).toBe(422);
  });
});
