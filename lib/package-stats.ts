// Counts per package for the bots (GET /v1/stats/packages): in a window, how many leads of each package were sent (email,
// WhatsApp), replied, reached a meeting and became a client. A lead's package is its Package cell, mapped to the kept
// four (lib/package-names.ts). Counts only: no lead, person or text. Sends and replies from lead_sends (what Mark sent
// and the result buttons write); meetings and clients from the lead's Result and its Result date.
import { and, eq, gte, inArray, isNotNull, lt, sql } from "drizzle-orm";
import type { Db } from "./db";
import { leadSends, leads } from "./db/schema";
import { keptName } from "./package-names";

export type PackageCount = { name: string; kept: boolean; sent: { email: number; whatsapp: number }; replied: number; meeting: number; client: number };

export async function packageStats(d: Db, tenantId: string, from: Date, until: Date, fromDay: string, untilDay: string): Promise<{ packages: PackageCount[]; unnamed: PackageCount }> {
  const name = sql<string | null>`nullif(trim(${leads.package}), '')`;
  const [sent, replied, results] = await Promise.all([
    d
      .select({ pkg: name, channel: leadSends.channel, n: sql<number>`count(*)::int` })
      .from(leadSends)
      .innerJoin(leads, eq(leads.id, leadSends.leadId))
      .where(and(eq(leadSends.tenantId, tenantId), gte(leadSends.sentAt, from), lt(leadSends.sentAt, until)))
      .groupBy(name, leadSends.channel),
    d
      .select({ pkg: name, n: sql<number>`count(distinct ${leadSends.leadId})::int` })
      .from(leadSends)
      .innerJoin(leads, eq(leads.id, leadSends.leadId))
      .where(and(eq(leadSends.tenantId, tenantId), isNotNull(leadSends.repliedAt), gte(leadSends.repliedAt, from), lt(leadSends.repliedAt, until)))
      .groupBy(name),
    // a Result date is a calendar day: the window's days, the last one not included
    d
      .select({ pkg: name, result: leads.result, n: sql<number>`count(*)::int` })
      .from(leads)
      .where(and(eq(leads.tenantId, tenantId), inArray(leads.result, ["Meeting", "Client"]), sql`${leads.resultDate} >= ${fromDay}`, sql`${leads.resultDate} < ${untilDay}`))
      .groupBy(name, leads.result),
  ]);
  const by = new Map<string, PackageCount>();
  const unnamed: PackageCount = { name: "", kept: false, sent: { email: 0, whatsapp: 0 }, replied: 0, meeting: 0, client: 0 };
  const row = (raw: string | null): PackageCount => {
    if (!raw) return unnamed;
    const kept = keptName(raw);
    const key = kept ?? raw.trim();
    if (!by.has(key)) by.set(key, { name: key, kept: !!kept, sent: { email: 0, whatsapp: 0 }, replied: 0, meeting: 0, client: 0 });
    return by.get(key)!;
  };
  for (const r of sent) row(r.pkg).sent[r.channel === "whatsapp" ? "whatsapp" : "email"] += Number(r.n);
  for (const r of replied) row(r.pkg).replied += Number(r.n);
  // a client was a meeting too
  for (const r of results) {
    const c = row(r.pkg);
    c.meeting += Number(r.n);
    if (r.result === "Client") c.client += Number(r.n);
  }
  const packages = [...by.values()].sort((a, b) => Number(b.kept) - Number(a.kept) || b.sent.email + b.sent.whatsapp - (a.sent.email + a.sent.whatsapp) || a.name.localeCompare(b.name));
  return { packages, unnamed };
}
