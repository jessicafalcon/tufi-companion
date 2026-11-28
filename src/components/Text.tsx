import type { ReactNode } from "react";

const tones = {
  normal: "text-text",
  muted: "text-muted",
  soft: "text-soft",
  good: "text-good",
  warn: "text-warn",
} as const;

const sizes = {
  small: "text-sm",
  caption: "text-caption",
  normal: "text-base",
  large: "text-xl",
} as const;

/** A paragraph. */
export function Text({
  children,
  tone = "normal",
  size = "normal",
  strong = false,
  testId,
}: {
  children: ReactNode;
  tone?: keyof typeof tones;
  size?: keyof typeof sizes;
  strong?: boolean;
  testId?: string;
}) {
  return (
    <p data-testid={testId} className={`${tones[tone]} ${sizes[size]} ${strong ? "font-semibold" : ""}`}>
      {children}
    </p>
  );
}

/** What Tufi says: a sentence written by the model or by its template. */
export function TufiSays({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="flex flex-col gap-1 border-l-4 border-accent pl-4">
      <span className="text-sm text-muted">Tufi</span>
      <p className="font-serif text-2xl">{children}</p>
    </div>
  );
}

/** A message that needs to be noticed: a cheer, an error, a stub marker. */
export function Notice({ children, tone = "neutral", testId }: { children: ReactNode; tone?: "neutral" | "good" | "warn"; testId?: string }) {
  const border = { neutral: "border-border", good: "border-good text-good", warn: "border-warn text-warn" }[tone];
  return (
    <div role="status" data-testid={testId} className={`rounded-card border bg-background px-4 py-3 ${border}`}>
      {children}
    </div>
  );
}

/** A short message as a phone shows one that just arrived: a small, narrow box with the message and its time (D-227). */
export function PhoneMessage({ children, time, testId }: { children: ReactNode; time: string; testId?: string }) {
  return (
    <div role="status" data-testid={testId} className="flex max-w-md items-start justify-between gap-3 rounded-card border border-border bg-background px-4 py-3 text-sm shadow-sm">
      <p className="min-w-0 break-words">{children}</p>
      <span data-testid={testId ? `${testId}-time` : undefined} className="shrink-0 text-muted tabular-nums">
        {time}
      </span>
    </div>
  );
}

/** One large number with a caption, for the rep counter and the berry total. With `onClick` the number is a button. */
export function BigNumber({ value, caption, onClick, testId }: { value: ReactNode; caption: string; onClick?: () => void; testId?: string }) {
  const number = "font-serif text-6xl font-medium tabular-nums";
  return (
    <div className="flex flex-col items-center">
      {onClick ? (
        <button type="button" data-testid={testId} onClick={onClick} className={`${number} underline decoration-border underline-offset-8`}>
          {value}
        </button>
      ) : (
        <span data-testid={testId} className={number}>
          {value}
        </span>
      )}
      <span className="text-sm text-muted">{caption}</span>
    </div>
  );
}

/** Data shown as it was sent: a JSON payload, the facts given to a model. */
export function Code({ children, testId }: { children: string; testId?: string }) {
  return (
    <pre data-testid={testId} className="overflow-x-auto font-mono text-sm break-all whitespace-pre-wrap text-muted">
      {children}
    </pre>
  );
}

/** The serif line in Tufi's voice that opens a page (D-059). */
const headlineSizes = { page: "text-4xl md:text-headline", large: "text-headline-card", medium: "text-exercise", compact: "text-headline-compact line-clamp-2" } as const;

export function Headline({ children, size = "page", testId }: { children: ReactNode; size?: keyof typeof headlineSizes; testId?: string }) {
  return (
    <h2 data-testid={testId} className={`font-serif font-medium ${headlineSizes[size]}`}>
      {children}
    </h2>
  );
}

/** A large serif figure, such as the recommended slot's time. */
export function DisplayText({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <p data-testid={testId} className="font-serif text-4xl tabular-nums md:text-display">
      {children}
    </p>
  );
}

/** A piece of a line that carries its own test id, such as the exercise's position in a subtitle. */
export function Span({ children, testId }: { children: ReactNode; testId?: string }) {
  return <span data-testid={testId}>{children}</span>;
}

/** A small uppercase label, as over a section or a figure (D-059). */
export function Eyebrow({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <span data-testid={testId} className="text-label font-medium text-ink-label uppercase">
      {children}
    </span>
  );
}

/** A serif heading of a part of a page, 24px (D-234). */
export function SerifHeading({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <h3 data-testid={testId} className="font-serif text-2xl font-medium">
      {children}
    </h3>
  );
}

/** A sentence quoted in serif, 22px: the cue that was shown (D-234). */
export function Quote({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <p data-testid={testId} className="font-serif text-cue">
      {children}
    </p>
  );
}
