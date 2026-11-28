import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { Night } from "@/contract";
import { loadEnergyRules } from "./data-files";
import { fixtureWearable, noWearable, wearableAdapter } from "./wearable";

// Made-up nights in the fixture's format: the dataset's own 2025 dates, clock times without a zone.
// Nothing here comes from the real fixture, which is git-ignored and may not be passed on (D-053).
const madeUp = {
  version: "made-up-wearable-1",
  source: { note: "extra keys of the real file are ignored" },
  nights: [
    { day: "2025-11-29", start: "2025-11-28T23:10", end: "2025-11-29T07:05", minutesAsleep: 431 },
    { day: "2025-11-27", start: "2025-11-27T00:20", end: "2025-11-27T06:40", minutesAsleep: 352 },
    { day: "2025-11-28", start: "2025-11-27T22:55", end: "2025-11-28T06:30", minutesAsleep: 410 },
    { day: "2025-12-01", start: "2025-11-30T23:30", end: "2025-12-01T07:00", minutesAsleep: 400 },
  ],
};

function fileWith(content: unknown): string {
  const path = join(mkdtempSync(join(tmpdir(), "tufi-wearable-")), "wearable.json");
  writeFileSync(path, typeof content === "string" ? content : JSON.stringify(content));
  return path;
}

const rules = { fixtureShiftWeeks: 52 };

describe("the wearable adapter (D-053)", () => {
  it("the data file's shift is 52 weeks, and its version id is the label plus a hash", () => {
    const file = loadEnergyRules();
    expect(file.data.fixtureShiftWeeks).toBe(52);
    expect(file.versionId).toMatch(/^energy-2@[0-9a-f]{8}$/);
  });

  it("'none' is the default and returns no nights", async () => {
    expect(await noWearable.readNights("m1", "2026-11-01", "2026-11-28")).toEqual([]);
    const path = fileWith(madeUp);
    for (const env of [{}, { WEARABLE_DRIVER: "" }, { WEARABLE_DRIVER: "none" }]) {
      // The rules are not even loaded, and the file is not read.
      const adapter = wearableAdapter(env, () => { throw new Error("the rules were read"); }, path);
      expect(await adapter.readNights("m1", "2026-11-01", "2026-11-30")).toEqual([]);
    }
  });

  it("refuses a driver it does not know", () => {
    expect(() => wearableAdapter({ WEARABLE_DRIVER: "garmin" })).toThrow(/not a driver/);
  });

  it("'fixture' answers for a day with the night of 52 weeks earlier, read as Europe/Paris", async () => {
    const adapter = wearableAdapter({ WEARABLE_DRIVER: "fixture" }, () => rules, fileWith(madeUp));
    const nights = await adapter.readNights("m1", "2026-11-26", "2026-11-28");
    // In time order whatever the file's order; day, start and end all moved forward by 364 days.
    expect(nights).toEqual([
      { day: "2026-11-26", start: "2026-11-25T23:20:00.000Z", end: "2026-11-26T05:40:00.000Z", minutesAsleep: 352 },
      { day: "2026-11-27", start: "2026-11-26T21:55:00.000Z", end: "2026-11-27T05:30:00.000Z", minutesAsleep: 410 },
      { day: "2026-11-28", start: "2026-11-27T22:10:00.000Z", end: "2026-11-28T06:05:00.000Z", minutesAsleep: 431 },
    ]);
    for (const night of nights) expect(Night.safeParse(night).success).toBe(true);
    // Saturday stays Saturday.
    expect(new Date("2025-11-29T12:00:00Z").getUTCDay()).toBe(new Date("2026-11-28T12:00:00Z").getUTCDay());
  });

  it("returns the nights whose day is from `from` to `to`, both included", async () => {
    const adapter = fixtureWearable(rules, fileWith(madeUp));
    expect((await adapter.readNights("m1", "2026-11-27", "2026-11-27")).map((n) => n.day)).toEqual(["2026-11-27"]);
    expect((await adapter.readNights("m1", "2026-11-28", "2026-11-30")).map((n) => n.day)).toEqual(["2026-11-28", "2026-11-30"]);
    expect(await adapter.readNights("m1", "2026-12-01", "2026-12-31")).toEqual([]);
    // The dataset's own dates are not answered: they are a year back.
    expect(await adapter.readNights("m1", "2025-11-01", "2025-12-31")).toEqual([]);
  });

  it("the shift comes from the rules", async () => {
    const adapter = fixtureWearable({ fixtureShiftWeeks: 1 }, fileWith(madeUp));
    expect((await adapter.readNights("m1", "2025-12-01", "2025-12-31")).map((n) => n.day)).toEqual(["2025-12-04", "2025-12-05", "2025-12-06", "2025-12-08"]);
  });

  it("an absent file means no nights, not an error", async () => {
    const adapter = wearableAdapter({ WEARABLE_DRIVER: "fixture" }, () => rules, join(tmpdir(), "tufi-no-such-folder", "wearable.json"));
    expect(await adapter.readNights("m1", "2026-11-01", "2026-11-30")).toEqual([]);
  });

  it("a file that is not a wearable fixture is refused", async () => {
    await expect(fixtureWearable(rules, fileWith({ version: "x", nights: [{ day: "2025-11-29", start: "23:10", end: "07:05", minutesAsleep: 431 }] })).readNights("m1", "2026-11-01", "2026-11-30")).rejects.toThrow();
  });
});
