// The routine page (D-059, D-237): the server's routine, the page's own local edits, and the stubs.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { MemberToday } from "@/contract";
import { createStubBackend } from "../../_stub/backend";
import RoutinePage from "./page";
import { CARD_DRAG_TYPE, isCardDrag } from "@/components";
import { achesWords, changesOf, checkWords, dropOnto, exerciseLine, localFrom, moved, routineLine, routineSubtitle, type ExerciseFiles, type LocalExercise } from "./routineEdits";
import { RoutineStatusPill, RoutineView, type Draft, type Notices } from "./RoutineView";

function todayOf(routine?: "drafted") {
  const backend = createStubBackend({ now: () => "2026-11-27T15:00:00.000Z" });
  if (routine) backend.handle("POST", ["demo", "reset"], { key: "stub", stub: { routine } });
  return MemberToday.parse(backend.handle("GET", ["member", "today"], undefined).body);
}

// The stub's ids, with file information made up for the test.
const FILES: ExerciseFiles = {
  "lateral-raise-band": { equipment: "elastic band", checkpoints: ["shrug", "range", "tempo"] },
  "band-pull-apart": { equipment: "elastic band", checkpoints: ["shrug", "tempo"] },
  "side-tilt": { equipment: null, checkpoints: ["shoulder-lift-opposite-side", "shoulder-lift-same-side", "hold"] },
};

const noop = () => {};
const on = { edit: noop, draft: noop, save: noop, cancel: noop, remove: noop, move: noop, dragStart: noop, dragEnd: noop, dropOn: noop, add: noop, pick: noop, send: noop, sendChanges: noop, traceOptIn: noop };
const NONE: Notices = { add: false, upload: false, sendChanges: false };

function view(today: MemberToday, local: LocalExercise[], extra: { editing?: { index: number; draft: Draft } | null; notices?: Notices } = {}) {
  const changes = changesOf(today.routine, local, FILES);
  return renderToStaticMarkup(
    <>
      <RoutineStatusPill routine={today.routine} changes={changes.length} />
      <RoutineView routine={today.routine} history={today.history} files={FILES} local={local} changes={changes} editing={extra.editing ?? null} notices={extra.notices ?? NONE} busy={false} tapFailed={false} on={on} />
    </>,
  );
}
const texts = (html: string) => html.replace(/<[^>]*>/g, "|").split("|").filter((w) => w.trim() !== "");
const partOf = (html: string, testId: string) => {
  const from = html.lastIndexOf("<", html.indexOf(`data-testid="${testId}"`));
  const tag = html.slice(from + 1).match(/^[a-z0-9]+/)?.[0] ?? "";
  return html.slice(from, html.indexOf(`</${tag}>`, from));
};

describe("the routine's local copy (D-237)", () => {
  const today = todayOf();
  const local = localFrom(today.routine, FILES);

  it("starts as the server's routine, with each file's first checkpoint as its form check, and no change", () => {
    expect(local.map((e) => [e.exerciseId, e.sets, e.reps, e.formCheck])).toEqual([
      ["lateral-raise-band", 1, 6, "shrug"],
      ["band-pull-apart", 1, 6, "shrug"],
      ["side-tilt", 1, 6, "shoulder-lift-opposite-side"],
    ]);
    expect(changesOf(today.routine, local, FILES)).toEqual([]);
  });

  it("lists every change: reps, sets, the form check, a removal, then the order", () => {
    const edited = moved(
      local.map((e) => (e.exerciseId === "band-pull-apart" ? { ...e, reps: 8, sets: 2, formCheck: "tempo" } : e)).filter((e) => e.exerciseId !== "side-tilt"),
      0,
      1,
    );
    expect(changesOf(today.routine, edited, FILES).map((c) => `${c.name} · ${c.text}`)).toEqual([
      "Band pull-apart · 1 → 2 sets",
      "Band pull-apart · 6 → 8 reps",
      "Band pull-apart · form check: shrug → tempo",
      "Side tilt, ear towards shoulder · removed",
      "Order changed · ",
    ]);
  });

  it("moves within the list only", () => {
    expect(moved(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(moved(["a", "b", "c"], 0, -1)).toEqual(["a", "b", "c"]);
    expect(moved(["a", "b", "c"], 2, 3)).toEqual(["a", "b", "c"]);
  });

  it("the serif line names the aches of the history; the card's line the equipment and the checkpoints", () => {
    expect(routineLine(today.history)).toBe("Your neck and shoulder routine. Change what you need, then send it back for a check.");
    expect(achesWords([{ ache: "shoulder", reportedOn: "2026-11-27" }])).toBe("shoulder");
    expect(routineLine([])).toBe("Your routine. Change what you need, then send it back for a check.");
    // One form check per card: the first checkpoint by priority, its id in words (D-237).
    expect(exerciseLine(FILES, "lateral-raise-band", "shrug")).toBe("Elastic band · form check: shrug");
    expect(exerciseLine(FILES, "side-tilt", "shoulder-lift-opposite-side")).toBe("No equipment · form check: shoulder lift opposite side");
    expect(exerciseLine(FILES, "unknown", null)).toBeUndefined();
    expect(checkWords("shoulder-lift-same-side")).toBe("shoulder lift same side");
  });
});

describe("the routine page (D-237)", () => {
  it("reads the exercise files on the server and passes only equipment and checkpoint ids", () => {
    const files = (RoutinePage() as { props: { files: ExerciseFiles } }).props.files;
    expect(Object.keys(files).sort()).toEqual(["neck-side-tilt", "shoulder-band-lateral-raise", "shoulder-band-pull-apart"]);
    expect(files["shoulder-band-lateral-raise"]).toEqual({ equipment: "elastic band", checkpoints: ["shrug", "range", "tempo"] });
    expect(files["neck-side-tilt"].equipment).toBeNull();
    expect(JSON.stringify(files)).not.toMatch(/cue|threshold|source/i);
  });

  it("validated, no edit: the status pill in mint, the cards, the status in words, no send button", () => {
    const today = todayOf();
    const html = view(today, localFrom(today.routine, FILES));
    expect(html).toMatch(/data-testid="routine-status" class="[^"]*bg-mint[^"]*">Validated by Alan</);
    expect(html.match(/data-testid="routine-status"/g)).toHaveLength(1);
    expect(texts(partOf(html, "routine-exercise-lateral-raise-band"))).toEqual(["Lateral raise with a band", "Elastic band · form check: shrug", "1 × 6 reps", "Edit"]);
    expect(texts(partOf(html, "routine-exercise-side-tilt"))[1]).toBe("No equipment · form check: shoulder lift opposite side");
    expect(html).toContain('aria-label="Reorder Lateral raise with a band"');
    // D-075: no validation box once validated with nothing to send, and the trace setting moved to Settings.
    expect(html).not.toContain('data-testid="routine-card"');
    expect(html).not.toContain("routine-send");
    expect(html).not.toContain(NOT_SENT);
    expect(html).not.toContain('data-testid="trace-opt-in"');
  });

  it("drafted, no edit: the review text and the real send, with 'not sent'", () => {
    const today = todayOf("drafted");
    const html = view(today, localFrom(today.routine, FILES));
    expect(html).toMatch(/data-testid="routine-status" class="[^"]*bg-chip[^"]*">Not reviewed</);
    expect(html).toContain('data-testid="routine-review-text"');
    expect(html).toMatch(/<button type="button" data-testid="routine-send"[^>]*>Send to Alan&#x27;s medical team<\/button>/);
    expect(html).toContain(NOT_SENT);
  });

  it("with a local edit: the card open with its fields, the change listed, the pill amber, and the send is a stub", () => {
    const today = todayOf();
    const local = localFrom(today.routine, FILES).map((e) => (e.exerciseId === "band-pull-apart" ? { ...e, reps: 8 } : e));
    const html = view(today, local, { editing: { index: 1, draft: { sets: 1, reps: 8, formCheck: "shrug" } } });
    expect(html).toMatch(/data-testid="routine-status" class="[^"]*bg-flagged[^"]*">Validated by Alan · 1 change not sent</);
    const card = partOf(html, "routine-exercise-band-pull-apart");
    expect(card).toContain('data-editing="true"');
    expect(card).toContain("border-2 border-accent");
    expect(card).toMatch(/data-testid="routine-edit-reps"[^>]*value="8"/);
    expect(card).toMatch(/<select data-testid="routine-edit-check"[^>]*><option value="shrug"[^>]*>shrug<\/option><option value="tempo">tempo<\/option><\/select>/);
    expect(texts(card)).toEqual(expect.arrayContaining(["Save", "Cancel", "Remove", "Elastic band · editing"]));
    // Remove at the row's right edge, after Save and Cancel.
    expect(card).toMatch(/data-testid="routine-edit-cancel"[^>]*>Cancel<\/button><div class="ml-auto"><button type="button" data-testid="routine-edit-remove"/);
    expect(texts(partOf(html, "routine-changes"))).toEqual(["Band pull-apart", "6 → 8 reps"]);
    expect(html).not.toContain('data-testid="routine-send"');
    expect(html).toContain('data-testid="routine-send-changes"');
    expect(html).toContain(NOT_SENT);
    expect(view(today, local, { notices: { ...NONE, sendChanges: true } })).toContain("Sending changes is not built yet. Nothing was sent.");
    // Two changes.
    const two = local.map((e) => (e.exerciseId === "side-tilt" ? { ...e, sets: 2 } : e));
    expect(view(today, two)).toContain("· 2 changes not sent");
  });

  it("the stubs: adding an exercise, and a physio sheet that is never read", () => {
    const today = todayOf();
    const local = localFrom(today.routine, FILES);
    const html = view(today, local);
    expect(html).toMatch(/<input type="file" accept="application\/pdf,image\/\*" data-testid="routine-upload-file" class="sr-only"\/>/);
    expect(view(today, local, { notices: { add: true, upload: true, sendChanges: false } })).toMatch(/Adding an exercise is not built yet\.[\s\S]*Reading a physio sheet is not built yet\. The file was not uploaded\./);
  });

  it("the select lists the exercise's checkpoints in words", () => {
    const today = todayOf();
    const html = view(today, localFrom(today.routine, FILES), { editing: { index: 2, draft: { sets: 1, reps: 6, formCheck: "shoulder-lift-opposite-side" } } });
    expect(html).toMatch(/<option value="shoulder-lift-opposite-side"[^>]*>shoulder lift opposite side<\/option><option value="shoulder-lift-same-side">shoulder lift same side<\/option><option value="hold">hold<\/option>/);
  });

  it("changed by the reviewer: the pill amber, the note in the Validation box", () => {
    const today = todayOf();
    const changed: MemberToday = { ...today, routine: { ...today.routine, status: "changed", note: "Leave the tilt for now." } };
    const html = view(changed, localFrom(changed.routine, FILES));
    expect(html).toMatch(/data-testid="routine-status" class="[^"]*bg-flagged[^"]*">Changed by/);
    expect(html).toContain("Note from Alan&#x27;s medical team: Leave the tilt for now.");
  });
});

const NOT_SENT = "Not sent. Nothing is shared until you tap send.";

describe("the code review of the routine page (D-237)", () => {
  const today = todayOf();
  const local = localFrom(today.routine, FILES);

  it("a drop closes the open card, so Save never edits the card that moved into its place", () => {
    const editing = { index: 1, draft: { sets: 1, reps: 8, formCheck: "shrug" } };
    const after = dropOnto({ local, editing, dragFrom: 0 }, 2);
    expect(after.local.map((e) => e.exerciseId)).toEqual(["band-pull-apart", "side-tilt", "lateral-raise-band"]);
    expect(after.editing).toBeNull();
    expect(after.dragFrom).toBeNull();
  });

  it("a drop with no drag started here (a file, a stray drop) changes nothing", () => {
    const editing = { index: 1, draft: { sets: 1, reps: 8, formCheck: "shrug" } };
    const after = dropOnto({ local, editing, dragFrom: null }, 2);
    expect(after.local).toBe(local);
    expect(after.editing).toBe(editing);
    // Only a card's own drag type is accepted.
    expect(isCardDrag([CARD_DRAG_TYPE])).toBe(true);
    expect(isCardDrag(["Files"])).toBe(false);
    expect(isCardDrag(["text/plain", "text/uri-list"])).toBe(false);
  });

  it("the header counts the page's own copy: a removed exercise leaves the count", () => {
    const slot = today.day.proposedSlot;
    expect(routineSubtitle(local.length, slot)).toBe("3 exercises · about 10 minutes");
    expect(routineSubtitle(local.filter((e) => e.exerciseId !== "side-tilt").length, slot)).toBe("2 exercises · about 10 minutes");
    expect(routineSubtitle(1, null)).toBe("1 exercise");
  });
});
