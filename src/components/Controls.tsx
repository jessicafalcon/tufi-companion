import type { ReactNode } from "react";

/**
 * A summary line in the link colour that opens and closes what is under it. Who holds it open is the caller;
 * without `onToggle` the browser does (D-075: "See routine"), and the content is always in the page.
 */
export function Disclosure({ summary, open, onToggle, children, testId }: { summary: string; open?: boolean; onToggle?: () => void; children?: ReactNode; testId?: string }) {
  if (!onToggle) {
    return (
      <details className="text-caption text-soft">
        <summary data-testid={testId} className="cursor-pointer text-accent hover:text-accent-hover">
          {summary}
        </summary>
        <div className="mt-3 flex flex-col gap-3 text-base text-text">{children}</div>
      </details>
    );
  }
  return (
    <details open={open} className="text-caption text-soft">
      <summary
        data-testid={testId}
        onClick={(e) => {
          e.preventDefault();
          onToggle();
        }}
        className="cursor-pointer text-accent hover:text-accent-hover"
      >
        {summary}
      </summary>
      {open && children ? <div className="mt-3 flex flex-col gap-3 text-base text-text">{children}</div> : null}
    </details>
  );
}
