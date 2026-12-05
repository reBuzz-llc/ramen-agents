// The Leaderboard page's own sections: a person's points part by part, how points work, and who is clocked in now.
import { pointsLines, type Standing, type Weights } from "@/lib/leaderboard";
import type { NowRow } from "@/lib/shift-notes";
import { panel } from "@/lib/ui-classes";

/** One person's points, part by part, under their row. */
export function Breakdown({ r, w }: { r: Standing; w: Weights }) {
  const lines = pointsLines(r, w, r.extra);
  return (
    <section data-points-breakdown aria-label={`How ${r.name}'s points add up`} className={`mt-1 ${panel} p-3 text-sm`}>
      <table className="w-full tabular-nums">
        <tbody>
          {lines.map((l) => (
            <tr key={l.key} className={l.count ? "" : "text-muted"}>
              <td className="py-1 pr-3">{l.label}</td>
              <td className="py-1 pr-3 text-right whitespace-nowrap">
                {l.count} × {l.each}
              </td>
              <td className="py-1 text-right font-medium">{l.points}</td>
            </tr>
          ))}
          <tr className="border-t border-line font-semibold">
            <td className="pt-2">Points</td>
            <td />
            <td className="pt-2 text-right">{r.points}</td>
          </tr>
        </tbody>
      </table>
      {r.extra.goalDays.email + r.extra.goalDays.whatsapp ? (
        <p className="mt-1 text-xs text-muted">
          Goal days: {r.extra.goalDays.email} for emails, {r.extra.goalDays.whatsapp} for WhatsApp.
        </p>
      ) : null}
    </section>
  );
}

/** The rules, in full, with the live weights. */
export function HowPoints({ w }: { w: Weights }) {
  return (
    <section className="mt-8 text-sm text-muted" data-how-points>
      <h2 className="text-base font-semibold text-ink">How points work</h2>
      <ul className="mt-2 list-disc space-y-1 pl-5">
        <li>
          A reply {w.replies}, a meeting {w.meetings}, a client {w.clients}. They count for the person who sent that lead, in the period the answer was first reached. Any answer is a reply, &ldquo;Not interested&rdquo; too; a client also counts as a reply and a meeting.
        </li>
        <li>
          A first email or WhatsApp message sent {w.sent}; a follow-up sent {w.followUps}; an agent&apos;s draft you rewrote {w.fixed} (once per lead).
        </li>
        <li>
          {w.goalDays} for each day you met the daily send goal: emails and WhatsApp each count, follow-ups included, as on the Clock.
        </li>
        <li>{w.bounced ? `${w.bounced} off for each email of yours marked Bounced.` : "A bounced email takes nothing off."}</li>
        <li>{w.didPer > 0 ? `1 for every ${w.didPer} things you did on Peek (the Did count).` : "Things done on Peek earn nothing."}</li>
        <li>Hours on the clock earn nothing. The owner sets these numbers in Settings → Rates and is not on the board.</li>
      </ul>
    </section>
  );
}

const ago = (d: Date) => {
  const m = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000));
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m ago`;
};

/** Team now: who is clocked in, on which project, their latest note and how long ago. Owner and managers. */
export function TeamNow({ rows }: { rows: NowRow[] }) {
  return (
    <section className={`mt-6 ${panel} p-4`}>
      <h2 className="text-sm font-semibold">
        Team now <span className="font-normal text-muted">· {rows.length ? `${rows.length} clocked in` : "nobody clocked in"}</span>
      </h2>
      {rows.length ? (
        <ul className="mt-2 divide-y divide-line text-sm">
          {rows.map((r) => (
            <li key={r.userId} className="flex flex-wrap items-baseline justify-between gap-x-3 py-2">
              <span className="min-w-0">
                <b>{r.name}</b> <span className="text-muted">on {r.project}</span>
                {r.note ? <span className="block truncate text-muted sm:inline sm:before:content-['_·_']">{r.note}</span> : null}
              </span>
              <span className="shrink-0 text-xs text-muted tabular-nums">
                {r.overdueSince ? <span className="mr-2 rounded-full border border-accent px-2 py-0.5 text-ink">update due {ago(r.overdueSince)}</span> : null}
                {r.noteAt ? `note ${ago(r.noteAt)}` : `since ${ago(r.since)}`}
              </span>
            </li>
          ))}
        </ul>
      ) : null}
    </section>
  );
}
