import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

// Architecture rules (D-031). They turn three design rules into lint errors:
//   1. Every model call goes through src/model/.
//   2. Rules in src/domain/ are pure: no clock, no database, no network.
//   3. Nothing in src/scorer/ sends anything anywhere: the video stays in the browser.
// A later block replaces an earlier block's rule of the same name, so each block
// repeats the provider ban.

const modelProviders = {
  group: ["@anthropic-ai/*", "@aws-sdk/*", "openai", "openai/*", "ai", "@ai-sdk/*"],
  message: "Model providers are imported only in src/model/. Call interpret(task, facts) instead.",
};

const noClock = [
  {
    selector: "NewExpression[callee.name='Date'][arguments.length=0]",
    message: "Rules never read the time. Take a Clock as an argument.",
  },
  {
    selector: "CallExpression[callee.object.name='Date'][callee.property.name='now']",
    message: "Rules never read the time. Take a Clock as an argument.",
  },
];

const noNetwork = [
  { name: "fetch", message: "No network call here." },
  { name: "XMLHttpRequest", message: "No network call here." },
  { name: "WebSocket", message: "No network call here." },
  { name: "EventSource", message: "No network call here." },
];

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // public/models/ holds the pose and face models and the library's own minified loader.
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", ".claude/**", "node_modules/**", "public/models/**"]),

  {
    name: "tufi/model-calls-only-in-src-model",
    files: ["src/**/*.{ts,tsx}", "scripts/**/*.{js,mjs,ts}"],
    ignores: ["src/model/**"],
    rules: {
      "no-restricted-imports": ["error", { patterns: [modelProviders] }],
    },
  },

  {
    name: "tufi/domain-rules-are-pure",
    files: ["src/domain/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            modelProviders,
            {
              group: ["@/db", "@/db/*", "drizzle-orm", "drizzle-orm/*", "postgres", "next", "next/*", "@/model", "@/model/*", "@/app/*"],
              message: "Rules in src/domain/ are pure functions over data. They do not touch the database, the model or the framework.",
            },
          ],
        },
      ],
      "no-restricted-syntax": ["error", ...noClock],
      "no-restricted-globals": ["error", ...noNetwork],
    },
  },

  {
    name: "tufi/scorer-sends-nothing",
    files: ["src/scorer/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            modelProviders,
            {
              group: ["@/db", "@/db/*", "@/model", "@/model/*", "@/app/*"],
              message: "The scorer runs in the browser and returns rep results to the session screen. It imports only the contract and src/domain/.",
            },
          ],
        },
      ],
      "no-restricted-globals": ["error", ...noNetwork],
      "no-restricted-syntax": [
        "error",
        {
          selector: "CallExpression[callee.property.name='sendBeacon']",
          message: "The scorer sends nothing. The session screen posts the rep results.",
        },
      ],
    },
  },
]);

export default eslintConfig;
