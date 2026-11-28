// Where GET /api/demo/open-member sends the browser (D-137): a path inside the app, or `/`.
import { describe, expect, it } from "vitest";
import { safeNextPath } from "./next-path";

describe("safeNextPath", () => {
  it("keeps a path inside the app, with its query and fragment", () => {
    expect(safeNextPath("/")).toBe("/");
    expect(safeNextPath("/scorecard")).toBe("/scorecard");
    expect(safeNextPath("/physician-log?day=2026-11-28#today")).toBe("/physician-log?day=2026-11-28#today");
    expect(safeNextPath("/a/../scorecard")).toBe("/scorecard");
  });

  it("sends anything else to /", () => {
    for (const next of [
      null,
      undefined,
      "",
      "scorecard",
      "//evil.example",
      "//evil.example/scorecard",
      "///evil.example",
      "https://evil.example/",
      "http:/evil.example",
      "/\\evil",
      "/\\\\evil.example",
      "\\\\evil.example",
      "/scorecard\\..\\evil",
      "javascript:alert(1)",
      " /scorecard",
      "/\t/evil.example",
      "/\n/evil.example",
      "/\r\n/evil.example",
      "/ /evil.example",
      "/.//evil.example",
      "/./\\evil.example",
      "/\u0000",
    ]) {
      expect(safeNextPath(next), JSON.stringify(next)).toBe("/");
    }
  });

  it("percent-encoded characters stay a path on this site", () => {
    expect(safeNextPath("/%2F%2Fevil.example")).toBe("/%2F%2Fevil.example");
    expect(safeNextPath("/%5Cevil.example")).toBe("/%5Cevil.example");
    expect(safeNextPath("/%00")).toBe("/%00");
  });
});
