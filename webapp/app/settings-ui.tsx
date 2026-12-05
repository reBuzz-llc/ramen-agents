// Settings building blocks shared by the client shell and the server-rendered pages (no "use client", so the
// section list stays a plain value on the server).
import Link from "next/link";
import { Icon } from "./ui";
import { EXTRA_SETTINGS } from "@/lib/ext-nav";

export const SETTINGS_SECTIONS = [
  { href: "/settings/appearance", label: "Appearance", detail: "Light, dark or automatic", icon: "circle-half", tile: "bg-sys-blue" },
  { href: "/settings/providers", label: "Key providers", detail: "Every key: availability, usage and limits", icon: "sparkles", tile: "bg-sys-purple" },
  { href: "/settings/notifications", label: "Notifications", detail: "Alerts from your bots", icon: "bell", tile: "bg-sys-red" },
  { href: "/settings/reports", label: "Reports", detail: "The team's week and the refusal report", icon: "chart", tile: "bg-[#ff6600]" },
  { href: "/settings/personas", label: "Personas", detail: "Each member's persona: yours or the CEO's", icon: "person-circle", tile: "bg-sys-purple" },
  { href: "/settings/glossary", label: "Glossary", detail: "What is called what and who is who", icon: "note", tile: "bg-sys-orange" },
  ...EXTRA_SETTINGS, // this install's own settings pages (lib/ext-nav.ts)
  { href: "/settings/remote", label: "Remote access", detail: "Open it from your iPhone", icon: "link", tile: "bg-sys-green" },
  { href: "/settings/about", label: "About", detail: "Versions and the latest code", icon: "info", tile: "bg-sys-gray" },
] as const;

/** A section row: a colored icon tile, a label and a chevron, as in iOS Settings. */
export function SectionRow({ section, active = false, compact = false }: { section: (typeof SETTINGS_SECTIONS)[number]; active?: boolean; compact?: boolean }) {
  return (
    <Link
      href={section.href}
      aria-current={active ? "page" : undefined}
      className={`flex items-center gap-3 rounded-[0.875rem] px-3 transition-colors ${compact ? "py-2" : "py-2.5"} ${active ? "bg-sys-blue text-white" : "text-ink hover:bg-fill-3"}`}
    >
      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-[8px] text-white ${section.tile}`}>
        <Icon name={section.icon} className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{section.label}</span>
        {compact ? null : <span className={`block truncate text-xs ${active ? "text-white/80" : "text-muted"}`}>{section.detail}</span>}
      </span>
      <Icon name="chevron-right" className={`h-3.5 w-3.5 ${active ? "text-white/80" : "text-muted"}`} />
    </Link>
  );
}

/** The top of one settings section: same title-block height as every other page. */
export function SettingsPage({ title, subtitle, wrapSubtitle = false, children }: { title: string; subtitle?: string; wrapSubtitle?: boolean; children: React.ReactNode }) {
  return (
    <>
      <div className={`mb-5 flex items-end pt-2 ${wrapSubtitle ? "min-h-[4.75rem]" : "h-[4.75rem]"}`}>
        <div className="min-w-0">
          <h1 className="truncate text-3xl font-bold text-ink">{title}</h1>
          <p className={`mt-0.5 text-sm text-muted ${wrapSubtitle ? "" : "h-5 truncate"}`}>{subtitle ?? " "}</p>
        </div>
      </div>
      <div className="space-y-5">{children}</div>
    </>
  );
}

/** A label and its value on one line of a settings panel; `align="center"` centres the two vertically instead of on the text baseline. */
export function SettingRow({ label, align = "baseline", children }: { label: string; align?: "baseline" | "center"; children: React.ReactNode }) {
  return (
    <div className={`flex flex-wrap ${align === "center" ? "items-center" : "items-baseline"} justify-between gap-x-4 gap-y-1 py-2.5 text-sm`}>
      <span className="text-muted">{label}</span>
      <span className="min-w-0 text-right text-ink">{children}</span>
    </div>
  );
}
