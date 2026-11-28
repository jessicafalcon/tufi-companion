import { loadExercises } from "@/db/data-files";
import { RoutineScreen } from "./RoutineScreen";
import type { ExerciseFiles } from "./routineEdits";

// The routine (task 2.7, task 3.8, D-059, D-237). A server component: it reads the exercise files with the
// server's own loader (no route returns them outside a session) and passes only each file's equipment and
// its checkpoints' ids, by priority, to the page. Everything else is the client's.
export default function RoutinePage() {
  const files: ExerciseFiles = Object.fromEntries(
    Object.values(loadExercises()).map(({ data }) => [data.id, { equipment: data.equipment, checkpoints: [...data.checkpoints].sort((a, b) => a.priority - b.priority).map((c) => c.id) }]),
  );
  return <RoutineScreen files={files} />;
}
