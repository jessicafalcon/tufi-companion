// Small icons drawn inline, 20 by 20, in the colours of the tokens (D-233). Decoration only: hidden from screen readers.

/** A tick: a rep that met the form. */
export function CheckIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" fill="none" strokeWidth={2} className="shrink-0 stroke-accent">
      <path d="M4 10.5l4 4 8-9" />
    </svg>
  );
}

/** A round warning: a rep that did not meet the form. */
export function WarningIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" fill="none" strokeWidth={2} className="shrink-0 stroke-rep-warning">
      <circle cx="10" cy="10" r="7" />
      <path d="M10 6v5M10 13.5v.5" />
    </svg>
  );
}

/** A dashed empty circle: a rep still to do. */
export function TodoRing() {
  return <span aria-hidden="true" className="block size-5 shrink-0 rounded-full border-2 border-dashed border-rep-todo-ring" />;
}
