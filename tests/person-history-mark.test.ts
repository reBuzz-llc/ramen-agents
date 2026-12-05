// The list read's person mark: each lead carries the id of the newest history entry a person made (null when none), so
// a reader that needs only people's entries reads a history again only when the mark changed. Invented leads.
import { beforeEach, describe, expect, it } from "vitest";
import { memoryDb, type Db } from "@/lib/db";
import { leadCells } from "@/lib/db/schema";
import { fieldsOf, historyOf, listLeads, writeLead, type Actor } from "@/lib/leads";
import { addUser, createTenant } from "@/lib/tenants";

const BOT: Actor = { kind: "bot", name: "Lead Gen", via: "engine" };
let db: Db;
let t = "";
let ANN: Extract<Actor, { kind: "person" }>;

async function mk(business: string) {
  const r = await writeLead(db, t, {}, { business, website: `https://${business.replace(/\W+/g, "").toLowerCase()}.example`, industry: "Florist" }, BOT, { create: true });
  if (!r.ok) throw new Error(r.message);
  return String(r.lead.id);
}
const marks = async (fields = "slim") => {
  const f = fieldsOf(fields);
  if (!f.ok) throw new Error(f.message);
  return Object.fromEntries((await listLeads(db, t, { since: 0, limit: 500 }, f.keys)).leads.map((l) => [l.id, l.person_history_id]));
};
const newest = async (id: string) => (await historyOf(db, t, id)).filter((h) => h.actor.kind === "person").map((h) => h.id)[0] ?? null;

describe("the person mark on a list read", () => {
  beforeEach(async () => {
    db = await memoryDb();
    const c = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    t = c.tenant.id;
    ANN = { kind: "person", name: "Ann", userId: (await addUser(db, t, "ann@acme.example", "Ann")).id };
  });

  it("is null until a person writes, then their newest entry's id; a bot's write after leaves it", async () => {
    const a = await mk("Shop A");
    const b = await mk("Shop B");
    expect(await marks()).toEqual({ [a]: null, [b]: null });
    await writeLead(db, t, { id: a }, { industry: "Bakery" }, ANN);
    const first = await newest(a);
    expect(first).not.toBeNull();
    expect(await marks()).toEqual({ [a]: first, [b]: null });
    await writeLead(db, t, { id: a }, { lead_score: 80 }, BOT);
    expect((await marks())[a]).toBe(first);
    await writeLead(db, t, { id: a }, { industry: "Deli" }, ANN);
    expect((await marks())[a]).toBe(await newest(a));
    expect((await marks())[a]).toBeGreaterThan(first!);
  });

  it("counts an entry a person made without changing the row's cells, and comes with any fields asked for", async () => {
    const a = await mk("Shop A");
    const [h] = await db.insert(leadCells).values({ tenantId: t, leadId: a, column: "cleared", new: {}, actorKind: "person", actorName: "Ann", actorUserId: ANN.userId }).returning();
    for (const f of ["business", "slim", "all"]) expect((await marks(f))[a]).toBe(h.id);
  });

  it("keeps another company's entries out", async () => {
    const a = await mk("Shop A");
    const other = await createTenant(db, "Other", "other", { email: "o@other.example", name: "Oz" });
    await db.insert(leadCells).values({ tenantId: other.tenant.id, leadId: a, column: "industry", new: "x", actorKind: "person", actorName: "Oz" });
    expect((await marks())[a]).toBeNull();
  });

  it("is not taken as a cell when a reader sends a row back", async () => {
    const a = await mk("Shop A");
    expect((await writeLead(db, t, { id: a }, { industry: "Cafe", person_history_id: 5 }, BOT)).ok).toBe(true);
  });
});
