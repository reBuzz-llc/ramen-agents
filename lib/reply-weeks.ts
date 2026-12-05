// Sent and replied, per channel, over the last 7 days and the 7 before: the Leads page's small block and GET
// /v1/stats/replies. Counted from lead_sends (Mark sent adds a row per channel; a Replied, Meeting, Paid or Not interested
// result fills its replied_at). "Sent" is the first messages sent in the window; "replied" is how many of those have an
// answer by now, so a recent window's rate still grows as answers come in. The days are the company's (settings.timezone),
// today included. Counts only.
import { and, eq, gte, lt, sql } from "drizzle-orm";
import type { Db } from "./db";
import { leadSends } from "./db/schema";
import { addDay, dayStartOf } from "./periods";
import { dayIn } from "./send-goals";
import { settingsOf } from "./tenants";

export type ChannelCount = { sent: number; replied: number; /** replied / sent, 0 to 1 (3 places); null with nothing sent */ rate: number | null };
export type ReplyWindow = { from: string; to: string; email: ChannelCount; whatsapp: ChannelCount };
export type ReplyWeeks = { last_7_days: ReplyWindow; the_7_before: ReplyWindow };

const rateOf = (sent: number, replied: number) => (sent ? Math.round((replied / sent) * 1000) / 1000 : null);

export async function replyWeeks(db: Db, tenantId: string, now = new Date()): Promise<ReplyWeeks> {
  const tz = (await settingsOf(db, tenantId)).timezone;
  const today = dayIn(now, tz);
  const recentFrom = addDay(today, -6);
  const beforeFrom = addDay(today, -13);
  const [start, split, end] = [dayStartOf(beforeFrom, tz), dayStartOf(recentFrom, tz), dayStartOf(addDay(today, 1), tz)];
  const rows = await db
    .select({
      channel: leadSends.channel,
      recent: sql<boolean>`${leadSends.sentAt} >= ${split.toISOString()}::timestamptz`,
      sent: sql<number>`count(*)::int`,
      replied: sql<number>`count(${leadSends.repliedAt})::int`,
    })
    .from(leadSends)
    .where(and(eq(leadSends.tenantId, tenantId), gte(leadSends.sentAt, start), lt(leadSends.sentAt, end)))
    .groupBy(leadSends.channel, sql`2`);
  const win = (recent: boolean, from: string, to: string): ReplyWindow => {
    const of = (channel: string): ChannelCount => {
      const r = rows.find((x) => x.channel === channel && !!x.recent === recent);
      const sent = Number(r?.sent ?? 0), replied = Number(r?.replied ?? 0);
      return { sent, replied, rate: rateOf(sent, replied) };
    };
    return { from, to, email: of("email"), whatsapp: of("whatsapp") };
  };
  return { last_7_days: win(true, recentFrom, today), the_7_before: win(false, beforeFrom, addDay(recentFrom, -1)) };
}
