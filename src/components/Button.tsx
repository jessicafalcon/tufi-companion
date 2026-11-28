import type { ReactNode } from "react";
import Link from "next/link";

// Buttons are pills (D-059): primary solid green with white text, secondary outlined. The link style
// is text only, for "Where this came from" and its like.
const variants = {
  primary: "border-accent bg-accent text-background hover:border-accent-hover hover:bg-accent-hover",
  secondary: "border-outline bg-background text-text hover:border-muted",
  link: "border-transparent bg-transparent text-accent underline hover:text-accent-hover",
  /** A quiet red text button, such as "Remove" (D-237). */
  danger: "border-transparent bg-transparent text-danger hover:underline",
  /** A source in the colour of what it gives the week (D-076): the calendar's busy grey, the watch's lower-energy amber. */
  calendarBusy: "border-calendar-busy bg-calendar-busy text-text hover:border-muted",
  calendarEnergy: "border-calendar-low-energy bg-calendar-low-energy text-calendar-low-energy-text hover:border-calendar-low-energy-text",
} as const;

const sizes = {
  small: "px-0 py-0 text-sm",
  /** A number in a line of text that can be clicked, such as the berry total. */
  inline: "px-0 py-0 text-base tabular-nums",
  normal: "min-h-12 px-6 text-base",
  large: "min-h-14 px-8 text-xl",
} as const;

const base = "inline-flex items-center justify-center rounded-full border font-medium disabled:opacity-50";

/** The only button. `large` is for the phone page and the stand-in scorer. */
export function Button({
  children,
  onClick,
  variant = "primary",
  size = "normal",
  disabled = false,
  expanded,
  testId,
}: {
  children: ReactNode;
  onClick?: () => void;
  variant?: keyof typeof variants;
  size?: keyof typeof sizes;
  disabled?: boolean;
  /** For a button that opens and closes something: its `aria-expanded`. */
  expanded?: boolean;
  testId?: string;
}) {
  return (
    <button type="button" data-testid={testId} aria-expanded={expanded} onClick={onClick} disabled={disabled} className={`${base} ${variants[variant]} ${sizes[size]}`}>
      {children}
    </button>
  );
}

/** A link to another page of the app that looks like a button, or like a plain link with `variant="link"`. */
export function LinkButton({
  href,
  children,
  variant = "secondary",
  plain = false,
  testId,
}: {
  href: string;
  children: ReactNode;
  variant?: keyof typeof variants;
  /** A plain anchor: the browser goes there as a page, and nothing prefetches it (an API route such as the Google sign-in, D-124). */
  plain?: boolean;
  testId?: string;
}) {
  const look = variant === "link" ? "text-caption text-accent underline hover:text-accent-hover" : `${base} ${variants[variant]} ${sizes.normal} no-underline`;
  if (plain) {
    return (
      <a href={href} data-testid={testId} className={look}>
        {children}
      </a>
    );
  }
  return (
    <Link href={href} data-testid={testId} className={look}>
      {children}
    </Link>
  );
}
