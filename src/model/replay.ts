// Replay: run logged facts through a chosen provider and compare what it writes now with
// what was logged. It reads `model_calls` and writes nothing to the database.
import { MODEL_TIMEOUT_MS, ModelTask, factsByTask, type FactsFor } from "@/contract";
import type { OutputCheck } from "./interpret";
import { outputSchemas, outputText, ProviderError, type OutputFor, type Provider } from "./provider";
import type { StoredCall } from "./store";
import { templateSentence } from "./templates";

export type ReplayLine = {
  task: ModelTask;
  factsHash: string;
  facts: unknown;
  /** What the log holds for these facts. */
  logged: { provider: string; model: string; output: string | null; passed: boolean; reason: string | null };
  /** What the chosen provider writes now, and whether it passes the check. */
  replayed: { provider: string; model: string; output: string | null; raw: unknown; passed: boolean; reason: string | null; latencyMs: number };
  /** What is shown when a call is rejected. */
  template: string;
};

/** One line per logged call, in the order given. The provider is called once per line, with the contract's time limit. */
export async function replay(calls: readonly StoredCall[], provider: Provider, check: OutputCheck, timeoutMs = MODEL_TIMEOUT_MS): Promise<ReplayLine[]> {
  const lines: ReplayLine[] = [];
  for (const call of calls) {
    const task = ModelTask.parse(call.task);
    const facts = factsByTask[task].parse(call.facts) as FactsFor<typeof task>;
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    const started = performance.now();
    let output: string | null = null;
    let raw: unknown = null;
    let reason: string | null = null;
    try {
      raw = await Promise.race([
        provider.generate(task, facts as never, { signal: abort.signal }),
        new Promise<never>((_, reject) => abort.signal.addEventListener("abort", () => reject(new ProviderError(`slower than ${timeoutMs} ms`)))),
      ]);
      const parsed = outputSchemas[task].safeParse(raw);
      if (!parsed.success) reason = "output does not fit the schema";
      else {
        output = outputText(task, parsed.data as OutputFor<typeof task>);
        const verdict = check(task, facts as never, output);
        if (!verdict.ok) reason = verdict.reason;
      }
    } catch (error) {
      reason = error instanceof ProviderError ? error.reason : `call failed: ${error instanceof Error ? error.name : "unknown error"}`;
    } finally {
      clearTimeout(timer);
    }
    lines.push({
      task,
      factsHash: call.factsHash,
      facts,
      logged: { provider: call.provider, model: call.model, output: call.output, passed: call.checkPassed, reason: call.checkReason },
      replayed: { provider: provider.name, model: provider.model, output, raw, passed: reason === null, reason, latencyMs: Math.round(performance.now() - started) },
      template: templateSentence(task, facts as never).text,
    });
  }
  return lines;
}

const wrap = (text: string, width: number): string[] => {
  const lines: string[] = [];
  let line = "";
  for (const word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  return line ? [...lines, line] : lines;
};

/** The two outputs side by side, the logged one on the left and the replayed one on the right, with the template below. */
export function formatReplay(lines: readonly ReplayLine[], width = 56): string {
  const out: string[] = [];
  const row = (left: string, right: string) => out.push(`  ${left.padEnd(width)}  |  ${right}`.trimEnd());
  for (const line of lines) {
    out.push(`${line.task}   facts ${line.factsHash.slice(-12)}   ${JSON.stringify(line.facts)}`);
    row(`LOGGED: ${line.logged.provider} ${line.logged.model}`, `NOW: ${line.replayed.provider} ${line.replayed.model} (${line.replayed.latencyMs} ms)`);
    row(line.logged.passed ? "passed the check" : `REJECTED: ${line.logged.reason}`, line.replayed.passed ? "passed the check" : `REJECTED: ${line.replayed.reason}`);
    const left = wrap(line.logged.output ?? "(no output)", width);
    const right = wrap(line.replayed.output ?? "(no output)", width);
    for (let i = 0; i < Math.max(left.length, right.length); i += 1) row(left[i] ?? "", right[i] ?? "");
    out.push(`  template: ${line.template}`, "");
  }
  const passed = lines.filter((l) => l.replayed.passed).length;
  out.push(`${lines.length} logged call(s) replayed. ${passed} passed the check now; ${lines.length - passed} would show the template. Nothing was written to the database.`);
  return out.join("\n");
}
