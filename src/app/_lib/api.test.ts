// D-229: an error answer's code is read with the contract's ApiError first, and a code its list does
// not have is kept as it was sent.
import { describe, expect, it } from "vitest";
import { ApiError } from "@/contract";
import { errorOf } from "./api";

describe("reading an error answer (D-229)", () => {
  it("reads a code of the contract as before", () => {
    const body = { error: { code: "refused", message: "The key was not accepted." } };
    expect(ApiError.safeParse(body).success).toBe(true);
    expect(errorOf(body, 409)).toEqual({ code: "refused", message: "The key was not accepted." });
  });

  it("keeps a code the contract's list does not have, such as not_free_now (D-055)", () => {
    const body = { error: { code: "not_free_now", message: "The member is not free now." } };
    expect(errorOf(body, 409)).toEqual({ code: "not_free_now", message: "The member is not free now." });
    expect(errorOf({ error: { code: "not_free_now" } }, 409)).toEqual({ code: "not_free_now", message: "HTTP 409" });
  });

  it("answers 'unknown' for anything that is not an error of the routes' shape", () => {
    for (const body of [null, "Bad gateway", {}, { error: "no" }, { error: { message: "no code" } }, { error: { code: 7 } }]) expect(errorOf(body, 502)).toEqual({ code: "unknown", message: "HTTP 502" });
  });
});
