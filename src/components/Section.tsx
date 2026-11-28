import type { ReactNode } from "react";

/**
 * A part of a page under a small uppercase label, with something on the label's right (a tag, a link).
 * `rows` sits the label close over a list of rows; `block` leaves more room under it, for tiles (D-059).
 */
export function Section({ label, aside, children, layout = "rows", testId }: { label: string; aside?: ReactNode; children: ReactNode; layout?: "rows" | "block"; testId?: string }) {
  return (
    <section data-testid={testId} className={`flex flex-col ${layout === "rows" ? "gap-1.5" : "gap-3.5"}`}>
      <div className={`flex flex-wrap items-center justify-between gap-3 ${layout === "rows" ? "pb-2" : ""}`}>
        <h3 className="text-label font-medium text-ink-label uppercase">{label}</h3>
        {aside}
      </div>
      {children}
    </section>
  );
}

/** Rows between thin dividers: optionally a round number first, the text, and something muted at the end. */
export function RowList({ items, testId }: { items: { key: string; number?: number; text: ReactNode; end?: ReactNode }[]; testId?: string }) {
  return (
    <ul data-testid={testId} className="flex flex-col">
      {items.map((item) => (
        <li key={item.key} className="flex items-center gap-4 border-t border-divider py-3.5 text-row last:border-b">
          {item.number !== undefined ? (
            <span aria-hidden="true" className="inline-flex size-7 shrink-0 items-center justify-center rounded-full bg-chip text-sm text-secondary">
              {item.number}
            </span>
          ) : null}
          <span className="min-w-0 flex-1">{item.text}</span>
          {item.end !== undefined ? <span className="shrink-0 text-muted">{item.end}</span> : null}
        </li>
      ))}
    </ul>
  );
}

/** Tiles side by side in one row (D-075): a small label over a value. */
export function InfoTiles({ tiles, testId }: { tiles: { key: string; label: string; value: ReactNode; testId?: string }[]; testId?: string }) {
  return (
    <div data-testid={testId} className="flex flex-wrap gap-4">
      {tiles.map((tile) => (
        <div key={tile.key} data-testid={tile.testId} className="flex grow basis-45 flex-col gap-2 rounded-card border border-border bg-surface px-6 py-5">
          <span className="text-label font-medium text-ink-label uppercase">{tile.label}</span>
          <span className="text-subline font-medium">{tile.value}</span>
        </div>
      ))}
    </div>
  );
}

/** Figures side by side in one bordered box, each with its caption and where it came from. */
export function StatTiles({ tiles, testId }: { tiles: { key: string; value: ReactNode; caption: string; source?: ReactNode; testId?: string }[]; testId?: string }) {
  return (
    <div data-testid={testId} className="flex flex-wrap overflow-hidden rounded-card border border-border">
      {tiles.map((tile) => (
        <div key={tile.key} data-testid={tile.testId} className="flex grow basis-45 flex-col gap-1.5 border-r border-border px-6 py-5.5 last:border-r-0">
          <span className="text-title font-medium tabular-nums">{tile.value}</span>
          <span className="text-caption text-secondary">{tile.caption}</span>
          {tile.source !== undefined ? <span className="text-tag-small text-muted">{tile.source}</span> : null}
        </div>
      ))}
    </div>
  );
}
