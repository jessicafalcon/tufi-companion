import type { ReactNode } from "react";

// The pieces of the physician log (D-059, D-234).

/** A bordered box with a small uppercase label, something on the label's right, and its rows. */
export function LabelledBox({ label, aside, children, testId }: { label: string; aside?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="flex flex-col gap-1 rounded-card border border-border bg-surface px-6 py-5">
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2">
        <h3 className="text-label font-medium text-ink-label uppercase">{label}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Plain lines with something muted at the end, without dividers. */
export function PlainRows({ items, testId }: { items: { key: string; text: ReactNode; end?: ReactNode }[]; testId?: string }) {
  return (
    <ul data-testid={testId} className="flex flex-col">
      {items.map((item) => (
        <li key={item.key} className="flex justify-between gap-4 py-2 text-base">
          <span className="min-w-0">{item.text}</span>
          {item.end !== undefined ? <span className="shrink-0 text-muted">{item.end}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** One day of the log: its serif heading with a tag beside it, then its table or its line. */
export function DayEntry({ heading, tag, children, testId }: { heading: string; tag: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-baseline gap-3">
        <h3 className="font-serif text-2xl font-medium">{heading}</h3>
        {tag}
      </div>
      {children}
    </section>
  );
}

/** A part of the page under a serif heading, with a muted line on the heading's right. */
export function HeadedPart({ heading, aside, children, testId }: { heading: string; aside?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="flex flex-col gap-3.5">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h3 className="font-serif text-2xl font-medium">{heading}</h3>
        {aside ? <span className="text-tag text-muted">{aside}</span> : null}
      </div>
      {children}
    </section>
  );
}

/** A bordered card with a title, a line in the flagged colour under it, and a button on the right; its body shows when open. */
export function DisclosureCard({ title, detail, action, open, children, testId }: { title: string; detail: string; action: ReactNode; open: boolean; children?: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} data-open={open ? "true" : "false"} className={`flex flex-col gap-4 rounded-card border border-border bg-surface px-6 ${open ? "py-5.5" : "py-4"}`}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-col gap-1">
          <span className={`font-medium ${open ? "text-row" : "text-base"}`}>{title}</span>
          <span className="text-tag text-sample-text">{detail}</span>
        </div>
        {action}
      </div>
      {open ? children : null}
    </div>
  );
}

/** A picture on the left (3 1 360px) and what goes with it on the right (2 1 220px). */
export function MediaSplit({ media, side }: { media: ReactNode; side: ReactNode }) {
  return (
    <div className="flex flex-wrap items-start gap-6">
      <div className="min-w-0 shrink grow-3 basis-90">{media}</div>
      <div className="flex min-w-0 shrink grow-2 basis-55 flex-col gap-3.5">{side}</div>
    </div>
  );
}

/** A thin bar, filled to `value` (0 to 1). Drawn in SVG, so no width is set by a style. */
export function ProgressBar({ value, label, testId }: { value: number; label: string; testId?: string }) {
  const filled = Math.max(0, Math.min(1, value)) * 100;
  return (
    <svg data-testid={testId} role="img" aria-label={label} viewBox="0 0 100 6" preserveAspectRatio="none" className="block h-1.5 w-full overflow-hidden rounded-full">
      <rect x="0" y="0" width="100" height="6" rx="3" className="fill-chip" />
      <rect x="0" y="0" width={filled} height="6" rx="3" className="fill-accent" />
    </svg>
  );
}

/** A box on the paper colour, with a title: the send box. */
export function TintedPanel({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="flex flex-col gap-4.5 rounded-panel bg-paper p-7">
      <h3 className="text-lg font-semibold">{title}</h3>
      {children}
    </section>
  );
}

/** A choice of one among a few, each a white row with a radio button; the chosen one has a green border. */
export function RadioChoice<K extends string>({
  legend,
  name,
  options,
  selected,
  onSelect,
  testId,
}: {
  legend: string;
  name: string;
  options: { key: K; text: string }[];
  selected: K;
  onSelect: (key: K) => void;
  testId?: string;
}) {
  return (
    <fieldset data-testid={testId} className="flex flex-col gap-2.5">
      <legend className="pb-2 text-tag text-secondary">{legend}</legend>
      {options.map((option) => (
        <label key={option.key} className={`flex min-h-11 items-center gap-3 rounded-xl border bg-background px-4 text-base ${option.key === selected ? "border-accent" : "border-border"}`}>
          <input
            type="radio"
            name={name}
            value={option.key}
            data-testid={testId ? `${testId}-${option.key}` : undefined}
            checked={option.key === selected}
            onChange={() => onSelect(option.key)}
            className="size-4.5 accent-accent"
          />
          {option.text}
        </label>
      ))}
    </fieldset>
  );
}

/** Small bordered cards side by side, each a title and a muted line, with something after them (a link). */
export function SourceCards({ cards, aside, testId }: { cards: { key: string; title: string; line: string }[]; aside?: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="flex flex-wrap gap-4">
      {cards.map((card) => (
        <div key={card.key} className="flex grow basis-65 flex-col gap-1.5 rounded-card border border-border px-5.5 py-5">
          <span className="text-base font-medium">{card.title}</span>
          <span className="text-tag text-muted">{card.line}</span>
        </div>
      ))}
      {aside ? <div className="flex-none self-center">{aside}</div> : null}
    </section>
  );
}
