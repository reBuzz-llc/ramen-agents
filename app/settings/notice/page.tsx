import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { pageMe } from "@/lib/page-me";
import { can } from "@/lib/roles";
import { settingsTitle } from "@/lib/settings-nav";
import { seenBy, shownNotice } from "@/lib/team-notice";
import { sectionTitle } from "@/lib/ui-classes";
import SectionHead from "../section-head";

export const metadata = { title: settingsTitle("notice") };

const when = (d: Date, tz?: string) => {
  const o = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } as const;
  try {
    return d.toLocaleString("en-US", { ...o, timeZone: tz || undefined });
  } catch {
    return d.toLocaleString("en-US", o); // a time zone name the runtime does not know: the server's clock
  }
};

// The team notice (lib/team-notice.ts) as everyone sees it, and who has pressed Seen and when. The owner's; anyone else
// gets the not-found page. A script puts the notice up or takes it down (scripts/team-notice.ts), never this page.
export default async function NoticePage() {
  const who = await pageMe("/settings/notice");
  if (!can(who.role, "notice.team")) notFound();
  const n = shownNotice(who.settings);
  const people = n ? await seenBy(await db(), who.tenantId, n.id) : [];
  const seen = people.filter((p) => p.seenAt).length;
  const tz = who.settings.timezone;
  return (
    <>
      <SectionHead slug="notice" />
      {n ? (
        <div className="mt-6 grid gap-6">
          <section>
            <h2 className={sectionTitle}>Up now</h2>
            <div className="mt-2 rounded-xl border border-line bg-panel p-4 text-[0.9375rem]">
              <p className="break-words whitespace-pre-line">{n.text}</p>
              {n.link ? <p className="mt-1 break-all text-accent-ink">{n.link}</p> : null}
              {who.settings.teamNotice?.setAt ? <p className="mt-2 text-xs text-muted">Put up {when(new Date(who.settings.teamNotice.setAt), tz)}</p> : null}
            </div>
          </section>
          <section data-notice-seen>
            <h2 className={sectionTitle}>
              Seen by {seen} of {people.length}
            </h2>
            <ul className="mt-2 divide-y divide-line rounded-xl border border-line bg-panel">
              {people.map((p, i) => (
                <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
                  <span className="min-w-0 break-words">
                    {p.name} <span className="text-muted">· {p.role}</span>
                  </span>
                  <span className={p.seenAt ? "" : "text-muted"}>{p.seenAt ? `Seen ${when(p.seenAt, tz)}` : "Not yet"}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : (
        <p className="mt-6 rounded-xl bg-panel p-4 text-sm text-muted" data-notice-none>
          No notice is up.
        </p>
      )}
    </>
  );
}
