import { EmptyNote } from "@/app/_ui/empty-note";
import { pageMe } from "@/lib/page-me";
import { publicReason } from "@/lib/errors";
import { db } from "@/lib/db";
import Link from "next/link";
import { Fragment } from "react";
import { scoreFacts } from "@/lib/lead-queue";
import { can } from "@/lib/roles";
import GoalsNudge from "../goals-nudge";
import { takenCounts } from "@/lib/claims";
import { agentDraftsFixedSince } from "@/lib/draft-edits";
import { followUpsIn } from "@/lib/follow-up";
import { longOpenShifts } from "@/lib/open-clock";
import { scoreboard, weekRows } from "@/lib/scoreboard";
import { projectName, projectsOf, type Project } from "@/lib/projects";
import { hhmm, minutesByProject, type ProjectShift } from "@/lib/timesheet";
import { startDayOf, weekStart, WEEKDAYS } from "@/lib/week";
import { periodLinks, periodOf, weeksIn, workingDaysIn } from "@/lib/periods";
import { approvedIn, firstDataDay } from "@/lib/periods-db";
import { extrasIn } from "@/lib/leaderboard-db";
import { standings, weightsOf } from "@/lib/leaderboard";
import { teamNow } from "@/lib/shift-notes";
import { Breakdown, HowPoints, TeamNow } from "./board-parts";
import PeriodPicker from "./period-picker";
import { displayName } from "@/lib/display-name";
import { goalsOf, periodGoal, weeklyGoalsOf } from "@/lib/send-goals";
import { offBoardIds, onBoard } from "@/lib/team-board";
import { activityOf } from "@/lib/person-activity";
import PersonActivity from "./person-activity";
import { pageTitle, panel } from "@/lib/ui-classes";

export const metadata = { title: "Leaderboard · Productive Peek" };

export default async function WeekPage(props: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const who = await pageMe();
  const d = await db();
  const sp = await props.searchParams;
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const now = new Date();
  const startDay = startDayOf(who.settings);
  const tz = who.settings.timezone;
  // every period from one function, in the company's zone; the address carries the choice
  const period = periodOf({ p: one(sp.p), from: one(sp.from), to: one(sp.to), at: one(sp.at) }, now, who.settings);
  // the filter row's arrows: the same kind of period one step back, and on until the current one
  const steps = periodLinks(period, now, tz);
  const { from, until } = period;
  const end = until < now ? until : now;
  const thisWeek = weekStart(now, startDay, tz);
  const weeks = weeksIn(period, startDay).filter((w) => w <= thisWeek);
  const step = who.settings.updates?.rounding ?? 0;
  // The team's rows and the board's leads and tasks (Peek's own) at once.
  // one wave: the follow-ups and the drafts fixed are asked with the rest, not after them
  const [{ people, clicks, shiftRows: shiftsFrom }, boards, projectList, followUps, fixed, taken, longOpen, dataFrom, approved, activityAll, extras, teamRows] = await Promise.all([
    weekRows(d, who.tenantId, from),
    scoreFacts(d, who.tenantId, from, tz).then(
      ({ leads }) => ({ leads, error: "" }),
      (err) => ({ leads: [], error: publicReason(err, "week") }),
    ),
    projectsOf(d, who.tenantId),
    // each follow-up marked sent, by channel (the Clock's day counts use the same rows), and only a person's rewrite of
    // an agent's draft. Both by user id, so someone named like the owner is never left off
    followUpsIn(d, who.tenantId, from, until),
    agentDraftsFixedSince(d, who.tenantId, from, until),
    // leads each person holds now (the "taken" column): taken, not yet sent or given back
    takenCounts(d, who.tenantId),
    // a clock left running over 14 hours
    longOpenShifts(d, who.tenantId),
    firstDataDay(d, who.tenantId, tz),
    approvedIn(d, who.tenantId, weeks),
    // what each person did (the drop-down under a name): the team view reads everyone, a member only themself
    activityOf(d, who.tenantId, can(who.role, "week.team") ? null : [who.userId], from, until, tz).catch(() => null),
    // what the points count beside the sends and answers
    extrasIn(d, who.tenantId, from, until, who.settings).catch(() => null),
    // who is working right now: for the owner and managers only, and only while the period is running
    can(who.role, "week.team") && period.current ? teamNow(d, who.tenantId, who.settings) : Promise.resolve(null),
  ]);
  const shiftRows = shiftsFrom.filter((s) => s.startedAt < until);
  const myName = displayName(who.name, who.email);
  // an owner account, and anyone the owner switched off, is on none of these lists and in
  // no total, so the totals equal the people shown
  const off = offBoardIds(people, who.settings);
  const team = can(who.role, "week.team");
  // the Drafts fixed and Follow-ups lines by user id: everyone on the board (team view), else oneself
  const nameOf = new Map(people.map((p) => [p.id, displayName(p.name ?? "", p.email ?? "")]));
  const perPerson = (m: Map<string, number>): [string, number][] =>
    team
      ? [...m.entries()].filter(([id]) => !off.has(id) && nameOf.has(id)).map(([id, n]) => [nameOf.get(id)!, n] as [string, number]).sort((a, b) => b[1] - a[1])
      : off.has(who.userId) ? [] : [[myName, m.get(who.userId) ?? 0]];
  const followShown = perPerson(new Map([...followUps].map(([id, c]) => [id, c.email + c.whatsapp])));
  const followTotal = followShown.reduce((t, [, n]) => t + n, 0);
  // drafts fixed this week: a person's edit of an agent's email or WhatsApp draft, once per lead
  const fixedShown = perPerson(fixed);
  const fixedTotal = fixedShown.reduce((t, [, n]) => t + n, 0);
  const { leads, error: boardError } = boards;
  const all = onBoard(scoreboard(people, clicks, leads, shiftRows, from, end, step, until, tz), off);
  // everyone is on the board with their points; a person's own columns (taken, goals, hours, the list of what they did, the
  // statement) and the totals stay with the rows this viewer may see
  const rows = team ? all : all.filter((r) => r.userId === who.userId);
  const may = new Set(rows.map((r) => r.userId));
  const w = weightsOf(who.settings.points);
  const board = standings(all, w, extras ?? undefined);
  const top = Math.max(1, ...board.map((r) => r.points));
  const medal = (rank: number) => (rank === 1 ? "🥇" : rank === 2 ? "🥈" : rank === 3 ? "🥉" : "");
  const pts = one(sp.points);
  const pointsId = pts && board.some((r) => r.userId === pts) ? pts : null;
  // what each person did in the period (the drop-down under a name, ?who=<id>): the people shown, and for the owner
  // also those on no board (the owner's own account, anyone switched off), whose actions are in no total
  const offShown = who.role === "owner" ? people.filter((p) => off.has(p.id)).map((p) => ({ userId: p.id, name: displayName(p.name ?? "", p.email ?? ""), role: p.role })) : [];
  const shownIds = new Set([...rows.map((r) => r.userId), ...offShown.map((p) => p.userId)]);
  const activity = activityAll ? new Map([...activityAll].filter(([id]) => shownIds.has(id))) : null;
  const open = one(sp.who);
  const openId = open && activity?.has(open) ? open : null;
  // the same address with the drop-down for this person open, or closed when it is open already
  const toggle = (id: string) => {
    const q = new URLSearchParams();
    for (const k of ["p", "from", "to", "at"]) if (one(sp[k])) q.set(k, one(sp[k])!);
    if (openId !== id) q.set("who", id);
    const t = q.toString();
    return `/week${t ? `?${t}` : ""}`;
  };
  // a goal cell opens that person's sends of the channel in this period (their Taken page, filtered)
  const sendsOf = (id: string, channel: "Email" | "WhatsApp") => {
    const q = new URLSearchParams({ show: "sent", channel });
    for (const k of ["p", "from", "to", "at"]) if (one(sp[k])) q.set(k, one(sp[k])!);
    return `/week/taken/${id}?${q}`;
  };
  const togglePoints = (id: string) => {
    const q = new URLSearchParams();
    for (const k of ["p", "from", "to", "at"]) if (one(sp[k])) q.set(k, one(sp[k])!);
    if (pointsId !== id) q.set("points", id);
    const t = q.toString();
    return `/week${t ? `?${t}` : ""}`;
  };
  const keyResults = who.settings.keyResults ?? {};
  // the week's key results measure one week only
  const kr = period.key === "week" ? keyResults : {};
  // the daily send goals times the working days so far this week: what each person's sends are measured against
  const goals = goalsOf(who.settings);
  const days = workingDaysIn(period, now, tz);
  // on a week, the owner's weekly goal when one is set (Settings → Rates); else the daily goal × the working days so far
  const weekly = weeklyGoalsOf(who.settings);
  const isWeek = period.key === "week";
  // a person's own goals where the owner set them (Settings → Rates), else the company's
  const goalOf = (c: "email" | "whatsapp", userId?: string) => periodGoal(goalsOf(who.settings, userId)[c], weeklyGoalsOf(who.settings, userId)[c], isWeek, days);
  const teamGoal = (c: "email" | "whatsapp") => rows.reduce((t, r) => t + goalOf(c, r.userId), 0);
  const goalWords = (c: "email" | "whatsapp") => (isWeek && weekly[c] !== null ? `${weekly[c]} a week` : `${goals[c]} a day`);
  const goalTitle = (c: "email" | "whatsapp") => (isWeek && weekly[c] !== null ? `the weekly goal of ${weekly[c]}` : `${goals[c]} a day times ${days} working day${days === 1 ? "" : "s"} so far`);
  // the totals add the rows shown (oneself without the team view), the same people the goals count
  // one rule with the Clock: a day's sends are first messages and follow-ups
  const emailsOf = (r: { userId: string; sent: number }) => r.sent + (followUps.get(r.userId)?.email ?? 0);
  const whatsappOf = (r: { userId: string; whatsapp?: number }) => (r.whatsapp ?? 0) + (followUps.get(r.userId)?.whatsapp ?? 0);
  const total = (k: "sent" | "whatsapp" | "replies" | "meetings") => rows.reduce((t, r) => t + (k === "sent" ? emailsOf(r) : k === "whatsapp" ? whatsappOf(r) : (r[k] ?? 0)), 0);
  const wa = total("whatsapp");
  // emails and WhatsApp apart, each against its own goal. Emails: the week's key result (Settings), else the
  // daily goal times the working days so far for the people shown; WhatsApp: its daily goal the same way.
  const tiles: { label: string; value: number; target?: number; note?: string }[] = [
    // the week's key results are the team's: shown against the team's totals only
    { label: "Emails sent", value: total("sent"), target: (team && kr.sent) || teamGoal("email") || undefined, note: team && kr.sent ? "the week's goal" : `${goalWords("email")}${team ? " each" : ""}${isWeek && weekly.email !== null ? "" : ", so far"}` },
    { label: "WhatsApp sent", value: wa, target: teamGoal("whatsapp") || undefined, note: `${goalWords("whatsapp")}${team ? " each" : ""}${isWeek && weekly.whatsapp !== null ? "" : ", so far"}` },
    { label: "Replies", value: total("replies"), target: team ? kr.replies : undefined },
    { label: "Meetings", value: total("meetings"), target: team ? kr.meetings : undefined },
  ];
  return (
    <div>
      <h1 className={pageTitle}>Leaderboard</h1>
      <p className="mt-1 text-sm text-muted">{period.label}: {period.key === "week" ? `since ${WEEKDAYS[startDay]} ${period.fromDay}.` : period.fromDay === period.toDay ? `${period.fromDay}.` : `${period.fromDay} to ${period.toDay}.`}{step ? ` Hours are rounded to ${step} minutes per shift.` : ""} A reply or meeting counts for the person who sent that lead. Any answer counts as a reply, including &ldquo;not interested&rdquo;. Press a name to see how its points add up; hours on the clock earn none.</p>
      <PeriodPicker period={period} steps={steps} />
      {dataFrom && period.fromDay < dataFrom ? <p data-data-from className="mt-2 text-sm text-muted">Peek&apos;s data starts on {dataFrom}, so this period shows only what came after it.</p> : null}
      <GoalsNudge role={who.role} keyResults={keyResults} className="mt-4" />
      {boardError ? <EmptyNote pad="p-3" round="rounded-lg" className="mt-4">{boardError}</EmptyNote> : null}
      <div className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
        {tiles.map((t) => (
          <div key={t.label} className={`${panel} p-4`}>
            <p className="text-xs text-muted">{t.label}</p>
            <p className="flex flex-wrap items-baseline gap-x-1.5 text-2xl font-semibold tabular-nums lg:text-3xl">
              <span>{t.value}</span>
              {t.target ? <span className="whitespace-nowrap text-base font-normal text-muted">/ {t.target}</span> : null}
            </p>
            {t.note ? <p className="text-xs text-muted">{t.note}</p> : null}
          </div>
        ))}
      </div>
      <p data-follow-ups className="mt-3 text-sm">
        <span className="text-muted">Follow-ups sent: </span>
        <span className="font-semibold tabular-nums">{followTotal}</span>
        {followShown.length > 1 || (followShown.length === 1 && can(who.role, "week.team")) ? (
          <span className="text-muted"> · {followShown.map(([n, c]) => `${n} ${c}`).join(" · ")}</span>
        ) : null}
        <span className="text-muted"> (a later note to a lead already sent; counted in the emails and WhatsApp above, as on the Clock)</span>
      </p>
      <p data-drafts-fixed className="mt-1 text-sm">
        <span className="text-muted">Drafts fixed: </span>
        <span className="font-semibold tabular-nums">{fixedTotal}</span>
        {can(who.role, "week.team") && fixedShown.length ? <span className="text-muted"> · {fixedShown.map(([n, c]) => `${n} ${c}`).join(" · ")}</span> : null}
        <span className="text-muted"> (an agent&apos;s email or WhatsApp draft a person rewrote: what the agents learn from)</span>
      </p>
      {extras ? null : <EmptyNote pad="p-3" round="rounded-lg" className="mt-4">Follow-ups, fixed drafts, goal days and Did could not be read just now, so their points show as 0. Reload in a moment.</EmptyNote>}
      {teamRows ? <TeamNow rows={onBoard(teamRows, off)} /> : null}
      {board.length ? (
        <div className="mt-6 grid gap-3 sm:grid-cols-3" data-top-three>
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
      ) : (
        <EmptyNote className="mt-6">Nobody on the team yet. The owner adds people in Settings.</EmptyNote>
      )}
      <div className="relative mt-6 overflow-x-auto">
      <table className="w-full min-w-[76rem] text-sm tabular-nums [&_td]:px-2 [&_th]:px-2">
        <thead>
          <tr className="text-left text-xs text-muted">
            <th className="w-8 py-2 font-normal">#</th>
            <th className="py-2 font-normal">Person</th>
            <th className="py-2 font-normal">Points</th>
            <th className="py-2 text-right font-normal" title="Follow-ups marked sent">Follow-ups</th>
            <th className="py-2 text-right font-normal" title={`Emails sent, follow-ups included, against ${goalTitle("email")}`}>
              Emails / limit
            </th>
            <th className="py-2 text-right font-normal" title={`WhatsApp messages sent, follow-ups included, against ${goalTitle("whatsapp")}`}>
              WhatsApp / limit
            </th>
            <th className="py-2 text-right font-normal" title="Days the daily send limit was reached: emails + WhatsApp">Limit days</th>
            <th className="py-2 text-right font-normal" title="Agent drafts this person rewrote, once per lead">Fixed</th>
            <th className="py-2 text-right font-normal">Replies</th>
            <th className="py-2 text-right font-normal">Meetings</th>
            <th className="py-2 text-right font-normal">Clients</th>
            <th className="py-2 text-right font-normal" title="Things done on Peek in this period: press the number to see them below the row">Did</th>
            <th className="py-2 text-right font-normal" title="Leads this person has taken and not yet sent or given back, right now">{period.current && period.weekStart ? "Taken" : "Taken now"}</th>
            <th className="py-2 text-right font-normal">Clocked</th>
            <th className="py-2 font-normal"><span className="sr-only">Statement</span></th>
          </tr>
        </thead>
        <tbody className="divide-y divide-line">
          {board.map((r) => {
            const own = may.has(r.userId); // a person's own columns show only where this viewer may see them
            const none = <span className="text-muted">–</span>;
            return (
            <Fragment key={r.userId}>
            <tr className={r.userId === who.userId ? "bg-panel font-semibold" : ""}>
              <td className="py-2">{r.rank}</td>
              <td className="py-2">
                <Link href={togglePoints(r.userId)} scroll={false} aria-expanded={pointsId === r.userId} className="inline-flex min-h-11 items-center gap-1 text-accent-ink hover:underline" data-points-open>
                  {r.name} <span aria-hidden>{pointsId === r.userId ? "▴" : "▾"}</span>
                </Link>
                {r.userId === who.userId ? <span className="ml-1 text-xs font-normal text-muted">you</span> : <span className="ml-1 text-xs font-normal text-muted">{own ? r.role : ""}</span>}
                {own && longOpen.get(r.userId) ? (
                  <Link data-long-open href={`/week/statement/${r.userId}?week=${weekStart(longOpen.get(r.userId)!.startedAt, startDay, tz)}`} className="block text-xs font-medium text-bad hover:underline">
                    Clock open {longOpen.get(r.userId)!.hours} hours: close it before approving
                  </Link>
                ) : null}
              </td>
              <td className="w-36 py-2">
                <div className="flex items-center gap-2" title={`${r.points} points`}>
                  {/* the bar in its own box, so the most points never push the number into the next column */}
                  <div className="min-w-0 flex-1">
                    <div className="h-2 rounded-r bg-accent" style={{ width: `${Math.max(2, (Math.max(0, r.points) / top) * 100)}%` }} />
                  </div>
                  <span className="shrink-0 font-semibold">{r.points}</span>
                </div>
              </td>
              <td className="py-2 text-right">{r.extra.followUps}</td>
              <td data-emails className="py-2 text-right whitespace-nowrap">
                {own ? (
                  <Link href={sendsOf(r.userId, "Email")} className="inline-flex min-h-11 items-center justify-end gap-1 text-accent-ink hover:underline" aria-label={`${emailsOf(r)} emails by ${r.name} against a goal of ${goalOf("email", r.userId)}: see the emails sent`}>
                    {emailsOf(r)} <span className="text-muted">/ {goalOf("email", r.userId)}</span>
                  </Link>
                ) : (
                  none
                )}
              </td>
              <td data-whatsapp className="py-2 text-right whitespace-nowrap">
                {own ? (
                  <Link href={sendsOf(r.userId, "WhatsApp")} className="inline-flex min-h-11 items-center justify-end gap-1 text-accent-ink hover:underline" aria-label={`${whatsappOf(r)} WhatsApp messages by ${r.name} against a goal of ${goalOf("whatsapp", r.userId)}: see the messages sent`}>
                    {whatsappOf(r)} <span className="text-muted">/ {goalOf("whatsapp", r.userId)}</span>
                  </Link>
                ) : (
                  none
                )}
              </td>
              <td className="py-2 text-right whitespace-nowrap">{r.extra.goalDays.email + r.extra.goalDays.whatsapp}</td>
              <td className="py-2 text-right">{r.extra.fixed}</td>
              <td className="py-2 text-right">{r.replies}</td>
              <td className="py-2 text-right">{r.meetings}</td>
              <td className="py-2 text-right">{r.clients}</td>
              <td data-did className="py-2 text-right">
                {own ? <DidLink n={activity?.get(r.userId)?.length} open={openId === r.userId} href={toggle(r.userId)} name={r.name} /> : r.extra.did}
              </td>
              <td data-taken className="py-2 text-right">
                {!own ? none : taken.get(r.userId) ? (
                  <Link href={`/week/taken/${r.userId}`} className="inline-flex min-h-11 items-center justify-end text-accent-ink hover:underline" aria-label={`${taken.get(r.userId)} leads taken by ${r.name}: see the list`}>
                    {taken.get(r.userId)}
                  </Link>
                ) : (
                  0
                )}
              </td>
              <td className="py-2 text-right">{own ? hhmm(r.minutes) : none}</td>
              <td className="py-2 pl-3 text-right">
                {own && period.weekStart ? (
                  <Link href={`/week/statement/${r.userId}?week=${period.weekStart}`} className="inline-flex min-h-11 items-center text-sm text-accent-ink hover:underline">
                    {approved.has(`${r.userId}:${period.weekStart}`) ? "Statement (approved)" : "Statement"}
                  </Link>
                ) : null}
              </td>
            </tr>
            {pointsId === r.userId ? (
              <tr>
                <td colSpan={15} className="pb-4">
                  <Breakdown r={r} w={w} />
                </td>
              </tr>
            ) : null}
            {own && openId === r.userId ? (
              <tr>
                <td colSpan={15} className="pb-4">
                  <PersonActivity name={r.name} events={activity!.get(r.userId)!} tz={tz} />
                </td>
              </tr>
            ) : null}
            </Fragment>
            );
          })}
        </tbody>
      </table>
      </div>
      {offShown.length ? (
        <div data-off-board className="mt-3 text-sm">
          <p className="text-muted">
            On no team board (their actions are in no total):{" "}
            {offShown.map((p, i) => (
              <span key={p.userId}>
                {i ? " · " : ""}
                {p.name} <span className="text-xs">{p.role}</span> <DidLink n={activity?.get(p.userId)?.length} open={openId === p.userId} href={toggle(p.userId)} name={p.name} />
              </span>
            ))}
          </p>
          {offShown.map((p) => (openId === p.userId ? <PersonActivity key={p.userId} name={p.name} events={activity!.get(p.userId)!} tz={tz} /> : null))}
        </div>
      ) : null}
      {activity ? null : <p className="mt-3 text-sm text-muted">What each person did could not be read just now. Reload the page in a moment.</p>}
      <p className="mt-3 text-xs text-muted">
        Did: what each person did on Peek in this period (clock, leads, samples, files, approvals, Settings); press the number to open it under the row.
        Taken: the leads each person holds now (taken in Send next or the WhatsApp pack, not yet sent or given back); click the number for the list.
        Limits: each person&apos;s daily send limit (Settings → Rates; {goals.email} emails and {goals.whatsapp} WhatsApp messages where none is set),
        times the {days} working day{days === 1 ? "" : "s"} so far in this period; on a week, a weekly limit where one is set
        . A reply, meeting or client counts in the period it was first reached.
      </p>

      {!period.weekStart && weeks.length ? <WeekStatements weeks={weeks} rows={rows} approved={approved} /> : null}
      <HoursByProject rows={rows} shiftRows={shiftRows} projectList={projectList} end={end} />
      <HowPoints w={w} />
    </div>
  );
}

/** The count of what a person did; pressing it opens (or closes) their list under the row, on this page. */
function DidLink({ n, open, href, name }: { n: number | undefined; open: boolean; href: string; name: string }) {
  if (n === undefined) return <span className="text-muted">–</span>;
  return (
    <Link href={href} scroll={false} aria-expanded={open} className="inline-flex min-h-11 items-center justify-end gap-1 text-accent-ink hover:underline" aria-label={`${n} things ${name} did in this period: ${open ? "close" : "open"} the list`}>
      {n} <span aria-hidden>{open ? "▴" : "▾"}</span>
    </Link>
  );
}

/** A longer period's statements, week by week. An approved one keeps the figures it was approved with; this only links it. */
function WeekStatements({ weeks, rows, approved }: { weeks: string[]; rows: { userId: string; name: string }[]; approved: Set<string> }) {
  return (
    <section data-week-statements className="mt-8">
      <h2 className="text-lg font-semibold">Statements by week</h2>
      <p className="mt-1 text-sm text-muted">Pay is approved week by week. An approved statement keeps the figures it was approved with.</p>
      <ul className="mt-2 divide-y divide-line rounded-xl border border-line text-sm">
        {[...weeks].reverse().map((w) => {
          const done = rows.filter((r) => approved.has(`${r.userId}:${w}`)).length;
          return (
            <li key={w}>
              <details>
                <summary className="flex min-h-11 cursor-pointer items-center justify-between gap-3 px-3">
                  <span>Week of {w}</span>
                  <span className="text-xs text-muted tabular-nums">{done} of {rows.length} approved</span>
                </summary>
                <ul className="space-y-1 px-3 pb-2">
                  {rows.map((r) => (
                    <li key={r.userId}>
                      <Link href={`/week/statement/${r.userId}?week=${w}`} className="inline-flex min-h-11 items-center text-accent-ink hover:underline">
                        {r.name}: {approved.has(`${r.userId}:${w}`) ? "approved" : "draft"}
                      </Link>
                    </li>
                  ))}
                </ul>
              </details>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** Hours per project per person in the period (each person sees their own row; owner and managers see everyone's). */
function HoursByProject({ rows, shiftRows, projectList, end }: { rows: { userId: string; name: string }[]; shiftRows: (ProjectShift & { userId: string })[]; projectList: Project[]; end: Date }) {
  const per = new Map(rows.map((r) => [r.userId, minutesByProject(shiftRows.filter((s) => s.userId === r.userId), end)]));
  // Columns: every project anyone shown worked on this week, most hours first.
  const totals = new Map<string | null, number>();
  for (const m of per.values()) for (const [id, min] of m) totals.set(id, (totals.get(id) ?? 0) + min);
  const columns = [...totals].sort((a, b) => b[1] - a[1]).map(([id]) => id);
  if (!columns.length) return null;
  return (
    <section className="mt-10">
      <h2 className="text-lg font-semibold">Hours by project</h2>
      <div className="mt-2 overflow-x-auto">
        <table className="w-full text-sm tabular-nums">
          <thead>
            <tr className="text-left text-xs text-muted">
              <th className="py-2 font-normal">Person</th>
              {columns.map((id) => (
                <th key={id ?? "general"} className="py-2 text-right font-normal">
                  {projectName(projectList, id)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {rows.map((r) => (
              <tr key={r.userId}>
                <td className="py-2">{r.name}</td>
                {columns.map((id) => (
                  <td key={id ?? "general"} className="py-2 text-right">
                    {per.get(r.userId)?.get(id) ? hhmm(per.get(r.userId)!.get(id)!) : <span className="text-muted">–</span>}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
