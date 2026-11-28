// The model layer as the rest of the app sees it. Everything that wants a sentence goes
// through `sentences()`; nothing outside src/model/ imports a provider.
import { ModelProvider, type Clock } from "@/contract";
import type { Database } from "@/db/event-store";
import { outputCheck } from "./check-config";
import { createInterpreter, type Interpreter } from "./interpret";
import type { Provider } from "./provider";
import { anthropicProvider } from "./providers/anthropic";
import { recordedProvider } from "./providers/recorded";
import { databaseStore } from "./store";

/** The provider named by MODEL_PROVIDER (default `recorded`), with the model from MODEL_NAME. */
export function providerFromEnv(name: string | undefined = process.env.MODEL_PROVIDER, model: string | undefined = process.env.MODEL_NAME): Provider {
  const provider = ModelProvider.parse(name || "recorded");
  switch (provider) {
    case "recorded":
      return recordedProvider();
    case "anthropic":
      return anthropicProvider({ model });
    case "bedrock":
      throw new Error('MODEL_PROVIDER="bedrock" is not built yet. Use "anthropic" or "recorded".');
  }
}

let shared: Interpreter | undefined;

/** The one interpreter of this process. One per process, so that its guard against a second call for the same facts holds. */
export function sentences(database: Database, clock: Clock): Interpreter {
  shared ??= createInterpreter({ provider: providerFromEnv(), store: databaseStore(database), clock, check: outputCheck() });
  return shared;
}

export type { Interpreter } from "./interpret";
