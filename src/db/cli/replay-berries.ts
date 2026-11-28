// npm run replay:berries [-- --rules <file>] [--exercises <folder>] [--member <id>]
//
// Prints, for every session that was awarded berries, what it was given and what it
// would earn under the berry rules in data/berry-rules.json (or the file given with
// --rules). The reps are judged with the exercise files in data/exercises/ (or the folder
// given with --exercises). It reads only. Berries already awarded stay as given (D-037).
import { resolve } from "node:path";
import { parseArgs } from "node:util";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { systemClock } from "../clock";
import { loadBerryRules, loadExercises } from "../data-files";
import type { Database } from "../event-store";
import { replayBerries } from "../workflow/berries";

const { values } = parseArgs({
  options: { rules: { type: "string" }, exercises: { type: "string" }, member: { type: "string" } },
});

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("replay:berries: DATABASE_URL is not set.");
  process.exit(1);
}

const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  const berryRules = values.rules ? loadBerryRules(resolve(values.rules)) : loadBerryRules();
  const exercises = values.exercises ? loadExercises(resolve(values.exercises)) : loadExercises();
  const lines = await replayBerries({ database: drizzle(sql) as Database, clock: systemClock, berryRules, exercises }, values.member);

  console.log(`Replay under ${berryRules.versionId}: ${JSON.stringify(berryRules.data)}`);
  console.log("Nothing is written. Berries already awarded stay as given.\n");
  const row = (cells: string[]) => cells.map((cell, i) => cell.padEnd([12, 10, 10, 10, 8, 8, 9, 22, 12, 22][i])).join("");
  console.log(row(["day", "session", "detected", "met form", "target", "circle", "awarded", "under", "would earn", "under"]));
  for (const line of lines) {
    console.log(
      row([
        line.day + (line.isSample ? "*" : ""),
        line.sessionId.slice(0, 8),
        String(line.totals.detected),
        String(line.totals.metForm),
        String(line.totals.target),
        line.circleJoined ? "joined" : "-",
        String(line.awarded.total),
        line.awarded.ruleVersion,
        String(line.wouldEarn.total),
        line.wouldEarn.ruleVersion,
      ]),
    );
  }
  const awarded = lines.reduce((sum, line) => sum + line.awarded.total, 0);
  const would = lines.reduce((sum, line) => sum + line.wouldEarn.total, 0);
  console.log(`\n${lines.length} session(s). Awarded and kept: ${awarded}. Under ${berryRules.versionId} they would earn: ${would}.`);
  if (lines.some((line) => line.isSample)) console.log("* sample data");
} catch (error) {
  // A refusal we know (a missing exercise file) is one plain sentence. Anything else keeps its trace.
  if (error instanceof Error && error.name === "WorkflowError") {
    console.error(`replay:berries: ${error.message} The reps cannot be judged without it. Use --exercises <folder> to point at the exercise files.`);
  } else {
    console.error("replay:berries: failed.", error);
  }
  process.exitCode = 1;
} finally {
  await sql.end();
}
