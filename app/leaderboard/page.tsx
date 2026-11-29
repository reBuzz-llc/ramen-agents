import Link from "next/link";
import { Fragment } from "react";
import { db } from "@/lib/db";
import { publicReason } from "@/lib/errors";
import { extrasIn } from "@/lib/leaderboard-db";
import { pointsLines, sendsLabel, standings, weightsOf, type Standing, type Weights } from "@/lib/leaderboard";
import { scoreFacts } from "@/lib/lead-queue";
import { pageMe } from "@/lib/page-me";
import { periodLinks, periodOf } from "@/lib/periods";
import { can } from "@/lib/roles";
import { teamNow, type NowRow } from "@/lib/shift-notes";
import { scoreboard, weekRows } from "@/lib/scoreboard";
import { offBoardIds, onBoard } from "@/lib/team-board";
import PeriodPicker from "../week/period-picker";

export const metadata = { title: "Leaderboard · Productive Peek" };

// The team's leaderboard (second in the nav since the clock became home). Everyone sees it; the owner rewards from it.
// The period is chosen as on This week (the address carries it); a name opens that person's points, line by line.
export default async function Leaderboard(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const who = await pageMe();
  const sp = await props.searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const now = new Date();
  const tz = who.settings.timezone;
  const period = periodOf({ p: one(sp.p), from: one(sp.from), to: one(sp.to), at: one(sp.at) }, now, who.settings);
  const here = (href: string) => href.replace(/^\/week/, "/leaderboard");
  const raw = periodLinks(period, now, tz);
  const steps = { prev: here(raw.prev), next: raw.next ? here(raw.next) : null };
  const { from, until } = period;
  const end = until < now ? until : now;
  const d = await db();
  const [{ people, clicks, shiftRows }, boards, extras, teamRows] = await Promise.all([
    weekRows(d, who.tenantId, from),
    scoreFacts(d, who.tenantId, from, tz).then(
      ({ leads }) => ({ leads, error: "" }),
      (err) => ({ leads: [], error: publicReason(err, "home") }),
    ),
    extrasIn(d, who.tenantId, from, until, who.settings).catch(() => null),
    // Who is working right now: for the owner and managers only, and only when the period is still running.
    can(who.role, "week.team") && period.current ? teamNow(d, who.tenantId, who.settings) : Promise.resolve(null),
  ]);
  const { leads, error: boardError } = boards;
  const w = weightsOf(who.settings.points);
  // an owner account, and anyone the owner switched off the team board, is not on the leaderboard
  const off = offBoardIds(people, who.settings);
  const board = standings(onBoard(scoreboard(people, clicks, leads, shiftRows.filter((s) => s.startedAt < until), from, end, 0, until, tz), off), w, extras ?? undefined);
  const top = Math.max(1, ...board.map((r) => r.points));
  const medal = (rank: number) => (rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : "");
  const open = one(sp.who);
  const openId = open && board.some((r) => r.userId === open) ? open : null;
  const toggle = (id: string) => {
    const q = new URLSearchParams();
    for (const k of ["p", "from", "to", "at"]) if (one(sp[k])) q.set(k, one(sp[k])!);
    if (openId !== id) q.set("who", id);
    const t = q.toString();
    return `/leaderboard${t ? `?${t}` : ""}`;
  };

  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight sm:text-[1.75rem]">Leaderboard</h1>
      <p className="mt-1 max-w-2xl text-sm text-muted">
        {period.label}: {period.fromDay === period.toDay ? period.fromDay : `${period.fromDay} to ${period.toDay}`}. Replies, meetings and clients weigh most; sends, follow-ups, fixed drafts, days that met the send goal and the work done on Peek add to them. Hours on the clock earn no points. Press a name to see how its points add up.
      </p>
      <PeriodPicker period={period} steps={steps} base="/leaderboard" />

      {boardError ? <p className="mt-4 rounded-lg bg-panel p-3 text-sm text-muted">{boardError}</p> : null}
      {extras ? null : <p className="mt-4 rounded-lg bg-panel p-3 text-sm text-muted">Follow-ups, fixed drafts, goal days and Did could not be read just now, so they show as 0. Reload in a moment.</p>}

      {teamRows ? <TeamNow rows={onBoard(teamRows, off)} /> : null}

      {board.length ? (
        <>
          <div className="mt-6 grid gap-3 sm:grid-cols-3">
            {board.slice(0, 3).map((r) => (
              <div key={r.userId} className={`rounded-xl border bg-panel p-4 ${r.userId === who.userId ? "border-accent" : "border-line"}`}>
                <p className="text-sm text-muted">
                  {medal(r.rank)} #{r.rank}
                  {r.userId === who.userId ? " · you" : ""}
                </p>
                <p className="mt-1 truncate text-lg font-semibold">{r.name}</p>
                <p className="text-3xl font-semibold tabular-nums">
                  {r.points} <span className="text-sm font-normal text-muted">points</span>
                </p>
              </div>
            ))}
          </div>

          <div className="mt-6 overflow-x-auto">
            <table className="w-full min-w-[46rem] text-sm tabular-nums">
              <thead>
                <tr className="text-left text-xs text-muted">
                  <th className="w-10 py-2 font-normal">#</th>
                  <th className="py-2 font-normal">Person</th>
                  <th className="py-2 font-normal">Points</th>
                  <th className="py-2 text-right font-normal">Sent</th>
                  <th className="py-2 text-right font-normal" title="Follow-ups marked sent">Follow-ups</th>
                  <th className="py-2 text-right font-normal" title="Agent drafts this person rewrote, once per lead">Fixed</th>
                  <th className="py-2 text-right font-normal" title="Days that met the daily send goal: emails + WhatsApp">Goal days</th>
                  <th className="py-2 text-right font-normal">Replies</th>
                  <th className="py-2 text-right font-normal">Meetings</th>
                  <th className="py-2 text-right font-normal">Clients</th>
                  <th className="py-2 text-right font-normal" title="Things done on Peek in this period (This week's Did)">Did</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {board.map((r) => (
                  <Fragment key={r.userId}>
                    <tr className={r.userId === who.userId ? "bg-panel font-semibold" : ""}>
                      <td className="py-2">{r.rank}</td>
                      <td className="py-2">
                        <Link href={toggle(r.userId)} scroll={false} aria-expanded={openId === r.userId} className="inline-flex min-h-11 items-center gap-1 text-accent-ink hover:underline" data-points-open>
                          {r.name} <span aria-hidden>{openId === r.userId ? "▴" : "▾"}</span>
                        </Link>
                        {r.userId === who.userId ? <span className="ml-1 text-xs font-normal text-muted">you</span> : null}
                      </td>
                      <td className="w-40 py-2">
                        <div className="flex items-center gap-2" title={`${r.points} points`}>
                          <div className="h-2 rounded-r bg-accent" style={{ width: `${Math.max(2, (Math.max(0, r.points) / top) * 100)}%` }} />
                          <span>{r.points}</span>
                        </div>
                      </td>
                      <td className="py-2 text-right whitespace-nowrap">{sendsLabel(r)}</td>
                      <td className="py-2 text-right">{r.extra.followUps}</td>
                      <td className="py-2 text-right">{r.extra.fixed}</td>
                      <td className="py-2 text-right whitespace-nowrap">{r.extra.goalDays.email + r.extra.goalDays.whatsapp}</td>
                      <td className="py-2 text-right">{r.replies}</td>
                      <td className="py-2 text-right">{r.meetings}</td>
                      <td className="py-2 text-right">{r.clients}</td>
                      <td className="py-2 text-right">{r.extra.did}</td>
                    </tr>
                    {openId === r.userId ? (
                      <tr>
                        <td colSpan={11} className="pb-4">
                          <Breakdown r={r} w={w} />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <p className="mt-6 rounded-xl bg-panel p-4 text-sm text-muted">Nobody on the team yet. The owner adds people in Settings.</p>
      )}

      <HowPoints w={w} />
    </div>
  );
}

/** One person's points, part by part, under their row. */
function Breakdown({ r, w }: { r: Standing; w: Weights }) {
  const lines = pointsLines(r, w, r.extra);
  return (
    <section data-points-breakdown aria-label={`How ${r.name}'s points add up`} className="mt-1 rounded-xl border border-line bg-panel p-3 text-sm">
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
function HowPoints({ w }: { w: Weights }) {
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
        <li>{w.didPer > 0 ? `1 for every ${w.didPer} things you did on Peek (the Did count on This week).` : "Things done on Peek earn nothing."}</li>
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
function TeamNow({ rows }: { rows: NowRow[] }) {
  return (
    <section className="mt-6 rounded-xl border border-line bg-panel p-4">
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
