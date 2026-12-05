// The Monday send pack: ten leads taken per person from Send next's order, never one someone else
// holds or one already sent; Mark sent sends it as the person, closes the claim and tops the pack up; the owner sees all.
import { describe, expect, it } from "vitest";
import { accept, holderOf } from "@/lib/claims";
import { memoryDb } from "@/lib/db";
import { raiseFlag } from "@/lib/flags";
import { getLead, writeLead, type Actor } from "@/lib/leads";
import { allPacks, fillPack, giveBack, markPackSent, PACK, packChoices, packFilterOf, packOf } from "@/lib/send-pack";
import { createTenant } from "@/lib/tenants";
import { leads, tenants, users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import type { Db } from "@/lib/db";
import { saveBoardAsList } from "./helpers/saved-send-list";

const addUser = async (db: Db, tenantId: string, u: { email: string; name: string; role: "member" }) =>
  (await db.insert(users).values({ tenantId, ...u }).returning())[0];

const ENGINE: Actor = { kind: "bot", name: "Outreach Writer", via: "engine" };

async function board(n: number) {
  const db = await memoryDb();
  const { tenant, owner } = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
  // a goal above the pack size, so these tests see the pack's own ten (the daily goals: tests/send-goals.test.ts)
  await db.update(tenants).set({ settings: { sendGoals: { email: 50, whatsapp: 50 } } }).where(eq(tenants.id, tenant.id));
  const ids: string[] = [];
  for (let i = 0; i < n; i++) {
    const r = await writeLead(db, tenant.id, {}, { business: `Shop ${String(i).padStart(2, "0")}`, website: `https://shop${i}.example`, business_email: `hi@shop${i}.example`, draft_email: i === 3 ? "skip: chain" : `Hi ${i}`, lead_score: 100 - i }, ENGINE, { create: true });
    if (!r.ok) throw new Error(r.message);
    ids.push(r.lead.id);
  }
  await saveBoardAsList(db, tenant.id);
  return { db, tenantId: tenant.id, owner, ids };
}

describe("send pack", () => {
  it("fills to ten from Send next, skipping a skipped draft and a lead someone else holds; two people never share one", async () => {
    const { db, tenantId, owner, ids } = await board(25);
    const sam = await addUser(db, tenantId, { email: "sam@acme.example", name: "Sam", role: "member" });
    await accept(db, tenantId, ids[0], sam.id); // Sam already holds the best one
    expect(await fillPack(db, tenantId, owner.id)).toBe(PACK);
    const mine = await packOf(db, tenantId, owner.id);
    expect(mine).toHaveLength(PACK);
    expect(mine.map((l) => l.business)).not.toContain("Shop 00");
    expect(mine.map((l) => l.business)).not.toContain("Shop 03");
    expect(await fillPack(db, tenantId, owner.id)).toBe(0); // full
    expect(await fillPack(db, tenantId, sam.id)).toBe(PACK - 1);
    const sams = await packOf(db, tenantId, sam.id);
    expect(sams.some((l) => mine.some((m) => m.id === l.id))).toBe(false);
    const all = await allPacks(db, tenantId);
    expect(all.map((p) => [p.name, p.leads.length]).sort()).toEqual([
      ["Olu", PACK],
      ["Sam", PACK],
    ]);
  });

  it("gives one lead or the whole pack back to Send next, only the person's own", async () => {
    const { db, tenantId, owner } = await board(25);
    const sam = await addUser(db, tenantId, { email: "sam@acme.example", name: "Sam", role: "member" });
    await fillPack(db, tenantId, owner.id);
    await fillPack(db, tenantId, sam.id);
    const mine = await packOf(db, tenantId, owner.id);
    const sams = await packOf(db, tenantId, sam.id);
    expect(await giveBack(db, tenantId, owner.id, [mine[0].id, sams[0].id])).toBe(1); // Sam's lead is not mine to give
    expect((await packOf(db, tenantId, owner.id)).map((l) => l.id)).not.toContain(mine[0].id);
    expect(await packOf(db, tenantId, sam.id)).toHaveLength(PACK);
    expect(await giveBack(db, tenantId, owner.id, "all")).toBe(PACK - 1);
    expect(await packOf(db, tenantId, owner.id)).toEqual([]);
    expect(await fillPack(db, tenantId, owner.id)).toBe(PACK); // what went back can be taken again
  });

  it("shows open flags inline; Mark sent sends as the person, closes the claim and tops up", async () => {
    const { db, tenantId, owner, ids } = await board(15);
    await fillPack(db, tenantId, owner.id);
    const first = (await packOf(db, tenantId, owner.id))[0];
    await raiseFlag(db, tenantId, first.id, "OW09", "an invented figure", "validator");
    expect((await packOf(db, tenantId, owner.id))[0].flags).toEqual([{ rule: "OW09", detail: "an invented figure", changed: false }]);

    const r = await markPackSent(db, tenantId, first.id, { userId: owner.id, name: "Olu" }, new Date("2026-11-09T09:00:00Z"));
    expect(r).toEqual({ ok: true, added: 1 });
    const lead = await getLead(db, tenantId, { id: first.id });
    expect(lead).toMatchObject({ email_status: "Email Sent", result: "Emailed", result_date: "2026-11-09", sent_by: ["Olu"] });
    expect(await holderOf(db, tenantId, first.id)).toBeNull();
    const after = await packOf(db, tenantId, owner.id);
    expect(after).toHaveLength(PACK);
    expect(after.map((l) => l.id)).not.toContain(first.id);
    expect(ids).toContain(first.id);
  });

  it("refuses to mark a lead that is not in the person's pack", async () => {
    const { db, tenantId, owner, ids } = await board(3);
    const sam = await addUser(db, tenantId, { email: "sam@acme.example", name: "Sam", role: "member" });
    await accept(db, tenantId, ids[0], sam.id);
    expect(await markPackSent(db, tenantId, ids[0], { userId: owner.id, name: "Olu" })).toEqual({ ok: false, error: "This lead is not in your pack any more." });
    expect((await getLead(db, tenantId, { id: ids[0] }))?.email_status).toBeNull();
  });

  // Shops 00-11 alternate: even ones are bakeries in Springfield, ST on the Starter package, odd ones are salons in Rivertown, ST
  const tag = async (db: Db, tenantId: string, ids: string[]) => {
    for (const [i, id] of ids.entries()) {
      await db.update(leads).set(i % 2 === 0 ? { industry: "Bakery", city: "Springfield", state: "ST", package: "Starter" } : { industry: "Hair salon", city: "Rivertown", state: "ST", package: "Plus" }).where(eq(leads.id, id));
    }
  };

  it("fills only the leads that fit a filter, in Send next's order, up to the pack size", async () => {
    const { db, tenantId, owner, ids } = await board(40);
    await tag(db, tenantId, ids);
    expect(await fillPack(db, tenantId, owner.id, { group: "Food and drink", city: "Springfield, ST", pkg: "Starter" })).toBe(PACK);
    const mine = await packOf(db, tenantId, owner.id);
    const n = (l: { business: string }) => Number(l.business.slice(5));
    expect(mine.every((l) => n(l) % 2 === 0)).toBe(true);
    // Shop 03 has a skipped draft but is odd; the evens in order from the top of Send next
    expect(mine.map(n)).toEqual([...mine.map(n)].sort((a, b) => a - b));
    expect(mine.map(n)).toEqual([0, 2, 4, 6, 8, 10, 12, 14, 16, 18]);
  });

  it("takes nothing when no lead fits the filter, and counts what each choice holds", async () => {
    const { db, tenantId, owner, ids } = await board(12);
    await tag(db, tenantId, ids);
    expect(await fillPack(db, tenantId, owner.id, { city: "Nowhere, ST" })).toBe(0);
    expect(await fillPack(db, tenantId, owner.id, { group: "Food and drink", sample: "yes" })).toBe(0); // no sample sites here
    expect(await packOf(db, tenantId, owner.id)).toEqual([]);
    const c = await packChoices(db, tenantId);
    // Shop 03 is a skipped draft, so 11 leads are on offer: 6 even (bakery) and 5 odd (salon)
    expect(c.total).toBe(11);
    expect(c.groups).toEqual([["Food and drink", 6], ["Beauty and fitness", 5]]);
    expect(c.cities).toEqual([["Springfield, ST", 6], ["Rivertown, ST", 5]]);
    expect(c.pkgs).toEqual([["Starter", 6], ["Plus", 5]]);
    expect(c.sample).toEqual({ yes: 0, no: 11 });
    expect(c.leads).toHaveLength(11);
    expect(c.leads[0]).toEqual({ group: "Food and drink", city: "Springfield, ST", pkg: "Starter", sample: false });
  });

  it("reads a filter from a request: known keys only, no empty or over-long text, sample yes or no", () => {
    expect(packFilterOf({ group: " Shops ", city: "Springfield, ST", pkg: "Starter", sample: "yes", extra: "x" })).toEqual({ group: "Shops", city: "Springfield, ST", pkg: "Starter", sample: "yes" });
    expect(packFilterOf({ group: "", city: "   ", pkg: "x".repeat(121), sample: "maybe" })).toEqual({ group: undefined, city: undefined, pkg: undefined, sample: undefined });
    expect(packFilterOf({ group: 5, sample: true })).toEqual({ group: undefined, city: undefined, pkg: undefined, sample: undefined });
    expect(packFilterOf(null)).toEqual({});
    expect(packFilterOf("shops")).toEqual({});
  });
});
