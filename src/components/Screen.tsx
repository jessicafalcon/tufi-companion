import type { ReactNode } from "react";

/** The shell of the demo's own laptop screens (/demo, /reviewer): a title, an optional note beside it, and one column. */
export function Screen({ title, note, children }: { title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <main className="mx-auto flex w-full max-w-4xl min-w-0 flex-1 flex-col gap-4 p-6">
      <header className="flex items-baseline justify-between gap-4">
        <h1 className="text-title font-semibold">{title}</h1>
        {note}
      </header>
      {children}
    </main>
  );
}

/**
 * A page of the member's screens (D-059): a header with the title, a grey subtitle and the notes
 * (reconnecting, stub), over a bottom border; then the content column, which opens with a serif line.
 */
export function Page({
  title,
  subtitle,
  note,
  action,
  width = "normal",
  children,
}: {
  title: string;
  subtitle?: ReactNode;
  note?: ReactNode;
  /** Something on the header's right, after the notes: a button or a tag (D-075). */
  action?: ReactNode;
  width?: "normal" | "wide" | "log";
  children: ReactNode;
}) {
  return (
    <main className="flex min-w-0 flex-1 flex-col">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-border px-6 pt-8 pb-6 md:px-14">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-title font-semibold">{title}</h1>
          {subtitle ? <p className="text-base text-muted">{subtitle}</p> : null}
        </div>
        {note}
        {action}
      </header>
      <div className={`flex w-full flex-col gap-9 px-6 pt-8 pb-16 md:px-14 ${width === "wide" ? "max-w-wide" : width === "log" ? "max-w-log" : "max-w-content"}`}>{children}</div>
    </main>
  );
}

/** The member's screens: the sidebar, then the page. At phone width the sidebar stacks above the page. */
export function AppShell({ sidebar, children }: { sidebar: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-1 flex-wrap bg-background">
      <div className="grow basis-sidebar border-r border-border bg-paper">{sidebar}</div>
      <div className="flex min-w-0 grow-999 basis-main">{children}</div>
    </div>
  );
}

/** A screen with a column that stays beside it, for the mirrored phone. An empty column takes no room. */
export function SideBySide({ aside, children }: { aside: ReactNode; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-1 items-start">
      {children}
      <aside className="sticky top-0 flex shrink-0 flex-col gap-2 p-6 empty:hidden">{aside}</aside>
    </div>
  );
}

/** The shell of the circle member's page: one narrow column, sized for a phone. */
export function PhoneScreen({ children }: { children: ReactNode }) {
  return <main className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center gap-6 p-6 text-center">{children}</main>;
}
