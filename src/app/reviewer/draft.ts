// The reviewer's change form, as data. A draft can only remove an exercise or lower its reps,
// which is all a reviewer may do (contract, section 2). The server checks the same again.
import type { RoutineExercise, ValidationRequest } from "@/contract";

export type Draft = {
  /** Reps per exercise id as the reviewer has set them, or "removed". An exercise not listed is unchanged. */
  exercises: Record<string, number | "removed">;
  note: string;
};

export const emptyDraft: Draft = { exercises: {}, note: "" };

export function draftReps(request: ValidationRequest, draft: Draft, exerciseId: string): number | "removed" {
  return draft.exercises[exerciseId] ?? request.exercises.find((e) => e.exerciseId === exerciseId)?.reps ?? 0;
}

/** One rep fewer (never below 1) or one more (never above what the member sent). */
export function stepReps(request: ValidationRequest, draft: Draft, exerciseId: string, by: -1 | 1): Draft {
  const sent = request.exercises.find((e) => e.exerciseId === exerciseId)?.reps ?? 0;
  const now = draftReps(request, draft, exerciseId);
  if (now === "removed") return draft;
  return { ...draft, exercises: { ...draft.exercises, [exerciseId]: Math.min(sent, Math.max(1, now + by)) } };
}

export function toggleRemoved(request: ValidationRequest, draft: Draft, exerciseId: string): Draft {
  const exercises = { ...draft.exercises };
  if (exercises[exerciseId] === "removed") delete exercises[exerciseId];
  else exercises[exerciseId] = "removed";
  return { ...draft, exercises };
}

/** The body of POST /reviewer/queue/[id]/change, or null while the draft cannot be sent. */
export function changeFromDraft(request: ValidationRequest, draft: Draft): { exercises: RoutineExercise[]; note: string } | null {
  const kept = request.exercises
    .map((e) => ({ exerciseId: e.exerciseId, sets: e.sets, reps: draftReps(request, draft, e.exerciseId) }))
    .filter((e): e is RoutineExercise => e.reps !== "removed");
  const changed = kept.length < request.exercises.length || kept.some((k) => k.reps < (request.exercises.find((e) => e.exerciseId === k.exerciseId)?.reps ?? 0));
  const note = draft.note.trim();
  if (!changed || kept.length === 0 || note === "") return null;
  return { exercises: kept, note };
}
