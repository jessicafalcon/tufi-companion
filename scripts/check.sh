#!/bin/sh
# Runs before every commit (scripts/hooks/pre-commit) and at the end of every task.
# Typecheck, lint and unit tests live behind "npm run check", created in task 0.3.
set -e
cd "$(git rev-parse --show-toplevel)"

if [ ! -f package.json ]; then
  echo "check: no package.json yet (task 0.3 creates it). Nothing to test."
  exit 0
fi

if node -e "process.exit(require('./package.json').scripts?.check ? 0 : 1)"; then
  npm run check
else
  echo "check: package.json has no \"check\" script. Task 0.3 must add one (typecheck, lint, unit tests)."
  exit 1
fi
