import type { ReactNode } from "react";

// Tags are pills (D-059). `good` reads as the mint tag, `warn` as the sample-data outline (D-232).
const tones = {
  neutral: "border-chip bg-chip text-secondary",
  good: "border-mint bg-mint text-mint-text",
  mint: "border-mint bg-mint text-mint-text",
  lavender: "border-lavender bg-lavender text-lavender-text",
  warn: "border-sample-line bg-background text-sample-text",
  sample: "border-sample-line bg-background text-sample-text",
  /** Changed, or edited and not sent (D-237). */
  amber: "border-flagged bg-flagged text-sample-text",
} as const;

const sizes = {
  small: "px-2.5 py-0.5 text-tag-small",
  normal: "px-3 py-1 text-tag",
} as const;

/** A small tag: a status, or a marker such as "sample data". */
export function Label({ children, tone = "neutral", size = "small", testId }: { children: ReactNode; tone?: keyof typeof tones; size?: keyof typeof sizes; testId?: string }) {
  return (
    <span data-testid={testId} className={`inline-block rounded-full border whitespace-nowrap ${tones[tone]} ${sizes[size]}`}>
      {children}
    </span>
  );
}

/** Every piece of seeded data carries this, with this exact wording. */
export function SampleDataLabel({ testId }: { testId?: string } = {}) {
  return (
    <Label tone="sample" testId={testId}>
      sample data
    </Label>
  );
}
