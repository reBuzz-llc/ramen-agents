import Link from "next/link";
import { ACTIVITY_SHOWN, byDay, type ActivityEvent } from "@/lib/person-activity";
import { OpenLead } from "@/app/_ui/lead-panel/host";
import { leadInLink } from "@/lib/lead-link";
import { panel } from "@/lib/ui-classes";

/** One person's actions in the period, under their row on This week: by day, newest first, each line with its time in
 *  the company's zone. A line about a lead or a sample opens that lead. */
export default function PersonActivity({ name, events, tz }: { name: string; events: ActivityEvent[]; tz?: string | null }) {
  const shown = events.slice(0, ACTIVITY_SHOWN);
  return (
    <section data-person-activity aria-label={`What ${name} did`} className={`mt-1 ${panel} p-3 text-sm`}>
      <p className="font-semibold">What {name} did</p>
      {shown.length ? (
        <ol className="mt-2 space-y-3">
          {byDay(shown, tz).map(({ day, lines }) => (
            <li key={day}>
              <p className="text-xs font-medium text-muted">
                {day} · {lines.length}
              </p>
              <ul className="mt-1 space-y-1">
                {lines.map((l, i) => (
                  <li key={`${l.at.getTime()}-${i}`} data-kind={l.kind} className="flex gap-3">
                    <span className="w-12 shrink-0 text-muted tabular-nums">{l.time}</span>
                    {l.href ? (
                      leadInLink(l.href) ? (
                        <OpenLead id={leadInLink(l.href)!} className="min-w-0 break-words text-accent-ink hover:underline">
                          {l.text}
                        </OpenLead>
                      ) : (
                        <Link href={l.href} className="min-w-0 break-words text-accent-ink hover:underline">
                          {l.text}
                        </Link>
                      )
                    ) : (
                      <span className="min-w-0 break-words">{l.text}</span>
                    )}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-1 text-muted">Nothing recorded for {name} in this period.</p>
      )}
      {events.length > shown.length ? <p className="mt-2 text-xs text-muted">The newest {shown.length} of {events.length}: pick a shorter period for the rest.</p> : null}
      <p className="mt-2 text-xs text-muted">From what Peek records with who and when. Rejections, take-downs, Settings saves and team and key changes are recorded from 26 Nov on.</p>
    </section>
  );
}
