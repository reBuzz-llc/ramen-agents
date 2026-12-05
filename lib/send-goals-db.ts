// The daily send goals' queries; the rules and the wording are in lib/send-goals.ts.
import { and, eq, gte, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "./db";
import { leadCells, leadFollowUps, leads, type TenantSettings } from "./db/schema";
import { WHATSAPP_SENT } from "./leads";
import { ALREADY_SENT_SOURCE, budgetOf, dayStartIn, goalsOf, limitLine, weeklyGoalsOf, type Budget, type Channel } from "./send-goals";
import { startDayOf, weekStartDate } from "./week";
import { settingsOf } from "./tenants";

/** Each person's sends today, by channel (userId → counts): the History steps described at the top. */
export async function sentTodayByPerson(db: Db, tenantId: string, since: Date): Promise<Map<string, { email: number; whatsapp: number }>> {
  const notBackfill = or(isNull(leadCells.sourceUrl), ne(leadCells.sourceUrl, ALREADY_SENT_SOURCE));
  // a follow-up marked sent counts in the same day's numbers as a first send; a count, never a block
  const followUps = db.select({ userId: leadFollowUps.byUser, channel: leadFollowUps.channel, n: sql<number>`count(*)::int` }).from(leadFollowUps).where(and(eq(leadFollowUps.tenantId, tenantId), gte(leadFollowUps.sentAt, since))).groupBy(leadFollowUps.byUser, leadFollowUps.channel);
  const first = db
    .select({
      userId: leadCells.actorUserId,
      email: sql<number>`count(distinct ${leadCells.leadId}) filter (where ${leadCells.column} = 'email_status' and ${leads.emailStatus} = 'Email Sent')::int`,
      whatsapp: sql<number>`count(distinct ${leadCells.leadId}) filter (where ${leadCells.column} = 'whatsapp_status' and ${leads.whatsappStatus} = ${WHATSAPP_SENT})::int`,
    })
    .from(leadCells)
    .innerJoin(leads, eq(leads.id, leadCells.leadId))
    .where(
      and(
        eq(leadCells.tenantId, tenantId),
        eq(leadCells.actorKind, "person"),
        eq(leadCells.outcome, "applied"),
        gte(leadCells.at, since),
        notBackfill,
        or(
          and(eq(leadCells.column, "email_status"), sql`${leadCells.new} = ${JSON.stringify("Email Sent")}::jsonb`),
          and(eq(leadCells.column, "whatsapp_status"), sql`${leadCells.new} = ${JSON.stringify(WHATSAPP_SENT)}::jsonb`),
        ),
      ),
    )
    .groupBy(leadCells.actorUserId);
  const [rows, more] = await Promise.all([first, followUps]);
  const out = new Map<string, { email: number; whatsapp: number }>();
  for (const r of rows) if (r.userId) out.set(r.userId, { email: Number(r.email), whatsapp: Number(r.whatsapp) });
  for (const r of more) {
    if (!r.userId) continue;
    const c = out.get(r.userId) ?? { email: 0, whatsapp: 0 };
    if (r.channel === "email") c.email += Number(r.n);
    else c.whatsapp += Number(r.n);
    out.set(r.userId, c);
  }
  return out;
}

/** The person's day so far against their limits: sent, the daily limit and the room left, for email and WhatsApp; with a
 *  weekly limit set, the week's sends too, and the room is the smaller of the two. */
export async function todayOf(db: Db, tenantId: string, userId: string, now = new Date(), settings?: TenantSettings): Promise<Record<Channel, Budget>> {
  const s = settings ?? (await settingsOf(db, tenantId));
  const goals = goalsOf(s, userId);
  const weekly = weeklyGoalsOf(s, userId);
  const none = { email: 0, whatsapp: 0 };
  const [day, week] = await Promise.all([
    sentTodayByPerson(db, tenantId, dayStartIn(now, s.timezone)).then((m) => m.get(userId) ?? none),
    weekly.email !== null || weekly.whatsapp !== null ? sentTodayByPerson(db, tenantId, weekStartDate(now, startDayOf(s), s.timezone)).then((m) => m.get(userId) ?? none) : Promise.resolve(none),
  ]);
  const of = (c: Channel): Budget => {
    const b = budgetOf(day[c], goals[c]);
    const w = weekly[c];
    return w === null ? b : { ...b, left: Math.min(b.left, Math.max(0, w - week[c])), week: { sent: week[c], goal: w } };
  };
  return { email: of("email"), whatsapp: of("whatsapp") };
}

/** Why `userId` may not record one more send on `channel` now (their day's or week's limit is reached); "" when they may. */
export async function limitReached(db: Db, tenantId: string, userId: string, channel: Channel, now = new Date(), settings?: TenantSettings): Promise<string> {
  return limitLine(channel, (await todayOf(db, tenantId, userId, now, settings))[channel]);
}
