---
name: decision
description: Record a decision in docs/decisions.md in the project's fixed format. Use whenever a choice is made that the brief, the contract or the decisions file does not already cover (a library, a threshold, a default, a change of scope, a wording), and whenever Jessica decides something in conversation, before any code that depends on it is written.
---

# Record a decision

`docs/decisions.md` is append-only. Entries are never edited or removed.

1. Read the last entry to get the next number (`D-031`, `D-032`, ...). If two lanes may be writing at once, take the number at the moment of writing and re-check before committing.
2. Check that the decision is not already there. If it changes an earlier one, write a new entry with a `Replaces: D-0xx` line.
3. Append the entry at the bottom:

```markdown
## D-031 Short title

- **Date and who:** 27 Nov 2026, Jessica | proposed by an agent, approved by Jessica | an agent, within its task
- **Decision:** what was decided, in one or two sentences.
- **Why:** the reason.
- **Rejected:** the alternatives considered, each with why not. "None considered" if none.
- **Affects:** tasks, files or sections of the brief.
```

4. If the decision changes what `docs/brief.md` says, update the brief in the same commit and name the decision number there.

## Who may decide

- **Jessica only:** anything on the "Stop and ask Jessica" list in `CLAUDE.md`: the contract, the exercise list, a threshold's meaning, a cue's wording, anything shown to the circle, member data leaving the app, pushing or deploying. For these, write the proposal, ask, and record the entry after her answer.
- **An agent, within its task:** details inside its own folders that change no behaviour another lane relies on. Write "an agent, within its task" under "who", so Jessica can see which decisions she has not reviewed.

State honestly who decided. A default that Jessica approved as part of a larger plan without reviewing it is recorded as that.
