// This week's report as a PDF: the chosen period's totals and per-person rows, counted as the page counts them, then
// the same day by day. The same people as the page: the team view shows everyone on the team board, a member only
// themself; an owner account and anyone switched off the board are in no row and no total.
import { and, eq, gte, lt } from "drizzle-orm";
import type { Db } from "./db";
import { leadFollowUps } from "./db/schema";
import { agentDraftsFixedSince } from "./draft-edits";
import { scoreFacts } from "./lead-queue";
import { addDay, dayOfWeek, dayStartOf, periodOf, type Period } from "./periods";
import { pdfOf, wrap, type PdfLine } from "./pdf-text";
import type { Me } from "./principal";
import { can } from "./roles";
import { scoreboard, weekRows, type PersonWeek } from "./scoreboard";
import { dayIn } from "./send-goals";
import { offBoardIds, onBoard } from "./team-board";
import { hhmm } from "./timesheet";
import { WEEKDAYS } from "./week";

export type ReportRow = { userId: string; name: string; role: string; emails: number; whatsapp: number; replies: number; meetings: number; clients: number; minutes: number };
export type WeekReport = {
  period: Period;
  rows: ReportRow[];
  total: Omit<ReportRow, "userId" | "name" | "role">;
  followUps: number;
  draftsFixed: number;
  days: { day: string; total: ReportRow; rows: ReportRow[] }[];
};

type Who = Pick<Me, "tenantId" | "userId" | "role" | "settings">;

const ZERO = { emails: 0, whatsapp: 0, replies: 0, meetings: 0, clients: 0, minutes: 0 };
const add = (rows: Omit<ReportRow, "userId" | "name" | "role">[]) =>
  rows.reduce((t, r) => ({ emails: t.emails + r.emails, whatsapp: t.whatsapp + r.whatsapp, replies: t.replies + r.replies, meetings: t.meetings + r.meetings, clients: t.clients + r.clients, minutes: t.minutes + r.minutes }), { ...ZERO });

/** The report's figures for the period in the address (`p`, `from`, `to`, `at`, as on This week). */
export async function weekReport(d: Db, who: Who, q: { p?: string; from?: string; to?: string; at?: string }, now = new Date()): Promise<WeekReport> {
  const tz = who.settings.timezone;
  const period = periodOf(q, now, who.settings);
  const { from, until } = period;
  const step = who.settings.updates?.rounding ?? 0;
  const [{ people, clicks, shiftRows: shiftsFrom }, { leads }, follows, fixed] = await Promise.all([
    weekRows(d, who.tenantId, from),
    scoreFacts(d, who.tenantId, from, tz),
    // each follow-up in the period, kept with its day (counted in the emails and WhatsApp, as on the page)
    d
      .select({ by: leadFollowUps.byUser, channel: leadFollowUps.channel, at: leadFollowUps.sentAt })
      .from(leadFollowUps)
      .where(and(eq(leadFollowUps.tenantId, who.tenantId), gte(leadFollowUps.sentAt, from), lt(leadFollowUps.sentAt, until))),
    agentDraftsFixedSince(d, who.tenantId, from, until),
  ]);
  const shiftRows = shiftsFrom.filter((s) => s.startedAt < until);
  const off = offBoardIds(people, who.settings);
  const team = can(who.role, "week.team");
  const shown = (rows: PersonWeek[]) => onBoard(rows, off).filter((r) => team || r.userId === who.userId);
  const followOn = (userId: string, day: string | null) => {
    const c = { email: 0, whatsapp: 0 };
    for (const f of follows) if (f.by === userId && (!day || dayIn(new Date(f.at), tz) === day)) c[f.channel === "email" ? "email" : "whatsapp"]++;
    return c;
  };
  const toRow = (r: PersonWeek, day: string | null): ReportRow => {
    const f = followOn(r.userId, day);
    return { userId: r.userId, name: r.name, role: r.role, emails: r.sent + f.email, whatsapp: (r.whatsapp ?? 0) + f.whatsapp, replies: r.replies, meetings: r.meetings, clients: r.clients, minutes: r.minutes };
  };
  const end = (u: Date) => (u < now ? u : now);

  const rows = shown(scoreboard(people, clicks, leads, shiftRows, from, end(until), step, until, tz)).map((r) => toRow(r, null));
  const ids = new Set(rows.map((r) => r.userId));
  const days: WeekReport["days"] = [];
  const lastDay = dayIn(end(until), tz) < period.toDay ? dayIn(end(until), tz) : period.toDay;
  for (let day = period.fromDay; day <= lastDay; day = addDay(day, 1)) {
    const f = dayStartOf(day, tz);
    const u = dayStartOf(addDay(day, 1), tz);
    const dayRows = shown(scoreboard(people, clicks, leads, shiftRows, f, end(until), step, u, tz)).map((r) => toRow(r, day));
    days.push({ day, total: { userId: "", name: "Total", role: "", ...add(dayRows) }, rows: dayRows });
  }
  const mine = (m: Map<string, number>) => [...m].filter(([id]) => ids.has(id)).reduce((t, [, n]) => t + Number(n), 0);
  const followUps = follows.filter((x) => x.by && ids.has(x.by)).length;
  return { period, rows, total: add(rows), followUps, draftsFixed: mine(fixed), days };
}

const COLS = ["Emails", "WhatsApp", "Replies", "Meetings", "Clients", "Clocked"];
const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1)}…` : s).padEnd(n);
const cells = (r: Omit<ReportRow, "userId" | "name" | "role">) => [r.emails, r.whatsapp, r.replies, r.meetings, r.clients].map((n) => String(n).padStart(9)).join("") + hhmm(r.minutes).padStart(10);
const head = (first: string) => `${first.padEnd(24)}${COLS.slice(0, 5).map((c) => c.padStart(9)).join("")}${COLS[5].padStart(10)}`;

/** The report as a PDF file. */
export function weekReportPdf(r: WeekReport, company: string, madeAt: string): Uint8Array {
  const p = r.period;
  const span = p.fromDay === p.toDay ? p.fromDay : `${p.fromDay} to ${p.toDay}`;
  const L: PdfLine[] = [
    { text: `${company}: Daily report`, bold: true, size: 16 },
    { text: span, size: 11, gap: 2 },
    ...wrap(`Made ${madeAt}. Emails and WhatsApp include follow-ups. A reply or meeting counts for the person who sent that lead, in the period it was first reached. Any answer counts as a reply.`, 8).map((t) => ({ text: t, size: 8, muted: true })),
    { text: "Totals", bold: true, size: 12, gap: 10 },
    { text: head(""), mono: true, bold: true, size: 9, gap: 2 },
    { text: `${"Total".padEnd(24)}${cells(r.total)}`, mono: true, size: 9 },
    { text: `Follow-ups sent: ${r.followUps}    Drafts fixed: ${r.draftsFixed}`, size: 9, gap: 4 },
    { text: "By person", bold: true, size: 12, gap: 10 },
    { text: head("Person"), mono: true, bold: true, size: 9, gap: 2 },
    ...(r.rows.length ? r.rows.map((x) => ({ text: `${cut(`${x.name} (${x.role})`, 24)}${cells(x)}`, mono: true, size: 9 })) : [{ text: "No one on the team board.", size: 9, muted: true }]),
    { text: "Day by day", bold: true, size: 12, gap: 10 },
  ];
  if (!r.days.length) L.push({ text: "No day of this period has begun yet.", size: 9, muted: true });
  for (const d of r.days) {
    const busy = d.rows.filter((x) => x.emails || x.whatsapp || x.replies || x.meetings || x.clients || x.minutes);
    L.push({ text: head(`${WEEKDAYS[dayOfWeek(d.day)].slice(0, 3)} ${d.day}`), mono: true, bold: true, size: 9, gap: 6 });
    L.push({ text: `${"  Total".padEnd(24)}${cells(d.total)}`, mono: true, size: 9 });
    for (const x of busy) L.push({ text: `${cut(`  ${x.name}`, 24)}${cells(x)}`, mono: true, size: 9 });
  }
  return pdfOf(`${company} · Daily report · ${span}`, L);
}
