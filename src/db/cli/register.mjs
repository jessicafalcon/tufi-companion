// Lets Node run the TypeScript commands in this folder directly, with no build step and
// no extra package (D-104): `node --import ./src/db/cli/register.mjs src/db/cli/<command>.ts`.
// Node strips the types itself. This hook adds the two things the app's bundler does
// and Node does not: the "@/" alias for src/, and imports written without ".ts".
import { existsSync, statSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const src = new URL("../../", import.meta.url);

registerHooks({
  resolve(specifier, context, nextResolve) {
    const fromOurCode = context.parentURL?.startsWith("file:") && !context.parentURL.includes("/node_modules/");
    const aliased = specifier.startsWith("@/");
    if (!fromOurCode || !(aliased || specifier.startsWith("."))) return nextResolve(specifier, context);

    const url = aliased ? new URL(specifier.slice(2), src) : new URL(specifier, context.parentURL);
    const path = fileURLToPath(url);
    if (existsSync(path) && statSync(path).isFile()) return nextResolve(url.href, context);
    for (const candidate of [`${path}.ts`, `${path}/index.ts`]) {
      if (existsSync(candidate)) return nextResolve(pathToFileURL(candidate).href, context);
    }
    return nextResolve(specifier, context);
  },
});
