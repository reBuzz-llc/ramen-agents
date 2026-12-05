"use client";
// Settings' own nav: a list down the left at 1024 px and up, segmented tabs across the top below
// that. The page you are on is filled and carries aria-current="page", like the top bar.
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SETTINGS_LINKS } from "@/lib/settings-nav";

type Item = { slug: string; label: string };

export default function SettingsNav({ pages }: { pages: Item[] }) {
  const path = usePathname() ?? "";
  const on = (slug: string) => path === `/settings/${slug}` || path.startsWith(`/settings/${slug}/`);
  // Guide, Team and Privacy keep this nav (app/settings/linked-layout.tsx), so the one open is marked too
  const here = (href: string) => path === href || path.startsWith(`${href}/`);
  return (
    <>
      <nav aria-label="Settings" className="hidden lg:block">
        <ul className="space-y-1">
          {pages.map((p) => (
            <li key={p.slug}>
              <Link
                href={`/settings/${p.slug}`}
                aria-current={on(p.slug) ? "page" : undefined}
                className={`flex min-h-11 items-center rounded-xl px-3 text-[0.9375rem] ${on(p.slug) ? "bg-accent-tint font-semibold text-accent-ink" : "text-ink hover:bg-panel"}`}
              >
                {p.label}
              </Link>
            </li>
          ))}
        </ul>
        <h2 className="mt-6 px-3 text-xs font-semibold text-muted">Help and team</h2>
        <ul className="mt-1 space-y-1" data-settings-links>
          {SETTINGS_LINKS.map((l) => (
            <li key={l.href}>
              <Link
                href={l.href}
                aria-current={here(l.href) ? "page" : undefined}
                className={`flex min-h-11 items-center rounded-xl px-3 text-[0.9375rem] ${here(l.href) ? "bg-accent-tint font-semibold text-accent-ink" : "text-ink hover:bg-panel"}`}
              >
                {l.label}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      <nav aria-label="Settings" className="-mx-5 overflow-x-auto px-5 lg:hidden">
        <ul className="inline-flex min-w-max gap-1 rounded-full border border-line bg-panel p-1">
          {pages.map((p) => (
            <li key={p.slug}>
              <Link
                href={`/settings/${p.slug}`}
                aria-current={on(p.slug) ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-full px-4 text-sm whitespace-nowrap ${on(p.slug) ? "bg-accent-tint font-semibold text-accent-ink" : "text-muted hover:text-ink"}`}
              >
                {p.label}
              </Link>
            </li>
          ))}
        </ul>
        <p className="mt-2 flex flex-wrap items-center gap-x-4 text-sm" data-settings-links-narrow>
          <span className="text-xs font-semibold text-muted">Help and team</span>
          {SETTINGS_LINKS.map((l) => (
            <Link key={l.href} href={l.href} aria-current={here(l.href) ? "page" : undefined} className={`inline-flex min-h-11 items-center text-accent-ink hover:underline ${here(l.href) ? "font-semibold underline" : ""}`}>
              {l.label}
            </Link>
          ))}
        </p>
      </nav>
    </>
  );
}
