// The Leaderboard's reads beyond the scoreboard: follow-ups, drafts fixed, days that met the send goal, and the Did count,
// per person in a period. The send goal's day is the company's day, and a day's sends are counted as the Clock counts
// them (lib/send-goals-db.ts): a first send that is still marked sent, by the person who marked it, plus their follow-ups.
import { and, eq, gte, isNull, lt, ne, or, sql } from "drizzle-orm";
import type { Db } from "./db";
import { leadCells, leadFollowUps, leads, type TenantSettings } from "./db/schema";
import { agentDraftsFixedSince } from "./draft-edits";
import { followUpsIn } from "./follow-up";
import type { Extra } from "./leaderboard";
import { WHATSAPP_SENT } from "./leads";
import { activityOf } from "./person-activity";
import { ALREADY_SENT_SOURCE, goalsOf, validTimeZone } from "./send-goals";

const dayOf = (at: Date, tz?: string | null) =>
  tz && validTimeZone(tz) ? new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(at) : `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;

/** Per person, how many days in [from, until) met the daily goal, emails and WhatsApp apart. A goal of 0 is never met. */
export async function goalDaysIn(d: Db, tenantId: string, from: Date, until: Date, settings: TenantSettings): Promise<Map<string, { email: number; whatsapp: number }>> {
  const tz = settings.timezone;
  // each person's own daily goal where the owner set one, else the company's
  const notBackfill = or(isNull(leadCells.sourceUrl), ne(leadCells.sourceUrl, ALREADY_SENT_SOURCE));
  const [first, more] = await Promise.all([
    d
      .select({ userId: leadCells.actorUserId, leadId: leadCells.leadId, column: leadCells.column, at: leadCells.at })
      .from(leadCells)
      .innerJoin(leads, eq(leads.id, leadCells.leadId))
      .where(
        and(
          eq(leadCells.tenantId, tenantId),
          eq(leadCells.actorKind, "person"),
          eq(leadCells.outcome, "applied"),
          gte(leadCells.at, from),
          lt(leadCells.at, until),
          notBackfill,
          or(
            and(eq(leadCells.column, "email_status"), sql`${leadCells.new} = ${JSON.stringify("Email Sent")}::jsonb`, eq(leads.emailStatus, "Email Sent")),
            and(eq(leadCells.column, "whatsapp_status"), sql`${leadCells.new} = ${JSON.stringify(WHATSAPP_SENT)}::jsonb`, eq(leads.whatsappStatus, WHATSAPP_SENT)),
          ),
        ),
      ),
    d.select({ userId: leadFollowUps.byUser, channel: leadFollowUps.channel, at: leadFollowUps.sentAt }).from(leadFollowUps).where(and(eq(leadFollowUps.tenantId, tenantId), gte(leadFollowUps.sentAt, from), lt(leadFollowUps.sentAt, until))),
  ]);
  // person|day|channel → the leads sent (a lead once a day) and the follow-ups
  const leadsOn = new Map<string, Set<string>>();
  const extraOn = new Map<string, number>();
  for (const r of first) {
    if (!r.userId) continue;
    const k = `${r.userId}|${dayOf(r.at, tz)}|${r.column === "email_status" ? "email" : "whatsapp"}`;
    leadsOn.set(k, (leadsOn.get(k) ?? new Set()).add(r.leadId));
  }
  for (const r of more) {
    if (!r.userId) continue;
    const k = `${r.userId}|${dayOf(r.at, tz)}|${r.channel === "email" ? "email" : "whatsapp"}`;
    extraOn.set(k, (extraOn.get(k) ?? 0) + 1);
  }
  const out = new Map<string, { email: number; whatsapp: number }>();
  for (const k of new Set([...leadsOn.keys(), ...extraOn.keys()])) {
    const [userId, , channel] = k.split("|") as [string, string, "email" | "whatsapp"];
    const n = (leadsOn.get(k)?.size ?? 0) + (extraOn.get(k) ?? 0);
    const goal = goalsOf(settings, userId)[channel];
    if (goal <= 0 || n < goal) continue;
    const c = out.get(userId) ?? { email: 0, whatsapp: 0 };
    c[channel]++;
    out.set(userId, c);
  }
  return out;
}

/** Everything besides the outcomes, per person, for the Leaderboard. */
export async function extrasIn(d: Db, tenantId: string, from: Date, until: Date, settings: TenantSettings): Promise<Map<string, Extra>> {
  const [follow, fixed, goal, did] = await Promise.all([
    followUpsIn(d, tenantId, from, until),
    agentDraftsFixedSince(d, tenantId, from, until),
    goalDaysIn(d, tenantId, from, until, settings),
    activityOf(d, tenantId, null, from, until, settings.timezone),
  ]);
  const out = new Map<string, Extra>();
  for (const id of new Set([...follow.keys(), ...fixed.keys(), ...goal.keys(), ...did.keys()])) {
    const f = follow.get(id);
    out.set(id, { followUps: f ? f.email + f.whatsapp : 0, fixed: Number(fixed.get(id) ?? 0), goalDays: goal.get(id) ?? { email: 0, whatsapp: 0 }, did: did.get(id)?.length ?? 0 });
  }
  return out;
}
