import type { ReactNode } from "react";

/** A titled box: white, a thin border, rounded. `label` sits beside the title, for a status or "sample data". */
export function Card({ title, label, children, testId }: { title?: string; label?: ReactNode; children: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="flex flex-col gap-4 rounded-card border border-border bg-surface p-6">
      {title || label ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          {title ? <h2 className="text-lg font-semibold">{title}</h2> : <span />}
          {label}
        </div>
      ) : null}
      {children}
    </section>
  );
}

/**
 * The recommended slot on one line (D-075): a label and the time on the left, a vertical divider, the
 * session's state or action on the right; a footer across the bottom behind a thin divider.
 */
export function SlotRow({ label, children, side, footer, testId }: { label: string; children: ReactNode; side?: ReactNode; footer?: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="flex flex-col gap-5 rounded-panel border border-border bg-surface p-7">
      <div className="flex flex-wrap items-center gap-7">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <h2 className="text-label font-medium text-ink-label uppercase">{label}</h2>
          {children}
        </div>
        {side ? (
          <>
            <span aria-hidden="true" className="w-px self-stretch bg-border" />
            <div className="flex flex-1 flex-col items-start gap-3">{side}</div>
          </>
        ) : null}
      </div>
      {footer ? <div className="border-t border-divider pt-4">{footer}</div> : null}
    </section>
  );
}

/**
 * The recommended-slot card's layout (D-059): a label and the main content on the left, the buttons on the
 * right (under it when there is no room), and a footer across the bottom behind a thin divider.
 */
export function HeroCard({ label, children, actions, footer, testId }: { label: string; children: ReactNode; actions?: ReactNode; footer?: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="flex flex-wrap items-end justify-between gap-6 rounded-panel border border-border bg-surface p-7">
      <div className="flex min-w-0 flex-col gap-3">
        <h2 className="text-label font-medium text-ink-label uppercase">{label}</h2>
        {children}
      </div>
      {actions ? <div className="flex max-w-sm flex-col items-start gap-3">{actions}</div> : null}
      {footer ? <div className="basis-full border-t border-divider pt-4">{footer}</div> : null}
    </section>
  );
}
