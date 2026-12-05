// What each person did on Peek in a period, for This week's drop-down under a name. Read-only; it gathers the records Peek already keeps with who
// and when: the clock (shifts, notes, gap notes, clock fixes), a person's applied edits to leads and tasks (one line per
// lead or task per day, naming what changed), leads they hold, files, imports, statements approved, the team notice's
// Seen, and each signed-in press the session log keeps (sample approvals, change requests, rejections, take-downs,
// Settings saves, team and key changes). People only: an agent's writes come through a key and are never here.
// What a line says is the person's own action; another person's data shows as a name or a business, nothing more.
import { and, eq, gte, inArray, isNotNull, like, lt, or, sql } from "drizzle-orm";
import { ownActivity } from "./own";
import type { Db } from "./db";
import {
  acknowledgments,
  apiKeys,
  claims,
  files,
  filesHistory,
  gapNotes,
  leadCells,
  leadImports,
  leads,
  ownerAsks,
  projects,
  samples,
  sessionPresses,
  shiftEdits,
  shiftNotes,
  shifts,
  statements,
  taskCells,
  tasks,
  users,
} from "./db/schema";
import { validTimeZone } from "./send-goals";
import { WHATSAPP_SENT_MARK } from "./activity";

export type ActivityEvent = { at: Date; kind: ActivityKind; text: string; href?: string };
export type ActivityKind = "clock" | "lead" | "task" | "file" | "import" | "sample" | "approval" | "settings" | "team" | "notice";

/** Lines shown under a name at most; the count beside the name is always the full one. */
export const ACTIVITY_SHOWN = 400;

const LABEL: Record<string, string> = {
  email_status: "email status",
  whatsapp_status: "WhatsApp status",
  draft_email: "draft email",
  draft_whatsapp: "draft WhatsApp",
  pain_point: "pain point",
  business_email: "business email",
  contact_person: "contact person",
  sample_site: "sample site",
  follow_up_by: "follow-up",
  follow_up_at: "follow-up",
  sent_by: "",
  sent_at: "",
  result_date: "",
};
/** A column's name in a sentence: "pain_point" is "pain point". */
export const columnWords = (c: string) => (c in LABEL ? LABEL[c] : c.replace(/_/g, " "));

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** One line for a person's edits on one lead (or task) in one day: what it means first (sent, result), then the rest. */
export function editLine(columns: { column: string; value: unknown }[]): string {
  const said: string[] = [];
  const has = (c: string, v?: string) => columns.some((x) => x.column === c && (v === undefined || str(x.value) === v));
  if (has("email_status", "Email Sent")) said.push("email sent");
  if (has("whatsapp_status", WHATSAPP_SENT_MARK)) said.push("WhatsApp sent");
  const result = columns.find((x) => x.column === "result" && str(x.value));
  if (result) said.push(`result: ${str(result.value)}`);
  const status = columns.find((x) => x.column === "status" && str(x.value));
  if (status) said.push(`status: ${str(status.value)}`);
  said.push(...ownActivity.words(columns));
  const shown = new Set(["result", "status", ...ownActivity.valueColumns]);
  if (said.includes("email sent")) shown.add("email_status");
  if (said.includes("WhatsApp sent")) shown.add("whatsapp_status");
  const rest = [...new Set(columns.filter((x) => !shown.has(x.column)).map((x) => columnWords(x.column)).filter(Boolean))];
  if (rest.length) said.push(`changed ${rest.join(", ")}`);
  return said.join("; ") || "changed it";
}

const PRESS: Record<string, string> = {
  "sample.approve": "Approved the sample site",
  "sample.request": "Asked for changes on the sample site",
  "sample.reject": "Rejected the sample site",
  "sample.takedown": "Took down the sample site",
  "sample.hold": "Held the sample site off the web",
  "sample.release": "Let the sample site publish again",
  "sample.restore": "Put back the taken-down sample site",
  "sample.delete": "Deleted the sample site",
  "sample.photo_full": "Looked at a photo full size on the sample site",
  "sample.photo_dish": "Marked a photo as the wrong dish on the sample site",
  "sample.photo_restore": "Put a photo back on the sample site",
  "owner.approve": "Approved on Approvals",
  "owner.withdraw": "Withdrew an approval on Approvals",
  "owner.clear": "Cleared a billing hold on Approvals",
  "team.add": "Added to the team",
  "team.remove": "Removed from the team",
  "keys.create": "Made an API key",
  "keys.revoke": "Revoked an API key",
};

/** Settings form actions, as the page the person was on says them. */
const SETTINGS_WORDS: Record<string, string> = {
  keyResults: "this week's key results",
  sendGoals: "the daily send goals and time zone",
  timezone: "the time zone",
  personGoals: "the send limits",
  ...ownActivity.settingsWords,
  worldUrl: "the live world address",
  samples: "the sample site settings",
  rates: "pay rates",
  points: "points",
  addProject: "a new project",
  projectActive: "a project on or off",
  editProject: "a project",
  projectCadence: "a project's update cadence",
  updates: "update settings",
  renameProject: "a project's name",
  mergeProject: "merging two projects",
  name: "the company name",
  role: "a person's role",
  memberRate: "a person's pay rate",
  person: "a person's details",
  removeRate: "removing a pay rate",
};

/** The Settings form's actions that are kept when saved (an unknown action is not). */
export const isSettingsAction = (a: string) => Object.prototype.hasOwnProperty.call(SETTINGS_WORDS, a);

function timeIn(at: Date, tz: string | null | undefined): string {
  return new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", hourCycle: "h23", ...(tz && validTimeZone(tz) ? { timeZone: tz } : {}) }).format(at);
}
const dayKey = (at: Date, tz: string | null | undefined) =>
  tz && validTimeZone(tz) ? new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at) : `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
const minutes = (a: Date, b: Date) => Math.max(0, Math.round((b.getTime() - a.getTime()) / 60000));
const hm = (m: number) => `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, "0")}m`;
const leadHref = (id: string) => `/leads?lead=${id}`;

/** Everything each of these people did in [from, until), newest first, by user id. Several people in one set of queries;
 *  null is every active person in the company (so a page can ask before it knows who it shows). */
export async function activityOf(d: Db, tenantId: string, who: string[] | null, from: Date, until: Date, tz?: string | null): Promise<Map<string, ActivityEvent[]>> {
  const userIds = who ?? (await d.select({ id: users.id }).from(users).where(and(eq(users.tenantId, tenantId), eq(users.active, true)))).map((u) => u.id);
  const out = new Map<string, ActivityEvent[]>(userIds.map((id) => [id, []]));
  if (!userIds.length) return out;
  const add = (userId: string | null, e: ActivityEvent) => {
    if (userId && out.has(userId)) out.get(userId)!.push(e);
  };
  const inP = (col: Parameters<typeof gte>[0]) => and(gte(col, from), lt(col, until));
  const [shiftRows, notes, gaps, fixes, leadEdits, taskEdits, held, fileRows, imports, approvedStatements, presses, seen] = await Promise.all([
    d
      .select({ userId: shifts.userId, startedAt: shifts.startedAt, endedAt: shifts.endedAt, project: projects.name })
      .from(shifts)
      .leftJoin(projects, eq(projects.id, shifts.projectId))
      .where(and(eq(shifts.tenantId, tenantId), inArray(shifts.userId, userIds), or(inP(shifts.startedAt), inP(shifts.endedAt)))),
    d.select({ userId: shiftNotes.userId, at: shiftNotes.at, text: shiftNotes.text }).from(shiftNotes).where(and(eq(shiftNotes.tenantId, tenantId), inArray(shiftNotes.userId, userIds), inP(shiftNotes.at))),
    d.select({ userId: gapNotes.userId, fromAt: gapNotes.fromAt, toAt: gapNotes.toAt, note: gapNotes.note }).from(gapNotes).where(and(eq(gapNotes.tenantId, tenantId), inArray(gapNotes.userId, userIds), inP(gapNotes.fromAt))),
    d
      .select({ byUser: shiftEdits.byUser, at: shiftEdits.at, action: shiftEdits.action, of: users.name, ofEmail: users.email, same: sql<boolean>`${shiftEdits.userId} = ${shiftEdits.byUser}` })
      .from(shiftEdits)
      .innerJoin(users, eq(users.id, shiftEdits.userId))
      .where(and(eq(shiftEdits.tenantId, tenantId), inArray(shiftEdits.byUser, userIds), inP(shiftEdits.at))),
    // a person's applied edits; only the values that say what happened (sent, result) are read, never a draft's text
    d
      .select({
        userId: leadCells.actorUserId,
        leadId: leadCells.leadId,
        business: leads.business,
        column: leadCells.column,
        value: sql<unknown>`case when ${leadCells.column} in (${sql.join(["email_status", "whatsapp_status", "result", ...ownActivity.valueColumns].map((c) => sql`${c}`), sql`, `)}) then ${leadCells.new} else null end`,
        at: leadCells.at,
      })
      .from(leadCells)
      .innerJoin(leads, eq(leads.id, leadCells.leadId))
      .where(and(eq(leadCells.tenantId, tenantId), eq(leadCells.actorKind, "person"), eq(leadCells.outcome, "applied"), inArray(leadCells.actorUserId, userIds), inP(leadCells.at))),
    d
      .select({
        userId: taskCells.actorUserId,
        taskId: taskCells.taskId,
        title: tasks.title,
        column: taskCells.column,
        value: sql<unknown>`case when ${taskCells.column} = 'status' then ${taskCells.new} else null end`,
        at: taskCells.at,
      })
      .from(taskCells)
      .innerJoin(tasks, eq(tasks.id, taskCells.taskId))
      .where(and(eq(taskCells.tenantId, tenantId), eq(taskCells.actorKind, "person"), eq(taskCells.outcome, "applied"), inArray(taskCells.actorUserId, userIds), inP(taskCells.at))),
    d
      .select({ userId: claims.userId, at: claims.at, kind: claims.kind, leadId: leads.id, business: leads.business })
      .from(claims)
      .leftJoin(leads, sql`${leads.id}::text = ${claims.pageId}`)
      .where(and(eq(claims.tenantId, tenantId), inArray(claims.userId, userIds), inP(claims.at))),
    d
      .select({ userId: filesHistory.actorUserId, at: filesHistory.at, action: filesHistory.action, name: files.name })
      .from(filesHistory)
      .innerJoin(files, eq(files.id, filesHistory.fileId))
      .where(and(eq(filesHistory.tenantId, tenantId), inArray(filesHistory.actorUserId, userIds), inP(filesHistory.at))),
    d
      .select({ userId: leadImports.byUserId, at: leadImports.at, fileName: leadImports.fileName, created: leadImports.created, skipped: leadImports.skipped, rejected: leadImports.rejected })
      .from(leadImports)
      .where(and(eq(leadImports.tenantId, tenantId), inArray(leadImports.byUserId, userIds), inP(leadImports.at))),
    d
      .select({ userId: statements.approvedBy, at: statements.approvedAt, weekStart: statements.weekStart, of: users.name, ofEmail: users.email })
      .from(statements)
      .innerJoin(users, eq(users.id, statements.userId))
      .where(and(eq(statements.tenantId, tenantId), inArray(statements.approvedBy, userIds), inP(statements.approvedAt))),
    // the press log: its session hash is never read here
    d
      .select({ userId: sessionPresses.userId, at: sessionPresses.at, action: sessionPresses.action, rowKind: sessionPresses.rowKind, rowId: sessionPresses.rowId })
      .from(sessionPresses)
      .where(and(eq(sessionPresses.tenantId, tenantId), inArray(sessionPresses.userId, userIds), inP(sessionPresses.at))),
    d
      .select({ userId: acknowledgments.userId, at: acknowledgments.acknowledgedAt })
      .from(acknowledgments)
      .where(and(eq(acknowledgments.tenantId, tenantId), inArray(acknowledgments.userId, userIds), like(acknowledgments.noticeVersion, "team:%"), inP(acknowledgments.acknowledgedAt))),
  ]);

  for (const s of shiftRows) {
    const inside = s.startedAt >= from && s.startedAt < until;
    const where = s.project ? ` on ${s.project}` : "";
    if (inside && s.endedAt) add(s.userId, { at: s.startedAt, kind: "clock", text: `Clocked ${timeIn(s.startedAt, tz)} to ${timeIn(s.endedAt, tz)} (${hm(minutes(s.startedAt, s.endedAt))})${where}` });
    else if (inside) add(s.userId, { at: s.startedAt, kind: "clock", text: `Clocked in${where}; the clock is still running` });
    else if (s.endedAt) add(s.userId, { at: s.endedAt, kind: "clock", text: `Clocked out${where} (started before this period)` });
  }
  for (const n of notes) add(n.userId, { at: n.at, kind: "clock", text: `Clock note: ${n.text.slice(0, 200)}` });
  for (const g of gaps) add(g.userId, { at: g.fromAt, kind: "clock", text: `Note on a break ${timeIn(g.fromAt, tz)} to ${timeIn(g.toAt, tz)}: ${g.note.slice(0, 200)}` });
  for (const f of fixes) add(f.byUser, { at: f.at, kind: "clock", text: `${f.action === "close" ? "Closed" : "Corrected"} ${f.same ? "their own clock" : `${f.of || f.ofEmail}'s clock`}` });

  // edits: one line per lead (task) per day, at the day's first edit
  const group = <R extends { userId: string | null; at: Date; column: string; value: unknown }>(rows: R[], keyOf: (r: R) => string, line: (first: R, cols: { column: string; value: unknown }[]) => Omit<ActivityEvent, "at">) => {
    const by = new Map<string, R[]>();
    for (const r of rows) {
      if (!r.userId) continue;
      const k = `${r.userId}|${keyOf(r)}|${dayKey(r.at, tz)}`;
      by.set(k, [...(by.get(k) ?? []), r]);
    }
    for (const rs of by.values()) {
      rs.sort((a, b) => a.at.getTime() - b.at.getTime());
      add(rs[0].userId, { at: rs[0].at, ...line(rs[0], rs) });
    }
  };
  group(leadEdits, (r) => r.leadId, (r, cols) => ({ kind: "lead", text: `${r.business || "A lead"}: ${editLine(cols)}`, href: leadHref(r.leadId) }));
  group(taskEdits, (r) => r.taskId, (r, cols) => ({ kind: "task", text: `Task ${r.title || "(untitled)"}: ${editLine(cols)}` }));

  for (const c of held) add(c.userId, { at: c.at, kind: "lead", text: `Took ${c.business || "a lead"} into their ${c.kind === "whatsapp" ? "WhatsApp" : "email"} pack (holds it now)`, ...(c.leadId ? { href: leadHref(c.leadId) } : {}) });
  for (const f of fileRows) add(f.userId, { at: f.at, kind: "file", text: `File ${f.name}: ${f.action}` });
  for (const i of imports) add(i.userId, { at: i.at, kind: "import", text: `Imported ${i.fileName || "a file"}: ${i.created} new, ${i.skipped} skipped, ${i.rejected} refused` });
  for (const s of approvedStatements) add(s.userId, { at: s.at, kind: "approval", text: `Approved ${s.of || s.ofEmail}'s statement for the week of ${s.weekStart}` });
  for (const n of seen) add(n.userId, { at: n.at, kind: "notice", text: "Pressed Seen on the team notice" });

  // presses: name the business, the person or the key they were about
  const ids = (kind: string) => [...new Set(presses.filter((p) => p.rowKind === kind).map((p) => p.rowId.split(":")[0]).filter((x) => /^[0-9a-f-]{36}$/i.test(x)))];
  const [sampleNames, people, keys, asks] = await Promise.all([
    ids("sample").length + ids("sample_photo").length
      ? d.select({ id: samples.id, leadId: samples.leadId, business: leads.business }).from(samples).innerJoin(leads, eq(leads.id, samples.leadId)).where(and(eq(samples.tenantId, tenantId), inArray(samples.id, [...ids("sample"), ...ids("sample_photo")])))
      : [],
    ids("user").length ? d.select({ id: users.id, name: users.name, email: users.email }).from(users).where(and(eq(users.tenantId, tenantId), inArray(users.id, ids("user")))) : [],
    ids("api_key").length ? d.select({ id: apiKeys.id, name: apiKeys.name }).from(apiKeys).where(and(eq(apiKeys.tenantId, tenantId), inArray(apiKeys.id, ids("api_key")))) : [],
    ids("owner_ask").length ? d.select({ id: ownerAsks.id, title: ownerAsks.title }).from(ownerAsks).where(and(eq(ownerAsks.tenantId, tenantId), inArray(ownerAsks.id, ids("owner_ask")), isNotNull(ownerAsks.title))) : [],
  ]);
  const sampleOf = new Map(sampleNames.map((s) => [s.id, s]));
  const personOf = new Map(people.map((p) => [p.id, p.name || p.email]));
  const keyOf = new Map(keys.map((k) => [k.id, k.name]));
  const askOf = new Map(asks.map((a) => [a.id, a.title]));
  for (const p of presses) {
    const id = p.rowId.split(":")[0];
    if (p.action === "settings.save") {
      add(p.userId, { at: p.at, kind: "settings", text: `Saved ${SETTINGS_WORDS[p.rowId] ?? "a setting"} in Settings` });
      continue;
    }
    const head = PRESS[p.action] ?? `Pressed ${p.action}`;
    if (p.rowKind === "sample" || p.rowKind === "sample_photo") {
      const s = sampleOf.get(id);
      add(p.userId, { at: p.at, kind: "sample", text: s ? `${head} for ${s.business}` : head, ...(s ? { href: leadHref(s.leadId) } : {}) });
    } else if (p.rowKind === "user") add(p.userId, { at: p.at, kind: "team", text: `${head}: ${personOf.get(id) ?? "a person"}` });
    else if (p.rowKind === "api_key") add(p.userId, { at: p.at, kind: "team", text: `${head}: ${keyOf.get(id) ?? "a key"}` });
    else if (p.rowKind === "owner_ask") add(p.userId, { at: p.at, kind: "approval", text: askOf.get(id) ? `${head}: ${askOf.get(id)}` : head });
    else add(p.userId, { at: p.at, kind: "approval", text: head });
  }
  for (const list of out.values()) list.sort((a, b) => b.at.getTime() - a.at.getTime());
  return out;
}

/** A person's lines by the company's day, newest day first, for the drop-down. */
export function byDay(events: ActivityEvent[], tz?: string | null): { day: string; lines: (ActivityEvent & { time: string })[] }[] {
  const days = new Map<string, (ActivityEvent & { time: string })[]>();
  for (const e of events) {
    const k = dayKey(e.at, tz);
    days.set(k, [...(days.get(k) ?? []), { ...e, time: timeIn(e.at, tz) }]);
  }
  return [...days].map(([day, lines]) => ({ day, lines }));
}
