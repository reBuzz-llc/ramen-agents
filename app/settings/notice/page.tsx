import { EmptyNote } from "@/app/_ui/empty-note";
import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { pageMe } from "@/lib/page-me";
import { can } from "@/lib/roles";
import { settingsTitle } from "@/lib/settings-nav";
import { seenBy, shownNotice } from "@/lib/team-notice";
import { allTodos } from "@/lib/todo-notice";
import { panel, sectionTitle } from "@/lib/ui-classes";
import SectionHead from "../section-head";
import { formatWhenIn } from "@/lib/format";

export const metadata = { title: settingsTitle("notice") };

// The team notice (lib/team-notice.ts) as everyone sees it, and who has pressed Seen and when. The owner's; anyone else
// gets the not-found page. A script puts the notice up or takes it down (scripts/team-notice.ts), never this page.
export default async function NoticePage() {
  const who = await pageMe("/settings/notice");
  if (!can(who.role, "notice.team")) notFound();
  const n = shownNotice(who.settings);
  const people = n ? await seenBy(await db(), who.tenantId, n.id) : [];
  const seen = people.filter((p) => p.seenAt).length;
  const tz = who.settings.timezone;
  const todos = allTodos(who.settings);
  return (
    <>
      <SectionHead slug="notice" />
      {n ? (
        <div className="mt-6 grid gap-6">
          <section>
            <h2 className={sectionTitle}>Up now</h2>
            <div className={`mt-2 ${panel} p-4 text-[0.9375rem]`}>
              <p className="break-words whitespace-pre-line">{n.text}</p>
              {n.link ? <p className="mt-1 break-all text-accent-ink">{n.link}</p> : null}
              {who.settings.teamNotice?.setAt ? <p className="mt-2 text-xs text-muted">Put up {formatWhenIn(new Date(who.settings.teamNotice.setAt), tz)}</p> : null}
            </div>
          </section>
          <section data-notice-seen>
            <h2 className={sectionTitle}>
              Seen by {seen} of {people.length}
            </h2>
            <ul className={`mt-2 divide-y divide-line ${panel}`}>
              {people.map((p, i) => (
                <li key={i} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-2.5 text-sm">
                  <span className="min-w-0 break-words">
                    {p.name} <span className="text-muted">· {p.role}</span>
                  </span>
                  <span className={p.seenAt ? "" : "text-muted"}>{p.seenAt ? `Seen ${formatWhenIn(p.seenAt, tz)}` : "Not yet"}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : (
        <EmptyNote className="mt-6" data-notice-none>
          No notice is up.
        </EmptyNote>
      )}
      {todos.length ? (
        <section className="mt-6" data-todos>
          <h2 className={sectionTitle}>To-dos</h2>
          <ul className={`mt-2 divide-y divide-line ${panel}`}>
            {todos.map((t) => (
              <li key={t.id} className="px-4 py-2.5 text-sm">
                <p className="break-words whitespace-pre-line">{t.text}</p>
                <p className="mt-1 text-muted">
                  To {t.toName}, {formatWhenIn(new Date(t.setAt), tz)} · {t.doneAt ? `Ticked by ${t.doneBy}, ${formatWhenIn(new Date(t.doneAt), tz)}` : "Not ticked yet"}
                </p>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
