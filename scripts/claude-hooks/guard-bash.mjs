#!/usr/bin/env node
// Claude Code PreToolUse hook for the Bash tool (wired in .claude/settings.json).
// Blocks the few commands that would get around the project's guards.
// It applies to the main session and to every agent. Exit code 2 blocks the command
// and shows the message to the agent. Pushing is not blocked here: it asks Jessica.
import { readFileSync } from 'node:fs';

let command = '';
try {
  command = JSON.parse(readFileSync(0, 'utf8'))?.tool_input?.command ?? '';
} catch {
  process.exit(0); // Unreadable input: do not block all work.
}

const rules = [
  [/--no-verify/, 'Skipping the commit hooks is not allowed. Fix what the hook refused.'],
  [/\bgit\s+commit\b[^|;&]*\s-[a-zA-Z]*n[a-zA-Z]*(\s|$)/, '"git commit -n" skips the commit hooks. Fix what the hook refused.'],
  [/core\.hooksPath/, 'The hooks path is set once at setup and is not changed by an agent.'],
  [/\bgit\s+reset\b[^|;&]*--hard/, '"git reset --hard" discards work. Ask Jessica.'],
  [/\bgit\s+clean\b/, '"git clean" deletes untracked work. Ask Jessica.'],
  [/\bgit\s+push\b[^|;&]*(--force|--force-with-lease|\s-f(\s|$))/, 'Force-pushing is not allowed.'],
  [/(^|[\s"'=/<(])\.env(?!\.example)(\.[a-z]+)?(?=$|[\s"';|&>)])/, 'Agents never read, write or stage .env. Variables are listed in .env.example.'],
];

for (const [pattern, message] of rules) {
  if (pattern.test(command)) {
    process.stderr.write(`guard-bash: blocked. ${message}\n`);
    process.exit(2);
  }
}
process.exit(0);
