import { LeadPanelHost } from "@/app/_ui/lead-panel/host";
import type { Role } from "@/lib/roles";
import { displayName } from "@/lib/display-name";
import type { Metadata, Viewport } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { me, sessionHint } from "@/lib/auth";
import { db } from "@/lib/db";
import { can } from "@/lib/roles";
import { draftCount } from "@/lib/samples";
import { readsWith } from "@/lib/session-hint";
import { unreadCount } from "@/lib/notifications";
import { noticeForPerson } from "@/lib/team-notice";
import { todosFor } from "@/lib/todo-notice";
import { htmlAttrs, TEXT_COOKIE, THEME_COOKIE } from "@/lib/appearance";
import FreshPages from "./fresh-pages";
import NavLinks from "./nav-links";
import TeamNoticeBanner from "./team-notice-banner";
import TodoNotice from "./todo-notice";
import "./globals.css";

export const metadata: Metadata = {
  title: "Productive Peek",
  description: "One queue: agents fill it, people finish it.",
  appleWebApp: { capable: true, title: "Peek", statusBarStyle: "default" },
};

// applebrandkit.md 8: the page reaches the screen's edges (the bars pad themselves), and the browser's own chrome takes
// the page's background colour in each theme.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  colorScheme: "light dark",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#faf9f7" },
    { media: "(prefers-color-scheme: dark)", color: "#14110f" },
  ],
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  // the Samples link and its badge, for everyone on the team, and the team notice (lib/team-notice.ts) if this person has
  // not pressed Seen; the bar never fails on either. Read alongside the sign-in check, and shown only if that check passes
  const [got, jar] = await Promise.all([
    readsWith(await sessionHint(), me, async (t) => {
      const d = await db();
      return Promise.all([draftCount(d, t.tenantId).catch(() => 0), noticeForPerson(d, t.tenantId, t.userId).catch(() => null), unreadCount(d, t.tenantId, t.userId).catch(() => 0)]);
    }),
    cookies(),
  ]);
  const who = got?.who ?? null;
  const samples = who && who.acked && can(who.role, "samples.review") ? got!.data[0] : null;
  const teamNotice = who && who.acked ? got!.data[1] : null;
  const todos = who && who.acked ? todosFor(who.settings, who.userId) : [];
  return (
    <html lang="en" {...htmlAttrs(jar.get(THEME_COOKIE)?.value, jar.get(TEXT_COOKIE)?.value)}>
      <body className="min-h-screen">
      <WithLeadPanel who={who && who.acked ? who : null}>
        {who ? <FreshPages /> : null}
        <header className="border-b border-line bg-panel pt-[env(safe-area-inset-top)]">
          <nav className="mx-auto flex max-w-5xl items-center gap-x-3 max-[379px]:gap-x-1 pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] text-sm sm:gap-x-5 sm:px-5">
            <Link href="/" className="mr-1 inline-flex min-h-12 max-[379px]:hidden shrink-0 items-center font-semibold whitespace-nowrap text-ink sm:mr-2">
              <span className="sm:hidden">Peek</span>
              <span className="hidden sm:inline">Productive Peek</span>
            </Link>
            {who ? (
              <NavLinks who={{ name: who.name, email: who.email, role: who.role, tenantName: who.tenantName }} samples={samples} unread={who.acked ? got!.data[2] : 0} />
            ) : (
              <Link href="/settings/privacy" className="ml-auto inline-flex min-h-12 items-center text-muted hover:text-ink">
                Privacy
              </Link>
            )}
          </nav>
        </header>
        {teamNotice ? (
          <div className="mx-auto max-w-5xl px-5 pt-4">
            <TeamNoticeBanner key={teamNotice.id} id={teamNotice.id} text={teamNotice.text} link={teamNotice.link} />
          </div>
        ) : null}
        {todos.length ? (
          <div className="mx-auto grid max-w-5xl gap-3 px-5 pt-4">
            {todos.map((t) => (
              <TodoNotice key={t.id} id={t.id} text={t.text} link={t.link} lead={t.lead} />
            ))}
          </div>
        ) : null}
        <main className="mx-auto max-w-5xl px-5 pt-8 has-[[data-wide]]:max-w-none pb-[max(2rem,env(safe-area-inset-bottom))]">{children}</main>
      </WithLeadPanel>
      </body>
    </html>
  );
}

/** A lead opens over any page for a signed-in person, the bell's lead links too (app/_ui/lead-panel/host.tsx). */
function WithLeadPanel({ who, children }: { who: { userId: string; name: string; email: string; role: Role } | null; children: React.ReactNode }) {
  if (!who) return <>{children}</>;
  return <LeadPanelHost me={{ userId: who.userId, name: displayName(who.name, who.email), manages: can(who.role, "week.team") }}>{children}</LeadPanelHost>;
}
