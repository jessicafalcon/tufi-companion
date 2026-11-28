// The routine page's own copy of the routine, and what differs from the server's (D-059 (6), D-237).
// Nothing here is sent or stored: no route edits a routine. The session reads the server's routine.
import type { MemberToday } from "@/contract";

/** What the server knows of one exercise file, read on the server by the page: no cue, no threshold. */
export type ExerciseFileInfo = { equipment: string | null; checkpoints: string[] };
export type ExerciseFiles = Record<string, ExerciseFileInfo>;

export type LocalExercise = { exerciseId: string; name: string; sets: number; reps: number; formCheck: string | null };

type Routine = MemberToday["routine"];

/** The first checkpoint of the file, by priority: the form check shown first. */
const firstCheck = (files: ExerciseFiles, id: string) => files[id]?.checkpoints[0] ?? null;

/** The page's copy, as the server has the routine. */
export function localFrom(routine: Routine, files: ExerciseFiles): LocalExercise[] {
  return routine.exercises.map((e) => ({ exerciseId: e.exerciseId, name: e.name, sets: e.sets, reps: e.reps, formCheck: firstCheck(files, e.exerciseId) }));
}

/** Moves the exercise at `from` to `to`. Out of range: unchanged. */
export function moved<T>(list: readonly T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= list.length || to >= list.length) return [...list];
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

export type Change = { key: string; name: string; text: string };

/** Every difference between the page's copy and the server's routine, one row each, then "Order changed". */
export function changesOf(routine: Routine, local: readonly LocalExercise[], files: ExerciseFiles): Change[] {
  const rows: Change[] = [];
  for (const e of routine.exercises) {
    const mine = local.find((l) => l.exerciseId === e.exerciseId);
    if (!mine) {
      rows.push({ key: `${e.exerciseId}-removed`, name: e.name, text: "removed" });
      continue;
    }
    if (mine.sets !== e.sets) rows.push({ key: `${e.exerciseId}-sets`, name: e.name, text: `${e.sets} → ${mine.sets} sets` });
    if (mine.reps !== e.reps) rows.push({ key: `${e.exerciseId}-reps`, name: e.name, text: `${e.reps} → ${mine.reps} reps` });
    const first = firstCheck(files, e.exerciseId);
    if (mine.formCheck !== first) rows.push({ key: `${e.exerciseId}-check`, name: e.name, text: `form check: ${checkWords(first ?? "")} → ${checkWords(mine.formCheck ?? "")}` });
  }
  const kept = routine.exercises.map((e) => e.exerciseId).filter((id) => local.some((l) => l.exerciseId === id));
  if (kept.join() !== local.map((l) => l.exerciseId).join()) rows.push({ key: "order", name: "Order changed", text: "" });
  return rows;
}

/** "neck and shoulder", "neck", "shoulder", or nothing: the aches of the history, in that order. */
export function achesWords(history: MemberToday["history"]): string | null {
  const aches = (["neck", "shoulder"] as const).filter((a) => history.some((h) => h.ache === a));
  return aches.length === 0 ? null : aches.join(" and ");
}

/** The page's serif line (D-237). */
export const routineLine = (history: MemberToday["history"]) => {
  const aches = achesWords(history);
  return `Your ${aches ? `${aches} ` : ""}routine. Change what you need, then send it back for a check.`;
};

/** A checkpoint's id as words: "shoulder-lift-opposite-side" is "shoulder lift opposite side" (D-237). */
export const checkWords = (id: string) => id.replace(/-/g, " ");

/** "Elastic band", or "No equipment", from the exercise's file; nothing without it. */
export function equipmentWords(files: ExerciseFiles, id: string): string | undefined {
  const file = files[id];
  if (!file) return undefined;
  return file.equipment ? file.equipment.charAt(0).toUpperCase() + file.equipment.slice(1) : "No equipment";
}

/** "Elastic band · form check: shrug": the form check is the page's choice, the file's first checkpoint by priority until changed. */
export function exerciseLine(files: ExerciseFiles, id: string, formCheck: string | null): string | undefined {
  const equipment = equipmentWords(files, id);
  if (!equipment) return undefined;
  return formCheck ? `${equipment} · form check: ${checkWords(formCheck)}` : equipment;
}

/** "3 exercises · about 10 minutes": the page's own copy's count, and the proposed slot's length when there is one (D-237). */
export function routineSubtitle(count: number, slot: { start: string; end: string } | null): string {
  const minutes = slot ? Math.round((Date.parse(slot.end) - Date.parse(slot.start)) / 60_000) : null;
  return `${count} ${count === 1 ? "exercise" : "exercises"}${minutes ? ` · about ${minutes} minutes` : ""}`;
}

export type DragState<D> = { local: LocalExercise[]; editing: { index: number; draft: D } | null; dragFrom: number | null };

/**
 * A card dropped on the card at `to`: the copy reordered, and, as for the keyboard's move, the open card
 * closed, so a Save never writes to the card that moved into its place (the code review of D-237).
 * A drop with no drag started here changes nothing.
 */
export function dropOnto<D>(state: DragState<D>, to: number): DragState<D> {
  if (state.dragFrom === null) return { ...state, dragFrom: null };
  return { local: moved(state.local, state.dragFrom, to), editing: null, dragFrom: null };
}
