// The leads about to be sent, as ids, for the members to work on. There is no
// day's pack to read: a pack is the leads a person took with Fill my pack (claims), topped up after each Mark sent. So:
// - "in_pack": taken by someone, not sent, no result, not held: what the team sends next, in the order taken;
// - "next": what Fill my pack (email) or Send on WhatsApp would offer after that, in the same order those use:
//   email walks the Validator's Send next list (skipping taken, sent, answered, archived and held rows) and keeps going
//   until it has passed N rows with a draft, listing the draftless ones it passed on the way (Fill my pack skips them,
//   so a draft written there moves them in), at most 3N rows; WhatsApp takes verified numbers nobody holds, drafts
//   first, then lead score, then the oldest.
// N is two days of the channel's daily goal for each person who sent or took a lead on that channel in the last 7 days,
// at least one person. Ids and booleans only, no lead values. Email "next" moves when the Validator pushes a new order;
// send_next.rev (a hash of the pushed ids in order) tells a changed list from the same list pushed again.
import { and, asc, desc, eq, gte, inArray, isNull, sql } from "drizzle-orm";
import { sha256 } from "./crypto";
import type { Db } from "./db";
import { claims, leadCells, leads } from "./db/schema";
import { holdChecks } from "./draft-checks";
import { isHeld, notHeld } from "./held-drafts";
import { emailMayGo, whatsappMayGo } from "./cross-channel";
import { WHATSAPP_SENT } from "./leads";
import { goalsOf, type Channel } from "./send-goals";
import { sendNextSource } from "./send-next";
import { settingsOf } from "./tenants";
import { VERIFIED } from "./whatsapp-pack";

export type PackRow = { id: string; channel: Channel; state: "in_pack" | "next"; rank: number; draft: boolean };
export type PackRows = {
  generated_at: string;
  send_next: { rev: string | null; generated_at: string | null; pushed_at: string | null };
  /** How many "next" rows each channel aims for, and the people it counted. */
  next_size: Record<Channel, number>;
  senders: Record<Channel, number>;
  rows: PackRow[];
  /** The quality checks that hold a row off its lists now (none while the switch is off). */
  hold_checks: string[];
  /** Pack rows a hold keeps off its list: they are not in rows. */
  held: { id: string; channel: Channel; state: "in_pack" }[];
  /** Each person's pack by channel, under an opaque key (no name, no id): rows with a draft to send, and rows held. */
  packs: { key: string; channel: Channel; sendable: number; held: number }[];
};

const DAYS_AHEAD = 2;
const WEEK = 7 * 86_400_000;
const EMAIL_SENT = "Email Sent";
const hasEmailDraft = sql<boolean>`coalesce(trim(${leads.draftEmail}), '') <> ''`;
const hasWaDraft = sql<boolean>`(coalesce(trim(${leads.draftWhatsapp}), '') <> '' and ${leads.draftWhatsapp} not ilike 'skip:%')`;
const byId = (t: string) => and(eq(claims.tenantId, t), eq(sql`${leads.id}::text`, claims.pageId));
const emailOpen = and(eq(leads.archived, false), emailMayGo);
const waOpen = and(eq(leads.archived, false), whatsappMayGo);

/** The people who took or sent a lead on the channel since `since`, by user id. */
async function senders(db: Db, tenantId: string, channel: Channel, since: Date): Promise<number> {
  const [took, sent] = await Promise.all([
    db.selectDistinct({ u: claims.userId }).from(claims).where(and(eq(claims.tenantId, tenantId), eq(claims.kind, channel), gte(claims.at, since))),
    db
      .selectDistinct({ u: leadCells.actorUserId })
      .from(leadCells)
      .where(and(eq(leadCells.tenantId, tenantId), eq(leadCells.actorKind, "person"), eq(leadCells.outcome, "applied"), gte(leadCells.at, since),
        channel === "email" ? and(eq(leadCells.column, "email_status"), sql`${leadCells.new} = to_jsonb(${EMAIL_SENT}::text)`) : and(eq(leadCells.column, "whatsapp_status"), sql`${leadCells.new} = to_jsonb(${WHATSAPP_SENT}::text)`))),
  ]);
  return new Set([...took.map((r) => r.u), ...sent.map((r) => r.u)].filter(Boolean)).size;
}

export async function packRows(db: Db, tenantId: string, now = new Date()): Promise<PackRows> {
  const since = new Date(now.getTime() - WEEK);
  const [settings, list, people] = await Promise.all([
    settingsOf(db, tenantId),
    sendNextSource(db, tenantId),
    Promise.all([senders(db, tenantId, "email", since), senders(db, tenantId, "whatsapp", since)]),
  ]);
  // the pool fills for the company's goal, or the highest goal one person has where that is more
  const company = goalsOf(settings);
  const own = Object.keys(settings.sendGoals?.people ?? {}).map((id) => goalsOf(settings, id));
  const goals = { email: Math.max(company.email, ...own.map((g) => g.email)), whatsapp: Math.max(company.whatsapp, ...own.map((g) => g.whatsapp)) };
  const size = { email: goals.email * DAYS_AHEAD * Math.max(1, people[0]), whatsapp: goals.whatsapp * DAYS_AHEAD * Math.max(1, people[1]) };
  const rows: PackRow[] = [];
  const add = (channel: Channel, state: PackRow["state"], list: { id: string; draft: boolean }[]) =>
    list.forEach((r, i) => rows.push({ id: r.id, channel, state, rank: i + 1, draft: !!r.draft }));

  const [emailPack, waPack] = await Promise.all([
    db.select({ id: leads.id, draft: hasEmailDraft, userId: claims.userId, held: sql<boolean>`${isHeld("email")}` }).from(claims).innerJoin(leads, byId(tenantId))
      .where(and(eq(claims.tenantId, tenantId), eq(claims.kind, "email"), emailOpen)).orderBy(asc(claims.at), asc(leads.id)),
    db.select({ id: leads.id, draft: hasWaDraft, userId: claims.userId, held: sql<boolean>`${isHeld("whatsapp")}` }).from(claims).innerJoin(leads, byId(tenantId))
      .where(and(eq(claims.tenantId, tenantId), eq(claims.kind, "whatsapp"), waOpen, eq(leads.whatsappStatus, VERIFIED))).orderBy(asc(claims.at), asc(leads.id)),
  ]);
  const held: PackRows["held"] = [];
  const packs = new Map<string, PackRows["packs"][number]>();
  for (const [channel, list] of [["email", emailPack], ["whatsapp", waPack]] as const) {
    for (const r of list) {
      const key = sha256(`pack-key:${tenantId}:${r.userId}`).slice(0, 12);
      const p = packs.get(`${channel}:${key}`) ?? { key, channel, sendable: 0, held: 0 };
      if (r.held) {
        held.push({ id: r.id, channel, state: "in_pack" });
        p.held++;
      } else if (r.draft) p.sendable++;
      packs.set(`${channel}:${key}`, p);
    }
  }
  add("email", "in_pack", emailPack.filter((r) => !r.held));

  // email next: the Validator's order, the rows Fill my pack could take, with the draftless ones it would pass
  const ids = list?.ids ?? [];
  const free = ids.length
    ? await db.select({ id: leads.id, draft: hasEmailDraft }).from(leads)
        .leftJoin(claims, and(eq(claims.tenantId, leads.tenantId), eq(claims.pageId, sql`${leads.id}::text`)))
        .where(and(eq(leads.tenantId, tenantId), inArray(leads.id, ids), emailOpen, isNull(claims.userId), notHeld("email")))
    : [];
  const ok = new Map(free.map((r) => [r.id, !!r.draft]));
  const emailNext: { id: string; draft: boolean }[] = [];
  let drafted = 0;
  for (const id of ids) {
    if (drafted >= size.email || emailNext.length >= size.email * 3) break;
    if (!ok.has(id)) continue;
    const draft = ok.get(id)!;
    ok.delete(id); // a lead named twice is listed once
    emailNext.push({ id, draft });
    if (draft) drafted++;
  }
  add("email", "next", emailNext);

  add("whatsapp", "in_pack", waPack.filter((r) => !r.held));
  const waNext = await db.select({ id: leads.id, draft: hasWaDraft }).from(leads)
    .leftJoin(claims, and(eq(claims.tenantId, leads.tenantId), eq(claims.pageId, sql`${leads.id}::text`)))
    .where(and(eq(leads.tenantId, tenantId), waOpen, eq(leads.whatsappStatus, VERIFIED), isNull(claims.userId), notHeld("whatsapp")))
    .orderBy(desc(hasWaDraft), desc(leads.leadScore), asc(leads.createdAt), asc(leads.id))
    .limit(size.whatsapp);
  add("whatsapp", "next", waNext);

  return {
    generated_at: now.toISOString(),
    send_next: { rev: list ? sha256(ids.join(",")).slice(0, 16) : null, generated_at: list?.generatedAt ?? null, pushed_at: list?.pushedAt ? new Date(list.pushedAt).toISOString() : null },
    next_size: size,
    senders: { email: people[0], whatsapp: people[1] },
    rows,
    hold_checks: holdChecks(),
    held,
    packs: [...packs.values()].sort((a, b) => a.channel.localeCompare(b.channel) || a.key.localeCompare(b.key)),
  };
}

/** The answer's ETag: everything but the time it was made. */
export const packRowsTag = (p: PackRows) => `W/"pack-rows-${sha256(JSON.stringify({ ...p, generated_at: "" })).slice(0, 24)}"`;
