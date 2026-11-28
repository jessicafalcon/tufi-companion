// The wearable adapter (docs/contract.md, section 8; D-053). Nights only: no steps, no heart rate.
// Two drivers, chosen by WEARABLE_DRIVER: 'none' (the default: no nights) and 'fixture'.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { WearableFixture, type EnergyRules, type Night, type WearableAdapter } from "@/contract";
import { shiftedFixtureNights } from "@/domain/energy";
import { dataDir, loadEnergyRules } from "./data-files";

/** The driver that has no wearable: no nights for anyone. */
export const noWearable: WearableAdapter = { readNights: async () => [] };

export const wearableFixturePath = () => join(dataDir(), "fixtures", "wearable.json");

/**
 * The fixture driver. data/fixtures/wearable.json holds one synthetic user's nights with the
 * dataset's own 2025 dates and clock times without a zone. They are read as Europe/Paris, and a
 * day is answered with the night of the day `fixtureShiftWeeks` weeks earlier, so the nights
 * returned carry today's dates. The file is git-ignored: when it is absent there are no nights.
 */
export function fixtureWearable(rules: Pick<EnergyRules, "fixtureShiftWeeks">, path = wearableFixturePath()): WearableAdapter {
  return {
    async readNights(_memberId, from, to): Promise<Night[]> {
      if (!existsSync(path)) return [];
      const fixture = WearableFixture.parse(JSON.parse(readFileSync(path, "utf8")));
      return shiftedFixtureNights(fixture, rules.fixtureShiftWeeks)
        .filter((n) => n.day >= from && n.day <= to)
        .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
    },
  };
}

/** The adapter for this process, chosen by WEARABLE_DRIVER. Unset or empty is 'none'. */
export function wearableAdapter(
  env: Record<string, string | undefined> = process.env,
  rules: () => Pick<EnergyRules, "fixtureShiftWeeks"> = () => loadEnergyRules().data,
  path?: string,
): WearableAdapter {
  const driver = env.WEARABLE_DRIVER || "none";
  if (driver === "none") return noWearable;
  if (driver !== "fixture") throw new Error(`WEARABLE_DRIVER="${driver}" is not a driver. Use "none" or "fixture".`);
  return fixtureWearable(rules(), path);
}
