// npm run seed:demo
//
// Returns the database to the seeded start of the demo (data/seed.json), relative to today
// in Europe/Paris, and prints what it wrote. Run it after the last rehearsal: a finished
// session with at least one rep uses up the day's rewarded session (D-121).
import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { timeLabel } from "../../domain/time";
import { calendarAdapter } from "../calendar";
import { systemClock } from "../clock";
import type { Database } from "../event-store";
import { demoToken, loadSeed, resetDemo } from "../seed";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("seed:demo: DATABASE_URL is not set.");
  process.exit(1);
}

const sql = postgres(url, { max: 1, onnotice: () => {} });
try {
  const seed = loadSeed();
  const database = drizzle(sql) as Database;
  // The missed slot is placed from the calendar, read before the reset's transaction (D-052).
  const { fingerprint, plan } = await resetDemo(database, systemClock, calendarAdapter(systemClock, database), seed);
  const missed = plan.events.find((e) => !e.isSample && e.type === "slot_skipped");
  const count = (type: string) => plan.events.filter((e) => e.type === type).length;
  console.log(`seed:demo: done, ${seed.version}. Fingerprint ${fingerprint}.`);
  console.log(`  accounts   ${plan.accounts.map((a) => `${a.firstName} (${a.role})`).join(", ")}`);
  console.log(`  events     ${plan.events.length}, of which ${plan.events.filter((e) => e.isSample).length} are sample data`);
  console.log(`  history    ${count("history_entry_recorded")} entries; routine ${count("routine_validated") ? "sent and validated" : "drafted"}; trace opt-in ${seed.traceOptIn ? "on" : "off"}`);
  console.log(`  today      ${missed ? `the ${timeLabel(String(missed.payload.start))} slot proposed, then skipped as passed` : `no missed slot (no free slot from ${seed.missedSlot.start} has passed yet)`}`);
  console.log(`  earlier    ${seed.sampleDays.length} sample days, ${plan.reps.length} reps, starting balance ${plan.balance} berries`);
  console.log(`  sign-in    ${seed.member.firstName} (member) and ${seed.reviewer.firstName} (reviewer): on /demo, with the demo key (POST /api/demo/sign-in)`);
  for (const person of seed.circle) console.log(`  circle     ${person.firstName.padEnd(8)} /circle/${demoToken(person.id)}`);
  if (!process.env.DEMO_KEY) console.log("  DEMO_KEY is not set: the circle addresses above are the local ones and can be guessed.");
} catch (error) {
  console.error("seed:demo: failed.", error);
  process.exitCode = 1;
} finally {
  await sql.end();
}
