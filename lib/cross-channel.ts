// A lead that stays silent on one channel may be tried on the other, once WAIT_DAYS have passed since the last send on
// either (first messages and follow-ups), never before, and never after a reply or any result but "Emailed" (the mark of
// an email with no answer yet). So a lead is on one channel's lists at a time: an emailed lead is off the WhatsApp lists
// until it is free, and one sent on WhatsApp is off the email lists until it is. A sent lead with no known date waits.
import { and, asc, eq, isNotNull, isNull, ne, or, sql, type SQL } from "drizzle-orm";
import type { Db } from "./db";
import { leads } from "./db/schema";
import type { Channel } from "./send-goals";

export const WAIT_DAYS = 21;
const EMAIL_SENT = "Email Sent";
const WHATSAPP_SENT = "WhatsApp msg sent";
const FALSE_NUMBER = "False Whatsapp Number";
const DAY = 86_400_000;

/** For a query that reads "leads": the newest send on either channel, first messages and follow-ups; null when unknown. */
export const lastSendSql = sql<string | null>`nullif(greatest(
  coalesce("leads"."sent_at", '-infinity'::timestamptz),
  coalesce((select max(s.sent_at) from lead_sends s where s.lead_id = "leads"."id"), '-infinity'::timestamptz),
  coalesce((select max(f.sent_at) from lead_follow_ups f where f.lead_id = "leads"."id"), '-infinity'::timestamptz)
), '-infinity'::timestamptz)`;
/** For a query that reads "leads": the wait since the last send is over. */
export const waitOver = sql`(${lastSendSql} is not null and ${lastSendSql} <= now() - make_interval(days => ${WAIT_DAYS}))`;

const emailSent = eq(leads.emailStatus, EMAIL_SENT);
const waSent = eq(leads.whatsappStatus, WHATSAPP_SENT);
const notEmailSent = or(isNull(leads.emailStatus), ne(leads.emailStatus, EMAIL_SENT))!;
const notWaSent = or(isNull(leads.whatsappStatus), ne(leads.whatsappStatus, WHATSAPP_SENT))!;

/** For a query that reads "leads": not emailed, no result, and not waiting out a WhatsApp message. */
export const emailMayGo: SQL = and(notEmailSent, isNull(leads.result), or(notWaSent, waitOver))!;
/** For a query that reads "leads": not sent on WhatsApp, no answer, and not waiting out an email. */
export const whatsappMayGo: SQL = and(notWaSent, or(isNull(leads.result), and(eq(leads.result, "Emailed"), emailSent, waitOver)), or(notEmailSent, waitOver))!;

/** The lead's other channel and when it becomes free, for a lead that stays silent on one: null when it does not apply. */
export type OtherChannel = { channel: Channel; freeAt: string | null; free: boolean };
export function otherChannel(l: { emailStatus: string | null; whatsappStatus: string | null; result: string | null; lastSend: Date | string | null; hasEmail: boolean; hasNumber: boolean }, now = new Date()): OtherChannel | null {
  const mailed = l.emailStatus === EMAIL_SENT;
  const messaged = l.whatsappStatus === WHATSAPP_SENT;
  if (mailed === messaged || (l.result && !(mailed && l.result === "Emailed"))) return null;
  const channel: Channel = mailed ? "whatsapp" : "email";
  if (channel === "whatsapp" ? !l.hasNumber || l.whatsappStatus === FALSE_NUMBER : !l.hasEmail) return null;
  const at = l.lastSend ? new Date(new Date(l.lastSend).getTime() + WAIT_DAYS * DAY) : null;
  return { channel, freeAt: at ? at.toISOString() : null, free: !!at && at <= now };
}

/** A lead's other channel, for its panel. */
export async function otherChannelOf(db: Db, tenantId: string, leadId: string, now = new Date()): Promise<OtherChannel | null> {
  if (!/^[0-9a-f-]{36}$/i.test(leadId)) return null;
  const [l] = await db
    .select({ emailStatus: leads.emailStatus, whatsappStatus: leads.whatsappStatus, result: leads.result, email: leads.businessEmail, whatsapp: leads.whatsapp, phone: leads.phone, lastSend: lastSendSql })
    .from(leads)
    .where(and(eq(leads.tenantId, tenantId), eq(leads.id, leadId), eq(leads.archived, false)));
  return l ? otherChannel({ ...l, hasEmail: !!l.email, hasNumber: !!(l.whatsapp || l.phone) }, now) : null;
}

export type WaitingOther = { id: string; business: string; freeAt: string };
export const WAITING_SHOWN = 10;
/** The leads nobody may send on this channel yet, the soonest free first. */
export async function waitingFor(db: Db, tenantId: string, channel: Channel): Promise<WaitingOther[]> {
  const rows = await db
    .select({ id: leads.id, business: leads.business, last: lastSendSql })
    .from(leads)
    .where(and(
      eq(leads.tenantId, tenantId),
      eq(leads.archived, false),
      channel === "whatsapp"
        ? and(emailSent, notWaSent, eq(leads.result, "Emailed"), or(isNull(leads.whatsappStatus), ne(leads.whatsappStatus, FALSE_NUMBER)), or(isNotNull(leads.whatsapp), isNotNull(leads.phone)))
        : and(waSent, notEmailSent, isNull(leads.result), isNotNull(leads.businessEmail)),
      sql`${lastSendSql} > now() - make_interval(days => ${WAIT_DAYS})`,
    ))
    .orderBy(asc(lastSendSql), asc(leads.business))
    .limit(WAITING_SHOWN);
  return rows.map((r) => ({ id: r.id, business: r.business, freeAt: new Date(new Date(r.last!).getTime() + WAIT_DAYS * DAY).toISOString() }));
}
