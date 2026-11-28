// npm run model:replay -- --provider anthropic|recorded [--model <name>] [--task <task>] [--limit <n>] [--recording <file>] [--save]
//
// Runs the facts logged in model_calls through the chosen provider and prints what was
// logged and what the provider writes now, side by side, with the check's verdict on each.
// It writes nothing to the database. With --save, the outputs that pass the check are added
// to data/recorded-model-outputs.json, which is how the recorded provider gets its answers.
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { desc } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { modelCalls } from "../../db/schema";
import { outputCheck } from "../check-config";
import { factsHash } from "../facts-hash";
import { providerFromEnv } from "../index";
import { loadRecording, recordedProvider, Recording, recordingPath } from "../providers/recorded";
import { formatReplay, replay } from "../replay";
import type { StoredCall } from "../store";

const { values } = parseArgs({
  options: {
    provider: { type: "string" },
    model: { type: "string" },
    task: { type: "string" },
    limit: { type: "string", default: "20" },
    recording: { type: "string" },
    save: { type: "boolean", default: false },
  },
});

const url = process.env.DATABASE_URL;
if (!url || !values.provider) {
  console.error("model:replay: give --provider anthropic|recorded, and set DATABASE_URL.");
  process.exit(1);
}

const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  const provider = values.provider === "recorded" && values.recording ? recordedProvider(loadRecording(values.recording)) : providerFromEnv(values.provider, values.model ?? process.env.MODEL_NAME);
  const rows = await drizzle(sql).select().from(modelCalls).orderBy(desc(modelCalls.createdAt));

  // One line per task and facts: the latest logged call for each.
  const seen = new Set<string>();
  const calls: StoredCall[] = [];
  for (const row of rows) {
    const key = `${row.task}:${JSON.stringify(row.facts)}`;
    if (seen.has(key) || (values.task && row.task !== values.task)) continue;
    seen.add(key);
    calls.push({ ...row, createdAt: row.createdAt.toISOString() });
    if (calls.length >= Number(values.limit)) break;
  }
  if (calls.length === 0) {
    console.log("model:replay: model_calls holds no call yet. Use the app once (or run npm run demo:beats) so that facts are logged.");
  } else {
    const lines = await replay(calls.reverse(), provider, outputCheck());
    console.log(formatReplay(lines));

    if (values.save) {
      if (provider.name === "recorded") {
        console.error("\nmodel:replay: --save needs a provider that writes new outputs, not the recorded one.");
        process.exitCode = 1;
      } else {
        const path = recordingPath();
        const recording = Recording.parse(JSON.parse(readFileSync(path, "utf8")));
        const day = new Date().toISOString().slice(0, 10);
        let added = 0;
        for (const line of lines.filter((l) => l.replayed.passed)) {
          const hash = factsHash(line.task, line.facts);
          recording.outputs = recording.outputs.filter((o) => !(o.task === line.task && o.factsHash === hash));
          recording.outputs.push({ task: line.task, facts: line.facts, factsHash: hash, output: line.replayed.raw, recordedFrom: `${provider.name} ${provider.model}, ${day}` });
          added += 1;
        }
        writeFileSync(path, `${JSON.stringify(recording, null, 2)}\n`);
        console.log(`\nSaved ${added} output(s) that passed the check to ${path}.`);
      }
    }
  }
} catch (error) {
  console.error(`model:replay: failed. ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await sql.end();
}
