// One copy of the Leads board's rows per company and tab, shared by everyone in the company who opens it. Before, each
// person's view kept its own copy, and any change (a bot's write, a person's save, a lead taken) meant reading every
// row again from the database for that person: ~6,500 rows a time, the database's largest outgoing traffic. Now the copy
// is read whole once (at start, after a deploy, and at least every 12 hours while used); after that a change reads only
// the rows written since the copy's settled point, plus the small claims and flags reads when those changed. "Mine" is
// the one per-person mark: it is not in the copy, it comes from a small read of the person's own claims and writes
// (lib/board-cache.ts).
//
// Rows that leave: an archived row read in a change leaves the copy; a row that leaves without a new rev (deleted, or
// archived by hand in SQL) shows as a live count different from the copy's, and the copy is read whole again.
// Settled point: a row's rev is given when it is written, and its transaction may end a moment later, so a read can
// miss a row whose rev is lower than one it saw. Rows written more than SETTLE_SECONDS ago (by updated_at) are taken as
// committed; the next change reads every row above the highest rev among those, so a late commit is read then.
//
// PEEK_BOARD_SHARED=0 returns to the old read (each person's whole board from the database).
import { and, eq, gt, inArray, or, sql } from "drizzle-orm";
import type { Db } from "./db";
import { claims, leadFlags, leads, users } from "./db/schema";
import { sharedColumns } from "./leads";

export type SharedTab = "board" | "table";
export type SharedRow = Record<string, unknown> & { id: string };

export const sharedOn = () => process.env.PEEK_BOARD_SHARED !== "0";

/** A write's transaction is over well within this. */
export const SETTLE_SECONDS = 120;
/** While used, the copy is read whole again at least this often. */
export const FULL_EVERY_MS = 12 * 3_600_000;

type Copy = {
  rows: Map<string, SharedRow>;
  sorted: SharedRow[] | null;
  /** every row whose rev is at most this is current in the copy */
  settled: number;
  claimsKey: string;
  flagsKey: string;
  taken: Map<string, string>;
  /** the database's time at the last flags read */
  flagsAt: Date;
  fullAt: number;
  /** the fingerprint the copy stands for */
  key: string;
};

const g = globalThis as { __boardShared?: Map<string, Copy>; __boardSharedWait?: Map<string, Promise<Copy>> };
const copies = () => (g.__boardShared ??= new Map());
const waits = () => (g.__boardSharedWait ??= new Map());

/** How the copies were brought up to date (the tests read these): whole reads, change reads, whole flag recounts. */
export const sharedStats = { full: 0, delta: 0, flagRecount: 0 };

/** The company's rows for a tab, without "Mine", in the board's order: best score first, then the newest change. */
export async function sharedRows(db: Db, tenantId: string, tab: SharedTab, fp: string, fresh: () => Promise<string>): Promise<SharedRow[]> {
  const k = `${tenantId}:${tab}`;
  for (let i = 0; i < 3; i++) {
    const c = copies().get(k);
    if (c && c.key === fp && Date.now() - c.fullAt < FULL_EVERY_MS) return sortedOf(c);
    let w = waits().get(k);
    if (!w) {
      w = refresh(db, tenantId, tab, c, fresh).then((n) => {
        n.key = fp;
        copies().set(k, n);
        return n;
      });
      w.finally(() => waits().delete(k)).catch(() => {});
      waits().set(k, w);
    }
    const n = await w;
    if (n.key === fp) return sortedOf(n);
    // brought up to date for another caller's fingerprint: once more for this one
  }
  return sortedOf(copies().get(k)!);
}

/** Forget every copy (the tests; a switch back to the old read). */
export function dropShared(): void {
  copies().clear();
}

const byBoard = (a: SharedRow, b: SharedRow) => {
  const sa = a.leadScore as number | null, sb = b.leadScore as number | null;
  if (sa !== sb) {
    if (sa === null || sa === undefined) return 1;
    if (sb === null || sb === undefined) return -1;
    return sb - sa;
  }
  return new Date(b.updatedAt as string).getTime() - new Date(a.updatedAt as string).getTime();
};
const sortedOf = (c: Copy) => (c.sorted ??= [...c.rows.values()].sort(byBoard));

type Print = { live: number; claims: string; flags: string };
function parse(fp: string): Print {
  const [rev = "", claimsPart = "", flagsPart = ""] = fp.split("|");
  return { live: Number(rev.split(":")[1] ?? NaN), claims: claimsPart, flags: flagsPart };
}

/** The highest rev among rows written more than SETTLE_SECONDS ago, and the database's time. */
async function settledNow(db: Db, tenantId: string): Promise<{ settled: number; now: Date }> {
  const [r] = await db
    .select({
      settled: sql<string>`(select coalesce(max(${leads.rev}), 0)::text from ${leads} where ${leads.tenantId} = ${tenantId} and ${leads.updatedAt} < now() - make_interval(secs => ${SETTLE_SECONDS}))`,
      now: sql<string>`now()::text`,
    })
    .from(sql`(select 1) as one`);
  return { settled: Number(r?.settled ?? 0), now: new Date(r?.now ?? Date.now()) };
}

const strip = (r: Record<string, unknown>): SharedRow => {
  const rest = { ...r };
  delete rest.rev;
  delete rest.archived;
  return rest as SharedRow;
};

async function full(db: Db, tenantId: string, tab: SharedTab, p: Print, s: { settled: number; now: Date }): Promise<Copy> {
  sharedStats.full++;
  const raw = await db.select(sharedColumns(tab)).from(leads).where(and(eq(leads.tenantId, tenantId), eq(leads.archived, false)));
  const rows = new Map<string, SharedRow>();
  const taken = new Map<string, string>();
  for (const r of raw) {
    const row = strip(r as Record<string, unknown>);
    rows.set(String(row.id), row);
    if (row.takenBy) taken.set(String(row.id), String(row.takenBy));
  }
  return { rows, sorted: null, settled: s.settled, claimsKey: p.claims, flagsKey: p.flags, taken, flagsAt: s.now, fullAt: Date.now(), key: "" };
}

/** Who holds each taken lead, as the board shows it. */
async function takenMap(db: Db, tenantId: string): Promise<Map<string, string>> {
  const rows = await db
    .select({ id: claims.pageId, name: sql<string>`coalesce(nullif(trim(${users.name}), ''), split_part(${users.email}, '@', 1))` })
    .from(claims)
    .innerJoin(users, eq(users.id, claims.userId))
    .where(eq(claims.tenantId, tenantId));
  return new Map(rows.map((r) => [r.id, r.name]));
}

async function openCounts(db: Db, tenantId: string, ids?: string[]): Promise<Map<string, number>> {
  const rows = await db
    .select({ id: leadFlags.leadId, n: sql<number>`count(*)::int` })
    .from(leadFlags)
    .where(and(eq(leadFlags.tenantId, tenantId), eq(leadFlags.status, "open"), ...(ids ? [inArray(leadFlags.leadId, ids)] : [])))
    .groupBy(leadFlags.leadId);
  return new Map(rows.map((r) => [String(r.id), Number(r.n)]));
}

/** Open flags on live leads, to check the copy's sum against. */
async function openOnLive(db: Db, tenantId: string): Promise<number> {
  const [r] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(leadFlags)
    .innerJoin(leads, eq(leads.id, leadFlags.leadId))
    .where(and(eq(leadFlags.tenantId, tenantId), eq(leadFlags.status, "open"), eq(leads.archived, false)));
  return Number(r?.n ?? 0);
}

async function refresh(db: Db, tenantId: string, tab: SharedTab, c: Copy | undefined, fresh: () => Promise<string>): Promise<Copy> {
  let p = parse(await fresh());
  let s = await settledNow(db, tenantId);
  if (!c || Date.now() - c.fullAt >= FULL_EVERY_MS || !Number.isFinite(p.live)) return full(db, tenantId, tab, p, s);
  sharedStats.delta++;
  const n: Copy = { ...c, rows: new Map(c.rows), sorted: null };
  const changes = async () => {
    const raw = await db.select(sharedColumns(tab)).from(leads).where(and(eq(leads.tenantId, tenantId), gt(leads.rev, n.settled)));
    for (const r of raw as Record<string, unknown>[]) {
      if (r.archived) n.rows.delete(String(r.id));
      else n.rows.set(String(r.id), strip(r));
    }
  };
  await changes();
  if (n.rows.size !== p.live) {
    // a row came or went between the two reads, or left without a rev: once more, then the whole copy
    p = parse(await fresh());
    s = await settledNow(db, tenantId);
    await changes();
    if (n.rows.size !== p.live) return full(db, tenantId, tab, p, s);
  }
  if (p.claims !== n.claimsKey) {
    const t = await takenMap(db, tenantId);
    for (const id of new Set([...n.taken.keys(), ...t.keys()])) {
      const row = n.rows.get(id);
      if (row) n.rows.set(id, { ...row, takenBy: t.get(id) ?? null });
    }
    n.taken = t;
    n.claimsKey = p.claims;
  }
  if (p.flags !== n.flagsKey) {
    const since = new Date(n.flagsAt.getTime() - SETTLE_SECONDS * 1000);
    const touched = await db
      .selectDistinct({ id: leadFlags.leadId })
      .from(leadFlags)
      .where(and(eq(leadFlags.tenantId, tenantId), or(gt(leadFlags.firstSeen, since), gt(leadFlags.resolvedAt, since))));
    const ids = touched.map((t) => String(t.id));
    const counts = ids.length ? await openCounts(db, tenantId, ids) : new Map<string, number>();
    for (const id of ids) {
      const row = n.rows.get(id);
      if (row) n.rows.set(id, { ...row, openFlags: counts.get(id) ?? 0 });
    }
    let sum = 0;
    for (const row of n.rows.values()) sum += Number(row.openFlags ?? 0);
    if (sum !== (await openOnLive(db, tenantId))) {
      // a flag went without a time on it (deleted): count them all again
      sharedStats.flagRecount++;
      const all = await openCounts(db, tenantId);
      for (const [id, row] of n.rows) if (Number(row.openFlags ?? 0) !== (all.get(id) ?? 0)) n.rows.set(id, { ...row, openFlags: all.get(id) ?? 0 });
    }
    n.flagsKey = p.flags;
    n.flagsAt = s.now;
  }
  n.settled = Math.max(n.settled, s.settled);
  return n;
}
