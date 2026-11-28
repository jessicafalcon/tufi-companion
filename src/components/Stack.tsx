import type { ReactNode } from "react";

/** Children one under the other. */
export function Stack({ children }: { children: ReactNode }) {
  return <div className="flex flex-col gap-3">{children}</div>;
}

/** Children side by side, wrapping when there is no room. `end` is pushed to the row's right edge. */
export function Row({ children, end, testId }: { children: ReactNode; end?: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="flex flex-wrap items-center gap-3">
      {children}
      {end ? <div className="ml-auto">{end}</div> : null}
    </div>
  );
}

/** A plain list of lines, each with an optional tag at the end. */
export function List({ items, testId }: { items: { key: string; text: ReactNode; label?: ReactNode }[]; testId?: string }) {
  return (
    <ul data-testid={testId} className="flex flex-col gap-2">
      {items.map((item) => (
        <li key={item.key} className="flex flex-wrap items-center justify-between gap-2">
          <span className="min-w-0 flex-1">{item.text}</span>
          {item.label}
        </li>
      ))}
    </ul>
  );
}
