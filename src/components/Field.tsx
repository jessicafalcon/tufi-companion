import type { ReactNode } from "react";

/** A tick box with its label, and an optional line of explanation under it. */
export function Toggle({
  label,
  hint,
  checked,
  onChange,
  disabled = false,
  testId,
}: {
  label: string;
  hint?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  testId?: string;
}) {
  return (
    <label className="flex items-start gap-2">
      <input type="checkbox" data-testid={testId} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 size-5 accent-accent" />
      <span className="flex flex-col">
        <span>{label}</span>
        {hint ? <span className="text-sm text-muted">{hint}</span> : null}
      </span>
    </label>
  );
}

/** One line of text to type, with its label above. */
export function TextField({
  label,
  value,
  onChange,
  onEnter,
  secret = false,
  testId,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** The Enter key, for a field with one button under it. */
  onEnter?: () => void;
  /** What is typed is hidden, as for a key. */
  secret?: boolean;
  testId?: string;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-sm text-muted">{label}</span>
      <input
        type={secret ? "password" : "text"}
        autoComplete="off"
        data-testid={testId}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={onEnter ? (e) => e.key === "Enter" && onEnter() : undefined}
        className="min-h-11 rounded-card border border-outline bg-background px-3 py-2"
      />
    </label>
  );
}

/** A plain link to another page of the app, or to an address written out. */
export function TextLink({ href, children, testId }: { href: string; children: ReactNode; testId?: string }) {
  return (
    <a href={href} data-testid={testId} className="break-all text-accent underline">
      {children}
    </a>
  );
}

/** A number to type, with its label above (D-237). */
export function NumberField({ label, value, min = 1, onChange, testId }: { label: string; value: number; min?: number; onChange: (value: number) => void; testId?: string }) {
  return (
    <label className="flex flex-col gap-1.5 text-tag text-secondary">
      {label}
      <input
        type="number"
        min={min}
        data-testid={testId}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="min-h-11 w-28 rounded-xl border border-outline bg-background px-3 text-base text-text focus:border-accent"
      />
    </label>
  );
}

/** One choice from a list, with its label above (D-237). */
export function SelectField({ label, value, options, onChange, testId }: { label: string; value: string; options: { key: string; text: string }[]; onChange: (value: string) => void; testId?: string }) {
  return (
    <label className="flex grow basis-50 flex-col gap-1.5 text-tag text-secondary">
      {label}
      <select data-testid={testId} value={value} onChange={(e) => onChange(e.target.value)} className="min-h-11 rounded-xl border border-outline bg-background px-3 text-base text-text">
        {options.map((o) => (
          <option key={o.key} value={o.key}>
            {o.text}
          </option>
        ))}
      </select>
    </label>
  );
}

/**
 * A button that opens the file picker. `onPick` is told a file was chosen and is given nothing of it:
 * the file is never read, and the input is cleared at once (D-237).
 */
export function FilePick({ accept, onPick, children, testId }: { accept: string; onPick: () => void; children: ReactNode; testId?: string }) {
  return (
    <label className="inline-flex min-h-12 cursor-pointer items-center justify-center rounded-full border border-outline bg-background px-6 text-base font-medium text-text hover:border-muted">
      {children}
      <input
        type="file"
        accept={accept}
        data-testid={testId}
        className="sr-only"
        onChange={(e) => {
          const picked = (e.target.files?.length ?? 0) > 0;
          e.target.value = "";
          if (picked) onPick();
        }}
      />
    </label>
  );
}
