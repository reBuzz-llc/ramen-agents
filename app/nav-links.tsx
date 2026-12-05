"use client";
// The top bar: the daily work on the left (Clock, Leads; To-do removed), everything else (the leaderboard,
// settings) in the profile menu on the right. The page you are on is marked: accent text, the brand orange underline and aria-current="page" in the bar; a
// filled row in the menu, and a ring on the profile button while you are on one of its pages. Below 380 px the wordmark
// steps aside (Clock is home) and, with large text, the links scroll inside the bar, so the page never scrolls sideways.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useFollowUpCount } from "./use-follow-up-count";
import { useEffect, useRef, useState } from "react";
import { useDismiss } from "@/app/_ui/use-dismiss";
import Bell from "./bell";
import { OWN_OWNER_MENU } from "./own-slots";
import SignOut from "./sign-out";
import { SETTINGS_LINKS } from "@/lib/settings-nav";
import { displayName } from "@/lib/display-name";

/** The bar: the work people do every day. */
export const NAV = [
  { href: "/", label: "Clock" },
  { href: "/leads", label: "Lead" },
  { href: "/packages", label: "Package" }, // moved off the Asset page into the bar
  { href: "/asset", label: "Asset" }, // "What we have": the owner's Notion page, rates included
  { href: "/files", label: "File" },
] as const;
/** The daily work first (Clock, Lead, Sample), a divider, then the reference pages. */
export const NAV_WORK = 2;
/** For everyone on the team: the sample sites to review, after Leads, with the drafts waiting as a
 *  badge. */
export const REVIEW_NAV = { href: "/samples", label: "Sample" } as const;
/** The profile menu: looking back and setting up. */
export const MENU = [
  { href: "/week", label: "Leaderboard" }, // with This week's columns; /leaderboard opens it too
  { href: "/settings", label: "Settings" },
] as const;

/** Listed in the Settings menu (lib/settings-nav.ts), at their own addresses: they belong to Settings. */
const UNDER_SETTINGS = SETTINGS_LINKS.map((l) => l.href);

/** What only the owner can say yes to, in the owner's menu. */
export const OWNER_MENU = { href: "/approvals", label: "Approvals" } as const;

/** The nav item a path belongs to: "/" only for home itself, the others for their pages and everything under them. */
export function currentNav(path: string): string | null {
  if (path === "/" || path === "/clock" || path.startsWith("/projects/")) return "/";
  if (path === "/leaderboard") return "/week";
  if (UNDER_SETTINGS.some((h) => path === h || path.startsWith(`${h}/`))) return "/settings";
  const hit = [...NAV, REVIEW_NAV, ...MENU, OWNER_MENU, ...OWN_OWNER_MENU].filter((n) => n.href !== "/").find((n) => path === n.href || path.startsWith(`${n.href}/`));
  return hit ? hit.href : null;
}

export default function NavLinks({ who, samples, unread = 0 }: { who: { name: string; email: string; role: string; tenantName: string }; samples?: number | null; unread?: number }) {
  const current = currentNav(usePathname() ?? "/");
  const links = useRef<HTMLDivElement>(null);
  const followUps = useFollowUpCount();
  // When the links scroll inside the bar, the current one is brought into view.
  useEffect(() => {
    links.current?.querySelector<HTMLElement>("[aria-current=page]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [current]);
  const link = (n: (typeof NAV)[number] | typeof REVIEW_NAV) => {
    const on = current === n.href;
    const badge = n.href === REVIEW_NAV.href && samples ? samples : n.href === "/leads" ? followUps : 0; // follow-ups due on the Leads link
    return (
      <Link
        key={n.href}
        href={n.href}
        aria-current={on ? "page" : undefined}
        aria-label={badge ? `${n.label}: ${badge} ${n.href === "/leads" ? `follow-up${badge === 1 ? "" : "s"} due` : `draft${badge === 1 ? "" : "s"} to check`}` : undefined}
        className={`inline-flex min-h-12 shrink-0 items-center gap-1.5 border-b-2 whitespace-nowrap ${on ? "border-accent font-semibold text-accent-ink" : "border-transparent text-muted hover:text-ink"}`}
      >
        {n.label}
        {badge ? (
          <span data-samples-badge aria-hidden className="inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1.5 text-xs leading-5 font-semibold text-on-accent tabular-nums">
            {badge > 99 ? "99+" : badge}
          </span>
        ) : null}
      </Link>
    );
  };
  return (
    <>
      <div ref={links} className="-mb-px flex min-w-0 items-center gap-x-3 max-[379px]:gap-x-2.5 overflow-x-auto [scrollbar-width:none] sm:gap-x-5">
        {[...NAV.slice(0, NAV_WORK), ...(samples == null ? [] : [REVIEW_NAV])].map(link)}
        <span aria-hidden data-nav-divider className="mx-0.5 h-5 w-px shrink-0 bg-line sm:mx-1.5" />
        {NAV.slice(NAV_WORK).map(link)}
      </div>
      {/* the bell, then the profile menu at the far right */}
      <Bell unread={unread} />
      <ProfileMenu who={who} current={current} />
    </>
  );
}

function ProfileMenu({ who, current }: { who: { name: string; email: string; role: string; tenantName: string }; current: string | null }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const name = displayName(who.name, who.email);
  const initials = name
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  const menu = who.role === "owner" ? [OWNER_MENU, ...OWN_OWNER_MENU, ...MENU] : MENU;
  const inMenu = menu.some((m) => m.href === current);
  useDismiss(open, () => setOpen(false), { ref: box, refocus: button, keyOn: "document" });
  return (
    <div ref={box} className="relative shrink-0">
      <button
        ref={button}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${name}: menu`}
        onClick={() => setOpen(!open)}
        className={`flex min-h-11 items-center gap-2 rounded-full py-1 pr-2 pl-1 hover:bg-bg ${inMenu ? "ring-2 ring-accent/60" : ""}`}
      >
        <span aria-hidden className="inline-flex size-8 items-center justify-center rounded-full bg-accent text-xs font-bold text-on-accent">
          {initials || "?"}
        </span>
        <span className="hidden max-w-32 truncate text-sm text-ink sm:inline">{name}</span>
        <svg width={12} height={12} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} strokeLinecap="round" aria-hidden className={`text-muted transition-transform ${open ? "rotate-180" : ""}`}>
          <path d="M6 9l6 6 6-6" />
        </svg>
      </button>
      {open ? (
        <div role="menu" className="absolute right-0 z-50 mt-2 w-64 max-w-[calc(100vw-2rem)] origin-top-right rounded-2xl border border-line bg-panel p-1.5 shadow-xl motion-safe:animate-[menu-in_120ms_ease-out]">
          <div className="px-3 py-2">
            <p className="truncate font-semibold">{name}</p>
            <p className="truncate text-xs text-muted">
              {who.role} · {who.tenantName}
            </p>
          </div>
          <div className="my-1 border-t border-line" />
          {menu.map((m) => {
            const on = current === m.href;
            return (
              <Link
                key={m.href}
                href={m.href}
                role="menuitem"
                aria-current={on ? "page" : undefined}
                onClick={() => setOpen(false)}
                className={`flex min-h-11 items-center justify-between rounded-xl px-3 text-sm ${on ? "bg-accent-tint font-semibold text-accent-ink" : "text-ink hover:bg-bg"}`}
              >
                {m.label}
                {on ? <span aria-hidden>•</span> : null}
              </Link>
            );
          })}
          <div className="my-1 border-t border-line" />
          <SignOut className="flex min-h-11 w-full items-center rounded-xl px-3 text-left text-sm text-bad hover:bg-bg" />
        </div>
      ) : null}
    </div>
  );
}
