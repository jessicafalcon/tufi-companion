---
name: demo
description: Reset Tufi to the seeded start of the demo, start the app and database, run the five-beat browser test, and optionally open the public tunnel for a phone. Use to check that the demo still works after a merge, before a rehearsal, before going on stage, or when asked to run, start or show the app.
---

# Run the demo

The commands below are created in task 0.3 (start, migrate), task 1.10 (seed and reset) and task 2.6 (demo test). If one does not exist yet, say which task creates it and stop there.

## Steps

1. Check Docker is running: `docker info`. If it is not, ask Jessica to start Docker Desktop.
2. Start the app and the database: `npm run dev:up`. Wait for the health endpoint to answer.
3. Run migrations: `npm run migrate`.
4. Reset to the seeded start: `npm run seed:demo`. The seed is relative to today in Europe/Paris: neck pain reported on Wednesday, shoulder pain today, the morning slot skipped, the routine validated, and earlier days labelled as sample data.
5. Run the five beats: `npm run test:demo`. It uses the button stand-in for the camera, so nobody needs to be in front of it.
6. Report each beat as passed or failed, with the failing step's output.

## With a phone (argument: `tunnel`)

1. `npm run tunnel` opens a Cloudflare quick tunnel and prints an `https://...trycloudflare.com` address. The address changes every time.
2. Open the member's screen on the laptop at that address, and the circle link on the phone, on mobile data.
3. Check by hand: the camera starts over HTTPS, a tap on the phone shows on the main screen within a second, and the cheer arrives during a set.
4. If the Google Calendar driver is on, the new address must be in the Google sign-in settings. Otherwise switch the calendar driver to the fixture.

## Before going on stage

- Run `npm run seed:demo` again after the last rehearsal. A finished session from a rehearsal uses up the day's rewarded session.
- Confirm the fallback recordings play from the session screen (task 5.2).

Report what was run and what was seen. If a step was skipped, say so.
