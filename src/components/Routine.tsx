import type { DragEvent, KeyboardEvent, ReactNode } from "react";

// The pieces of the routine page (D-059, D-237).

/** The six-dot handle that reorders a card: Arrow Up and Arrow Down move it. */
export function DragHandle({ label, onMove, testId }: { label: string; onMove: (by: -1 | 1) => void; testId?: string }) {
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowUp" || e.key === "ArrowDown") {
      e.preventDefault();
      onMove(e.key === "ArrowUp" ? -1 : 1);
    }
  };
  return (
    <button type="button" aria-label={label} data-testid={testId} onKeyDown={onKeyDown} className="inline-flex size-11 shrink-0 cursor-grab items-center justify-center rounded-xl">
      <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true" className="fill-rep-todo">
        {[4, 9, 14].flatMap((cy) => [6, 12].map((cx) => <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r={1.6} />))}
      </svg>
    </button>
  );
}

/** The drag's own type: a card dragged within the list. A file from the desktop, or text, has none. */
export const CARD_DRAG_TYPE = "application/x-tufi-exercise-card";

/** Whether a drag carries one of these cards (and so a drop may reorder). */
export const isCardDrag = (types: readonly string[]): boolean => types.includes(CARD_DRAG_TYPE);

/**
 * One exercise as a card: the handle, its name and line, its amount and its action; open, a 2px green
 * border and its edit fields under it. A mouse can drag a card onto another (`onDropHere`); a drop that
 * is not one of these cards (a file, text) is ignored.
 */
export function ExerciseCard({
  handle,
  title,
  line,
  amount,
  action,
  editing = false,
  children,
  onDragStart,
  onDragEnd,
  onDropHere,
  testId,
}: {
  handle: ReactNode;
  title: string;
  line?: string;
  amount?: string;
  action?: ReactNode;
  editing?: boolean;
  children?: ReactNode;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  onDropHere?: () => void;
  testId?: string;
}) {
  const drag = {
    onDragStart: (e: DragEvent) => {
      e.dataTransfer.setData(CARD_DRAG_TYPE, testId ?? title);
      e.dataTransfer.effectAllowed = "move";
      onDragStart?.();
    },
    onDragEnd: () => onDragEnd?.(),
    // Only a card's drag is accepted here: anything else keeps the browser's own behaviour.
    onDragOver: (e: DragEvent) => {
      if (isCardDrag([...e.dataTransfer.types])) e.preventDefault();
    },
    onDrop: (e: DragEvent) => {
      if (!isCardDrag([...e.dataTransfer.types])) return;
      e.preventDefault();
      onDropHere?.();
    },
  };
  return (
    <li
      data-testid={testId}
      data-editing={editing ? "true" : undefined}
      draggable={!editing}
      {...drag}
      className={`flex flex-col gap-4.5 rounded-card bg-surface px-5 py-4.5 ${editing ? "border-2 border-accent" : "border border-border"}`}
    >
      <div className="flex flex-wrap items-center gap-4">
        {handle}
        <div className="flex min-w-0 grow basis-65 flex-col gap-1">
          <span className="text-lg font-medium">{title}</span>
          {line ? <span className="text-tag text-muted">{line}</span> : null}
        </div>
        {amount ? <span className="text-base text-secondary">{amount}</span> : null}
        {action}
      </div>
      {editing && children ? <div className="flex flex-col gap-4 pl-15">{children}</div> : null}
    </li>
  );
}

/** The list of exercise cards. */
export function ExerciseCards({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <ol data-testid={testId} className="flex flex-col gap-3">
      {children}
    </ol>
  );
}

/** A wide button with a dashed border, such as "+ Add an exercise". */
export function DashedButton({ children, onClick, testId }: { children: ReactNode; onClick: () => void; testId?: string }) {
  return (
    <button type="button" data-testid={testId} onClick={onClick} className="min-h-13 rounded-card border border-dashed border-rep-todo-ring bg-background text-base text-accent hover:border-accent">
      {children}
    </button>
  );
}

/** The upload box: a document icon, a title, a line, and its button. */
export function UploadPanel({ title, line, action, children, testId }: { title: string; line: string; action: ReactNode; children?: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="flex flex-wrap items-center gap-5 rounded-panel bg-paper p-7">
      <svg width="40" height="40" viewBox="0 0 40 40" aria-hidden="true" fill="none" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" className="shrink-0 stroke-accent">
        <path d="M11 6h13l7 7v21H11z" />
        <path d="M24 6v7h7M21 29V18M16.5 22.5L21 18l4.5 4.5" />
      </svg>
      <div className="flex min-w-0 grow basis-75 flex-col gap-1.5">
        <h3 className="text-lg font-semibold">{title}</h3>
        <p className="text-caption text-soft">{line}</p>
      </div>
      {action}
      {children ? <div className="basis-full">{children}</div> : null}
    </section>
  );
}

/** A white box with a 1px border, a 20px radius and a small uppercase label. */
export function BorderedPanel({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="flex flex-col gap-4 rounded-panel border border-border bg-surface p-7">
      <h3 className="text-label font-medium text-ink-label uppercase">{label}</h3>
      {children}
    </section>
  );
}
