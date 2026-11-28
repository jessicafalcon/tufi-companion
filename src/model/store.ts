// The log of every model call: one row of `model_calls` per call, including rejected and
// failed ones, each attempt its own row. It is also how a sentence that passed is written
// once: the wrapper reads the attempts for a task and facts hash before it calls a model.
import { and, desc, eq } from "drizzle-orm";
import type { ModelCall, ModelTask } from "@/contract";
import type { Database } from "@/db/event-store";
import { modelCalls } from "@/db/schema";

export type StoredCall = ModelCall & { factsHash: string };

export interface ModelCallStore {
  /** Every logged attempt for this task and these facts, newest first. */
  attempts(task: ModelTask, factsHash: string): Promise<StoredCall[]>;
  findById(id: string): Promise<StoredCall | null>;
  insert(call: StoredCall): Promise<void>;
}

const toStored = (row: typeof modelCalls.$inferSelect): StoredCall => ({
  id: row.id,
  task: row.task,
  factsHash: row.factsHash,
  provider: row.provider,
  model: row.model,
  facts: row.facts,
  output: row.output,
  checkPassed: row.checkPassed,
  checkReason: row.checkReason,
  usedTemplate: row.usedTemplate,
  latencyMs: row.latencyMs,
  createdAt: row.createdAt.toISOString(),
});

export function databaseStore(database: Database): ModelCallStore {
  return {
    async attempts(task, hash) {
      const rows = await database
        .select()
        .from(modelCalls)
        .where(and(eq(modelCalls.task, task), eq(modelCalls.factsHash, hash)))
        .orderBy(desc(modelCalls.createdAt))
        .limit(50);
      return rows.map(toStored);
    },
    async findById(id) {
      const [row] = await database.select().from(modelCalls).where(eq(modelCalls.id, id)).limit(1);
      return row ? toStored(row) : null;
    },
    async insert(call) {
      await database.insert(modelCalls).values({ ...call, createdAt: new Date(call.createdAt) });
    },
  };
}

/** A store in memory, for tests that need no database. */
export function memoryStore(): ModelCallStore & { calls: StoredCall[] } {
  const calls: StoredCall[] = [];
  return {
    calls,
    async attempts(task, hash) {
      return calls.filter((c) => c.task === task && c.factsHash === hash).reverse();
    },
    async findById(id) {
      return calls.find((c) => c.id === id) ?? null;
    },
    async insert(call) {
      calls.push(call);
    },
  };
}
