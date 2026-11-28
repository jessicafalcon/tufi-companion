import type { ReactNode } from "react";

// The pieces of the scorecard (D-059, D-235).

/** The legend of the day bars: a small square of each colour with its words. */
export function BarLegend({ items }: { items: { key: string; text: string; tone: "met" | "off" }[] }) {
  return (
    <ul className="flex flex-wrap gap-4 text-tag-small text-secondary">
      {items.map((item) => (
        <li key={item.key} className="flex items-center gap-1.5">
          <span aria-hidden="true" className={`block size-3 rounded-sm ${item.tone === "met" ? "bg-accent" : "bg-bar-off"}`} />
          {item.text}
        </li>
      ))}
    </ul>
  );
}

/**
 * A bar 14px high on the chip colour: green for `met`, amber for `off`, both as shares (0 to 1) of the
 * whole bar. Drawn in SVG, so no width is set by a style.
 */
export function DayBar({ met, off, label, testId }: { met: number; off: number; label: string; testId?: string }) {
  const m = Math.max(0, Math.min(1, met)) * 100;
  const o = Math.max(0, Math.min(1 - m / 100, off)) * 100;
  return (
    <div className="h-3.5 min-w-0 shrink grow basis-60 overflow-hidden rounded-full bg-chip">
      <svg data-testid={testId} role="img" aria-label={label} viewBox="0 0 100 14" preserveAspectRatio="none" className="block h-full w-full">
        <rect x="0" y="0" width={m} height="14" className="fill-accent" />
        <rect x={m} y="0" width={o} height="14" className="fill-bar-off" />
      </svg>
    </div>
  );
}

/** One day of "Day by day": its label and tag, its bar, its count and its berries, between thin dividers. */
export function DayRow({ label, tag, sampleTag = false, bar, count, berries, testId }: { label: string; tag?: string; sampleTag?: boolean; bar: ReactNode; count: string; berries?: string; testId?: string }) {
  return (
    <div data-testid={testId} className="flex flex-wrap items-center gap-x-5 gap-y-2.5 border-t border-divider py-4">
      <div className="flex w-44 flex-col gap-1">
        <span className="text-base font-medium">{label}</span>
        {tag ? <span className={`text-tag-small ${sampleTag ? "text-sample-text" : "text-muted"}`}>{tag}</span> : null}
      </div>
      {bar}
      <span className="w-23 text-right text-caption text-secondary tabular-nums">{count}</span>
      <span className="w-23 text-right text-caption font-medium tabular-nums">{berries ?? ""}</span>
    </div>
  );
}

/** The berries box: an uppercase label, lines with their number on the right, and a line under them. */
export function LedgerPanel({ label, rows, footer, testId, rowsTestId }: { label: string; rows: { key: string; text: ReactNode; value: ReactNode }[]; footer?: ReactNode; testId?: string; rowsTestId?: string }) {
  return (
    <section data-testid={testId} className="flex flex-col gap-1 rounded-panel bg-paper px-7 py-6.5">
      <h3 className="mb-2.5 text-label font-medium text-ink-label uppercase">{label}</h3>
      <ul data-testid={rowsTestId} className="flex flex-col">
        {rows.map((row, i) => (
          <li key={row.key} className={`flex justify-between gap-4 py-2.5 text-base ${i > 0 ? "border-t border-border" : ""}`}>
            <span>{row.text}</span>
            <span className="tabular-nums">{row.value}</span>
          </li>
        ))}
      </ul>
      {footer ? <p className="mt-2.5 text-tag text-muted">{footer}</p> : null}
    </section>
  );
}

/** A group of day rows that carries one test id, such as the earlier days. */
export function DayRows({ children, testId }: { children: ReactNode; testId?: string }) {
  return <div data-testid={testId}>{children}</div>;
}
