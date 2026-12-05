// The Leads board's one shared copy per company and tab: after any mix of writes, claims and flags it gives each
// person exactly what their own whole read gave (same rows, same cells, "Mine" from their own small read); rows that
// leave without a new rev leave the copy too; a late commit below the newest rev is still read; the switch returns to
// the old read. Invented leads.
import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { dropFingerprint } from "@/lib/board-fp";
import { cachedRows, liveNames, toClientRow, type RowsTab } from "@/lib/board-cache";
import { dropShared, sharedRows, sharedStats } from "@/lib/board-shared";
import { accept, release } from "@/lib/claims";
import { memoryDb, type Db } from "@/lib/db";
import { leadFlags, leads } from "@/lib/db/schema";
import { raiseFlag, resolveFlag } from "@/lib/flags";
import { boardOf, leadSaveWarning, tableOf, writeLead, type Actor } from "@/lib/leads";
import { addUser, createTenant } from "@/lib/tenants";

const BOT: Actor = { kind: "bot", name: "Lead Gen", via: "engine" };

let db: Db;
let t = "";
let owner = "";
let member = "";
let ANN: Actor;
const ids: string[] = [];

async function mk(business: string, extra: Record<string, unknown> = {}) {
  const r = await writeLead(db, t, {}, { business, website: `https://${business.replace(/\W+/g, "").toLowerCase()}.example`, ...extra }, BOT, { create: true });
  if (!r.ok) throw new Error(r.message);
  ids.push(String(r.lead.id));
  return String(r.lead.id);
}

/** What the person's own whole read gives (the old way), by id. */
async function old(user: string, tab: RowsTab) {
  const raw = tab === "table" ? await tableOf(db, t, user) : await boardOf(db, t, user);
  return Object.fromEntries(raw.map((r) => toClientRow(r as Record<string, unknown>)).map((r) => [r.id, r]));
}
/** What the board gives now, after the fingerprint's minute (so a change shows). */
async function now(user: string, tab: RowsTab) {
  dropFingerprint(t);
  const r = await cachedRows(db, t, user, tab);
  return { byId: Object.fromEntries(r.rows.map((x) => [x.id, x])), order: r.rows.map((x) => x.id) };
}
/** Every row written an hour ago: settled, so a change read reads only rows with a newer rev. */
const settleAll = () => db.execute(sql`update leads set updated_at = now() - interval '1 hour'`);

async function same(tab: RowsTab = "board") {
  for (const u of [owner, member]) {
    const n = await now(u, tab);
    expect(n.byId).toEqual(await old(u, tab));
    // the board's order: best score first, then the newest change
    const scores = n.order.map((id) => n.byId[id].leadScore as number | null);
    const firstNull = scores.indexOf(null);
    if (firstNull >= 0) expect(scores.slice(firstNull).every((s) => s === null)).toBe(true);
    const ranked = scores.filter((s): s is number => s !== null);
    expect(ranked).toEqual([...ranked].sort((a, b) => b - a));
  }
}

describe("the board's shared copy", () => {
  beforeEach(async () => {
    dropShared();
    ids.length = 0;
    db = await memoryDb();
    const c = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    t = c.tenant.id;
    owner = c.owner.id;
    member = (await addUser(db, t, "ann@acme.example", "Ann")).id;
    ANN = { kind: "person", name: "Ann", userId: member };
    for (let i = 0; i < 6; i++) await mk(`Shop ${i}`, { lead_score: i % 3 === 0 ? null : 10 + i, industry: "Florist" });
  });
  afterEach(() => {
    delete process.env.PEEK_BOARD_SHARED;
  });

  it("gives an owner and a member exactly their old rows on both tabs, through writes, claims and flags, read whole once", async () => {
    await same("board");
    await same("table");
    const full0 = sharedStats.full;
    await writeLead(db, t, { id: ids[1] }, { pain_point: "No online menu\nThey can try: a menu\nWe propose: Starter Website", lead_score: 99 }, BOT);
    await writeLead(db, t, { id: ids[2] }, { industry: "Bakery" }, ANN); // a person's change to a bot's cell: corrected, and Ann's
    await accept(db, t, ids[3], owner);
    await raiseFlag(db, t, ids[4], "LD03", "not a package name", "validator");
    await mk("Shop new", { lead_score: 50 });
    await same("board");
    await same("table");
    const flag = (await db.select().from(leadFlags).where(eq(leadFlags.leadId, ids[4])))[0];
    await resolveFlag(db, t, ids[4], String(flag.id), "validator");
    await release(db, t, ids[3], { userId: owner, role: "owner" });
    await accept(db, t, ids[5], member);
    await same("board");
    await same("table");
    expect(sharedStats.full).toBe(full0); // every change since was read as a change, not the whole board
  });

  it("keeps Mine out of the shared copy: each person's mark comes from their own read", async () => {
    await accept(db, t, ids[0], owner);
    await writeLead(db, t, { id: ids[1] }, { industry: "Bakery" }, ANN);
    const owners = (await now(owner, "board")).byId;
    const members = (await now(member, "board")).byId;
    expect([owners[ids[0]].mine, owners[ids[1]].mine]).toEqual([true, false]);
    expect([members[ids[0]].mine, members[ids[1]].mine]).toEqual([false, true]);
    const shared = await sharedRows(db, t, "board", "any", async () => "x");
    expect(shared.some((r) => "mine" in r)).toBe(false);
  });

  it("drops rows that leave: archived with a new rev, archived by hand without one, and deleted outright", async () => {
    await settleAll();
    await same();
    await db.execute(sql`update leads set archived = true, rev = nextval('leads_rev_seq') where id = ${ids[0]}`);
    const full0 = sharedStats.full;
    await same();
    expect(sharedStats.full).toBe(full0); // read as a change
    await db.execute(sql`update leads set archived = true where id = ${ids[1]}`); // no rev: only the count shows it
    await same();
    await db.delete(leads).where(eq(leads.id, ids[2]));
    await same();
    const left = (await now(owner, "board")).order;
    expect(left).not.toContain(ids[0]);
    expect(left).not.toContain(ids[1]);
    expect(left).not.toContain(ids[2]);
    expect(sharedStats.full).toBe(full0 + 2);
  });

  it("reads a commit that lands below the newest rev it saw, and a person's write racing a bot's on the same row", async () => {
    // the older rows settled long ago; two recent ones
    await db.execute(sql`update leads set updated_at = now() - interval '1 hour' where id in (${sql.join(ids.slice(0, 4).map((i) => sql`${i}`), sql`, `)})`);
    await same();
    // a write whose rev was given before the newest rev the copy saw, committed after it was read
    const [{ low }] = (await db.execute(sql`select min(rev)::int as low from leads where id in (${ids[4]}, ${ids[5]})`)).rows as { low: number }[];
    await db.execute(sql`update leads set business = 'Late Commit', rev = ${low}, updated_at = now() where id = ${ids[4]}`);
    await mk("Shop later");
    await same();
    expect((await now(owner, "board")).byId[ids[4]].business).toBe("Late Commit");
    // the same row: a person's save, then a bot's, then a failed write; the copy follows the database each time
    await writeLead(db, t, { id: ids[2] }, { industry: "Deli" }, ANN);
    await writeLead(db, t, { id: ids[2] }, { lead_score: 77 }, BOT);
    await same();
    const before = (await now(owner, "board")).byId[ids[2]];
    const bad = await writeLead(db, t, { id: "00000000-0000-0000-0000-000000000000" }, { industry: "Nowhere" }, ANN);
    expect(bad.ok).toBe(false);
    expect((await now(owner, "board")).byId[ids[2]]).toEqual(before);
    expect(before).toMatchObject({ industry: "Deli", leadScore: 77 });
  });

  it("counts flags again when one goes without a time on it", async () => {
    await raiseFlag(db, t, ids[0], "LD03", "not a package name", "validator");
    await raiseFlag(db, t, ids[0], "LD04", "no contact", "validator");
    await settleAll();
    await same();
    const r0 = sharedStats.flagRecount;
    await db.delete(leadFlags).where(eq(leadFlags.leadId, ids[0]));
    await raiseFlag(db, t, ids[1], "LD03", "not a package name", "validator");
    await same();
    expect(sharedStats.flagRecount).toBe(r0 + 1);
    expect((await now(owner, "board")).byId[ids[0]].openFlags).toBe(0);
  });

  it("the save warning's names come from the copy, a lead made a moment ago included, and warn as the whole read did", async () => {
    await same();
    await mk("Bella Pizza");
    const names = await liveNames(db, t);
    const live = await db.select({ id: leads.id }).from(leads).where(eq(leads.archived, false));
    expect(names!.map((n) => n.id).sort()).toEqual(live.map((l) => String(l.id)).sort());
    for (const pain_point of ["Bella Pizza ranks above them for flowers", "Their site has no menu"]) {
      expect(await leadSaveWarning(db, t, ids[0], { pain_point }, names)).toBe(await leadSaveWarning(db, t, ids[0], { pain_point }));
    }
    process.env.PEEK_BOARD_SHARED = "0";
    expect(await liveNames(db, t)).toBeNull();
  });

  it("PEEK_BOARD_SHARED=0 returns to each person's own whole read", async () => {
    process.env.PEEK_BOARD_SHARED = "0";
    const s = { ...sharedStats };
    await writeLead(db, t, { id: ids[1] }, { industry: "Bakery" }, ANN);
    await same("board");
    await same("table");
    expect(sharedStats).toEqual(s);
  });
});
