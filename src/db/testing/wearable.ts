// A made-up wearable for tests (D-053). Nothing here comes from the real fixture.
import type { EnergyRules, Night, WearableAdapter } from "@/contract";
import { addDays, parisInstant } from "@/domain/time";
import type { Versioned } from "../data-files";

/** The contract's values, as a test double of data/energy-rules.json. */
export const testEnergyRules: Versioned<EnergyRules> = {
  data: { version: "energy-test", baselineNights: 28, minValidNights: 14, wakeLowMinutes: 60, dipStart: "13:00", dipMinutes: 90, dipMaxExtraMinutes: 90, eveningLowMinutesBeforeBedtime: 120, fixtureShiftWeeks: 52 },
  versionId: "energy-test@testtest",
};

/**
 * Twenty nights before `today`, each 23:30 to 07:20 with 420 minutes asleep, and the night of
 * `today`, 23:40 to 07:20 with 380 minutes. With the contract's values that gives a debt of 40 and,
 * for `today`, the windows 00:00 to 08:20, 13:00 to 15:10 and 21:30 to 24:00. A later day has the
 * usual night: 00:00 to 08:20, 13:00 to 14:30 and 21:30 to 24:00.
 * `asked` records every read.
 */
export function madeUpWearable(today: string, nights = 20): WearableAdapter & { asked: [string, string, string][] } {
  const night = (day: string, startMinutes: number, minutesAsleep: number): Night => ({
    day,
    start: parisInstant(addDays(day, -1), startMinutes),
    end: parisInstant(day, 7 * 60 + 20),
    minutesAsleep,
  });
  const all = [...Array.from({ length: nights }, (_, i) => night(addDays(today, -(i + 1)), 23 * 60 + 30, 420)), night(today, 23 * 60 + 40, 380)];
  const asked: [string, string, string][] = [];
  return {
    asked,
    async readNights(memberId, from, to) {
      asked.push([memberId, from, to]);
      return all.filter((n) => n.day >= from && n.day <= to);
    },
  };
}
