// Reads the versioned data files in data/. Rules take the parsed data as an argument;
// they never open a file. A file's version id is its label plus the first 8 characters
// of its SHA-256 (docs/contract.md, section 5), and is stored with every result it produced.
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { z } from "zod";
import { BerryRules, EnergyRules, Exercise, SlotRules } from "@/contract";

export type Versioned<T> = { data: T; versionId: string };

/** The data folder. Commands and the app both run from the repository root. */
export const dataDir = () => join(process.cwd(), "data");

export function loadDataFile<S extends z.ZodType<{ version: string }>>(path: string, schema: S): Versioned<z.infer<S>> {
  const bytes = readFileSync(path);
  const data = schema.parse(JSON.parse(bytes.toString("utf8")));
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 8);
  return { data, versionId: `${data.version}@${hash}` };
}

export const loadSlotRules = (path = join(dataDir(), "slot-rules.json")) => loadDataFile(path, SlotRules);
export const loadEnergyRules = (path = join(dataDir(), "energy-rules.json")) => loadDataFile(path, EnergyRules);
export const loadBerryRules = (path = join(dataDir(), "berry-rules.json")) => loadDataFile(path, BerryRules);

/**
 * Every exercise file in data/exercises/, by exercise id. The files belong to the scorer lane.
 * An empty object when the folder does not exist yet.
 */
export function loadExercises(dir = join(dataDir(), "exercises")): Record<string, Versioned<Exercise>> {
  if (!existsSync(dir)) return {};
  const files = readdirSync(dir).filter((name) => name.endsWith(".json")).sort();
  return Object.fromEntries(
    files.map((name) => {
      const exercise = loadDataFile(join(dir, name), Exercise);
      return [exercise.data.id, exercise];
    }),
  );
}
