import Link from "next/link";

export type SidebarBadge = { text: string; tone: "mint" | "lavender"; testId?: string };
export type SidebarItem = { key: string; href: string; text: string; active: boolean; badge?: SidebarBadge | null; testId?: string };
export type SidebarGroup = { label: string; items: SidebarItem[] };

const badgeTones = { mint: "bg-mint text-mint-text", lavender: "bg-lavender text-lavender-text" } as const;

/**
 * The member's navigation (D-059): the logo and its two lines, then groups of links under small uppercase
 * labels. The page shown is on white and marked `aria-current="page"`. A badge sits at an item's right.
 */
export function Sidebar({
  home,
  name,
  tagline,
  groups,
  logo,
}: {
  home: string;
  name: string;
  tagline: string;
  groups: SidebarGroup[];
  /** The mascot shown in the logo's green circle (D-075; larger, D-076). */
  logo?: string;
}) {
  return (
    <nav aria-label={name} className="flex w-full flex-col gap-6.5 pt-7 pb-10">
      <Link href={home} className="flex items-center gap-3.5 px-6 text-text no-underline">
        <span aria-hidden="true" className="block size-15 flex-none overflow-hidden rounded-full bg-logo">
          {/* eslint-disable-next-line @next/next/no-img-element -- a small static image from public/ */}
          {logo ? <img src={logo} alt="" width={60} height={60} className="block size-15 object-cover" /> : null}
        </span>
        <span className="flex flex-col gap-0.5">
          <span className="text-brand font-medium">{name}</span>
          <span className="text-xs text-muted">{tagline}</span>
        </span>
      </Link>
      {groups.map((group) => (
        <div key={group.label} className="flex flex-col gap-0.5">
          <span className="px-6 pb-2 text-label font-medium text-ink-label uppercase">{group.label}</span>
          {group.items.map((item) => (
            <Link
              key={item.key}
              href={item.href}
              data-testid={item.testId}
              aria-current={item.active ? "page" : undefined}
              className={`flex min-h-11.5 items-center justify-between gap-3 pr-5 pl-10 text-base no-underline ${item.active ? "bg-background font-medium text-text" : "text-nav hover:text-text"}`}
            >
              <span>{item.text}</span>
              {item.badge ? (
                <span data-testid={item.badge.testId} className={`rounded-full px-2.5 py-0.75 text-tag-small font-normal tabular-nums ${badgeTones[item.badge.tone]}`}>
                  {item.badge.text}
                </span>
              ) : null}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
