# The build's "dynamic filesystem access" warnings

27 Nov 2026, main session, at Jessica's request. **Not built.** This note is here in case it is built later. Nothing in it changes what the app does.

## What the build says

`npm run build` (and so `npm run dev:up`, the Docker image and Qovery) prints eight warnings of this form:

> Warning: Dynamic filesystem access causes tracing of the whole project

Each points at a place where server code reads a data file with a path built at run time:

| File | Line | Reads |
| --- | --- | --- |
| `src/db/data-files.ts` | 30, 31, 34 | `data/exercises/*.json` (`loadExercises`) |
| `src/db/calendar.ts` | 45 | `data/fixtures/calendar.json` |
| `src/db/seed.ts` | 17 | `data/seed.json` (line 20 also reads `data/exercise-database.json`) |
| `src/db/workflow/routine.ts` | 21 | `data/exercise-database.json` |
| `src/model/check-config.ts` | 13 | `data/sentence-starters.json` |
| `src/model/providers/recorded.ts` | 35 | the recorded model answers |

The paths all start from `dataDir()` in `src/db/data-files.ts` line 13: `join(process.cwd(), "data")`.

## Why Next.js warns

`next.config.ts` sets `output: "standalone"`. For that output, Next.js reads the server code at build time to work out which files the server will open, and copies only those into `.next/standalone`. A path built at run time cannot be worked out, so it copies the whole project instead.

## What it costs today

Measured on the image built at 21:44 Paris, 27 Nov:

- The image is 431 MB. `/app` inside it is 93 MB, nearly all `node_modules`.
- Swept in by the tracing and not needed at run time: `src/` (2.4 MB), `CLAUDE.md`, `AGENTS.md`, `tsconfig.json`, `tsconfig.tsbuildinfo`, `vitest.config.mts`, `playwright.config.ts`, `eslint.config.mjs`, `drizzle.config.ts`.
- **No secret is swept in.** `.dockerignore` keeps `.env`, `.env.*` (except `.env.example`), `.git`, `.claude`, `docs` and `tests` out of the build context, so the tracing never sees them.
- **The app works.** The Dockerfile copies `data/` into the image itself (`COPY --from=build /app/data ./data`), so every read finds its file whatever the tracing decides.

On a container host such as Qovery the cost is a few MB of image and a few seconds of build and push. It matters more on serverless hosts that limit a function's size; we do not deploy to one.

## How to remove the warnings

Two ways. Check the Next.js 16 guide in `node_modules/next/dist/docs/` (output file tracing, standalone output) before choosing; the options below are what the warning itself proposes.

1. **Tell the tracer to skip these reads (recommended).** Add `/*turbopackIgnore: true*/` as the first argument comment in each flagged call, for example `readFileSync(/*turbopackIgnore: true*/ path, "utf8")`. Safe, because the Dockerfile copies `data/` explicitly, and the reads that the tests and `seed:demo` make outside the image are unaffected. Eight call sites, one line each.
2. **Make the paths visible to the build:** a literal path per file, for example `path.join(process.cwd(), "data", "seed.json")`. The tracer then copies exactly those files. More edits, and `loadExercises` reads a whole folder, so it would still need option 1 or a listed set of files.

Owner: the backend lane (`src/db/`, `src/model/`).

## How to check it, once built

1. `npm run build`: no "Dynamic filesystem access" warning.
2. Rebuild the image, then `docker exec together-app-1 ls /app`: no `src`, `CLAUDE.md` or config files beside `server.js`, `data`, `public` and `node_modules`. Compare `docker image ls tufi-app:local` with 431 MB.
3. `curl http://localhost:3000/api/health` answers 200, and the demo test passes against the image: `DEMO_BASE_URL=http://localhost:3000 DEMO_KEY=local-demo-key npm run test:demo`. This shows that the exercises, berry rules, seed, calendar fixture and recorded answers are still read. The demo test resets the database, so look at the day's latest event first.
4. `scripts/check.sh` passes.
