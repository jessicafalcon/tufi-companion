// Loads what the output check reads from data/: the ordinary words a sentence may begin with.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { CheckConfig } from "./check";
import { checkOutput } from "./check";
import type { OutputCheck } from "./interpret";

/** data/sentence-starters.json */
const SentenceStarters = z.object({ version: z.string().min(1), note: z.string().optional(), words: z.array(z.string().regex(/^[a-z]+$/)).min(1) });

export function loadCheckConfig(path = join(process.cwd(), "data", "sentence-starters.json")): CheckConfig {
  const file = SentenceStarters.parse(JSON.parse(readFileSync(path, "utf8")));
  return { sentenceStarters: new Set(file.words) };
}

/** The full output check, with the data file read once. */
export function outputCheck(config: CheckConfig = loadCheckConfig()): OutputCheck {
  return (task, facts, text) => checkOutput(task, facts, text, config);
}
