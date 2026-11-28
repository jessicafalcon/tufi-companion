import type { ReactNode } from "react";

// The pieces of the settings page (D-059, D-238).

/** The serif line that opens the page, 26px, with a border under it. */
export function IntroLine({ children, testId }: { children: ReactNode; testId?: string }) {
  return (
    <p data-testid={testId} className="border-b border-border pb-8 font-serif text-intro text-ink-intro">
      {children}
    </p>
  );
}

/** A group of rows under a 13px uppercase label. */
export function SettingsGroup({ label, children, testId }: { label: string; children: ReactNode; testId?: string }) {
  return (
    <section data-testid={testId} className="flex flex-col">
      <h2 className="mb-1 text-group font-medium text-ink-label uppercase">{label}</h2>
      {children}
    </section>
  );
}

/** One row: an 18px title, a muted line under it (with an optional tag), and an action on the right. */
export function SettingRow({ title, line, tag, action, testId }: { title: string; line?: ReactNode; tag?: ReactNode; action?: ReactNode; testId?: string }) {
  return (
    <div data-testid={testId} className="flex items-center justify-between gap-4 border-b border-divider py-5">
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="text-lg leading-snug">{title}</span>
        {line || tag ? (
          <span className="flex flex-wrap items-center gap-2 text-base leading-snug text-muted">
            {line}
            {tag}
          </span>
        ) : null}
      </div>
      {action ? <div className="flex-none">{action}</div> : null}
    </div>
  );
}

/** An on/off switch, 56 by 32, in the logo green when on (D-238). */
export function Switch({ checked, label, onChange, disabled = false, testId }: { checked: boolean; label: string; onChange: (checked: boolean) => void; disabled?: boolean; testId?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      data-testid={testId}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`flex h-8 w-14 flex-none items-center rounded-full p-1 disabled:opacity-50 ${checked ? "justify-end bg-logo" : "justify-start bg-outline"}`}
    >
      <span aria-hidden="true" className="block size-6 rounded-full bg-background" />
    </button>
  );
}
