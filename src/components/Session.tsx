import type { ReactNode } from "react";
import { CheckIcon, TodoRing, WarningIcon } from "./Icons";

// The pieces of the session screen (D-059, D-233).

/** The exercises of the session in order, as pills; the current one is green. */
export function ProgressPills({ label, items, testId }: { label: string; items: { key: string; text: string; current: boolean }[]; testId?: string }) {
  return (
    <ol aria-label={label} data-testid={testId} className="flex flex-wrap gap-2 text-tag">
      {items.map((item) => (
        <li key={item.key} aria-current={item.current ? "step" : undefined} className={`rounded-full px-3.5 py-1.5 ${item.current ? "bg-accent text-background" : "bg-chip text-secondary"}`}>
          {item.text}
        </li>
      ))}
    </ol>
  );
}

/** Two columns that wrap: the main one (3 1 480px) and the side one (2 1 280px). */
export function SplitColumns({ main, aside, mainTestId }: { main: ReactNode; aside: ReactNode; mainTestId?: string }) {
  return (
    <div className="flex flex-wrap gap-8">
      <div data-testid={mainTestId} className="flex min-w-0 shrink grow-3 basis-120 flex-col gap-4">
        {main}
      </div>
      <div className="flex min-w-0 shrink grow-2 basis-70 flex-col gap-5.5">{aside}</div>
    </div>
  );
}

/** The dark 4:3 area where the camera, or the stand-in's buttons, sit, with pills in its top corners and a band along its bottom. */
export function CameraStage({ children, topLeft, topRight, bottom, testId }: { children: ReactNode; topLeft?: ReactNode; topRight?: ReactNode; bottom?: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="relative flex aspect-4/3 items-center justify-center overflow-hidden rounded-panel bg-stage">
      <div className="flex w-full items-center justify-center">{children}</div>
      {topLeft ? <div className="absolute top-4 left-4">{topLeft}</div> : null}
      {topRight ? <div className="absolute top-4 right-4">{topRight}</div> : null}
      {bottom ? <div className="absolute inset-x-0 bottom-0">{bottom}</div> : null}
    </div>
  );
}

/** A pill over the camera: light, with an optional green dot, or dark and translucent. */
export function StagePill({ children, tone = "light", dot = false, testId }: { children: ReactNode; tone?: "light" | "dark"; dot?: boolean; testId?: string }) {
  return (
    <span data-testid={testId} className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 ${tone === "light" ? "bg-stage-light text-tag text-text" : "bg-stage-dark text-tag-small text-background"}`}>
      {dot ? <span aria-hidden="true" className="block size-2 rounded-full bg-in-frame" /> : null}
      {children}
    </span>
  );
}

/** The cue, in a dark band along the bottom of the camera area, with an optional second line. */
export function CueBand({ text, detail, testId, detailTestId, bandTestId }: { text: string; detail?: string | null; testId?: string; detailTestId?: string; bandTestId?: string }) {
  return (
    <div role="status" data-testid={bandTestId} className="flex flex-col gap-1 bg-stage-band px-5 py-4 text-background">
      <span data-testid={testId} className="text-row font-medium">
        {text}
      </span>
      {detail ? (
        <span data-testid={detailTestId} className="text-tag text-stage-detail">
          {detail}
        </span>
      ) : null}
    </div>
  );
}

/** Light words and buttons in the middle of the camera area: the stand-in scorer's. */
export function StageControls({ title, note, children, testId }: { title: string; note?: string; children: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="flex flex-col items-center gap-4 p-6 text-center text-background">
      <div className="flex flex-col gap-1">
        <span className="text-lg font-medium">{title}</span>
        {note ? <span className="text-tag text-stage-detail">{note}</span> : null}
      </div>
      <div className="flex flex-wrap justify-center gap-3">{children}</div>
    </div>
  );
}

/** The counter: a label, a big serif number with "of N" beside it, and a line under it. */
export function CounterCard({ label, value, of, line, valueTestId, testId }: { label: string; value: ReactNode; of: string; line: ReactNode; valueTestId?: string; testId?: string }) {
  return (
    <section data-testid={testId} className="flex flex-col items-start gap-1.5 rounded-panel border border-border bg-surface p-6">
      <h2 className="text-label font-medium text-ink-label uppercase">{label}</h2>
      <div className="flex items-baseline gap-2.5">
        <span data-testid={valueTestId} className="font-serif text-counter tabular-nums">
          {value}
        </span>
        <span className="text-subline text-muted">{of}</span>
      </div>
      <span className="text-caption text-secondary">{line}</span>
    </section>
  );
}

export type RepRow = { key: string; text: string; kind: "met" | "flagged" | "todo"; note?: string };

/** The reps of a set in order: met (a tick), flagged (an amber row with its reason), and those still to do (a dashed circle). */
export function RepList({ label, items, testId }: { label: string; items: RepRow[]; testId?: string }) {
  return (
    <ol aria-label={label} data-testid={testId} className="flex flex-col">
      {items.map((item) =>
        item.kind === "flagged" ? (
          <li key={item.key} data-rep={item.kind} className="-mx-3 flex items-center gap-3 rounded-xl bg-flagged p-3 text-base leading-5">
            <WarningIcon />
            <span className="flex-1">{item.text}</span>
            <span className="text-tag text-sample-text">{item.note}</span>
          </li>
        ) : (
          <li key={item.key} data-rep={item.kind} className={`flex items-center gap-3 border-t border-divider py-3 text-base leading-5 last:border-b ${item.kind === "todo" ? "text-rep-todo" : ""}`}>
            {item.kind === "met" ? <CheckIcon /> : <TodoRing />}
            <span className="flex-1">{item.text}</span>
            {item.note ? <span className="text-tag text-muted">{item.note}</span> : null}
          </li>
        ),
      )}
    </ol>
  );
}
