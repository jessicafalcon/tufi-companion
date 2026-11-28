// The demo test (task 2.6): the five beats in a browser, through the real routes, from a reset database.
//   npm run test:demo
// It needs the local Postgres (npm run dev:up, or `docker compose up -d db`). It starts its own
// app on port 3100, with the button stand-in for the camera, so nobody has to be in front of it.
// To run it against an app that is already running, for example through the tunnel:
//   DEMO_BASE_URL=https://....trycloudflare.com DEMO_KEY=<the key that app uses> npm run test:demo
// The demo's own settings (D-053 to D-062): npm run test:demo:stage (DEMO_STAGE=1) runs tests/e2e/stage.spec.ts
// on its own app on port 3101, with the slot by energy, the wearable fixture, the circle hidden, the nudge
// shown in the app only (never WhatsApp) and the app opening on Today. Against a running app, start it with
// those settings and pass DEMO_BASE_URL as above.
import { defineConfig, devices } from "@playwright/test";

const external = process.env.DEMO_BASE_URL;
const stage = process.env.DEMO_STAGE === "1";
const port = stage ? 3101 : 3100;
const demoKey = process.env.DEMO_KEY ?? "local-demo-key";
const databaseUrl = process.env.DEMO_DATABASE_URL ?? "postgres://tufi:tufi@localhost:54329/tufi";

export default defineConfig({
  testDir: "tests/e2e",
  testMatch: stage ? /stage\.spec\.ts$/ : /five-beats\.spec\.ts$/,
  timeout: 90_000,
  workers: 1,
  reporter: [["list"]],
  outputDir: "test-results/demo",
  use: {
    baseURL: external ?? `http://localhost:${port}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } } }],
  webServer: external
    ? undefined
    : {
        command: `npm run migrate && npx next dev --port ${port}`,
        url: `http://localhost:${port}/api/health`,
        reuseExistingServer: false,
        timeout: 120_000,
        env: {
          DATABASE_URL: databaseUrl,
          DEMO_RESET_ENABLED: "true",
          DEMO_KEY: demoKey,
          MODEL_PROVIDER: "recorded",
          CALENDAR_DRIVER: "fixture",
          SCORER_DEFAULT: "standin",
          ...(stage
            ? { SLOT_PICK: "energy", WEARABLE_DRIVER: "fixture", CIRCLE_ENABLED: "false", NUDGE_DRIVER: "page", MEMBER_OPEN: "true" }
            : {}),
        },
      },
});
