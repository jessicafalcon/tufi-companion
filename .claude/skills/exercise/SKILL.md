---
name: exercise
description: Add or change a Tufi exercise as data, covering its checkpoints, thresholds, cues with sources, a recorded clip with known answers and its test. Use for any work on data/exercises, a detector's threshold, a cue's wording or its source, including the cue checks in task 3.2.
---

# Add or change an exercise

An exercise is one data file in `data/exercises/`. Detectors in `src/scorer/` are shared between exercises, so a new exercise should mostly be a new file.

## What an exercise file holds

- **Identity:** id, name, position (seated or standing, facing the camera or side-on), which model it needs (pose, face or both), and its version.
- **Starting position:** what must be seen before counting starts.
- **Rep signal:** the measurement that rises and falls once per rep, with its start and end levels.
- **Checkpoints:** each fault to detect, the detector that measures it, its threshold and margin, and its priority. When several faults occur on one rep, the cue shown is the one with the highest priority.
- **Cues:** one short sentence per fault, in our own words, with the source's name and link.
- **Target:** sets and reps, as the programme gives them.

The exact fields are in `docs/contract.md`.

## Steps

1. Confirm the exercise is in the list Jessica locked after task 0.4 (`data/exercise-database.json`). An exercise outside the list needs her decision first.
2. For each cue, open the source and read it in full. Write the cue in our own words. Do not copy text or embed a video. If the source does not support the cue, drop the cue and say so.
3. Reuse a detector where one fits (shrug, tempo, range, head rotation). A new detector is a pure function over landmarks with its own unit tests.
4. A threshold is a starting value until it is tried on a person. Record how it was chosen: from the source, or measured on a clip.
5. Record a short clip with known answers, for example six reps of which rep 3 is shrugged, and add a test that replays it with nobody at the camera (task 3.7). Clips stay out of git if they show a person's face, unless that person agreed.
6. Raise the file's version on any change to a threshold or checkpoint. Past reps are re-judged by version.
7. Log the task with the `task` skill.

## Ask Jessica before

- Changing the exercise list.
- Changing what a threshold means, or a cue's wording once she has approved it.
- Writing any sentence that gives an opinion on the cause of pain. Cues describe the movement only.

No physio has reviewed the cues. Keep that limit visible wherever the cues are presented as checked.
