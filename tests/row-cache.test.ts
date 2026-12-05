// Wide rows kept by their content hash: the Site Builder's queue and the pushed lists read a row in full only when it
// changed, and give the same answer as reading everything; PEEK_ROW_CACHE=0 reads everything. Invented leads.
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { memoryDb, type Db } from "@/lib/db";
import { writeLead, type Actor } from "@/lib/leads";
import { dropRowCache, listData, rowCacheStats } from "@/lib/row-cache";
import { sampleQueue, saveDraft } from "@/lib/samples";
import { saveList } from "@/lib/send-next";
import { createTenant } from "@/lib/tenants";

const NOMAP = async () => "";
const V3 = { headline: "Fresh tacos, made to order", about: "A neighbourhood taqueria with tacos, burritos and aguas frescas, open every day.", cta: "Message us on WhatsApp" };
let db: Db;
let t = "";
let OLU: Actor;
const ids: string[] = [];
const mk = async (business: string) => {
  const r = await writeLead(db, t, {}, { business, industry: "Mexican restaurant", package: "Starter Website", listing_evidence: "Google listing: 4.6★ (212 reviews), Mexican restaurant, open 7 days",
    pain_point: "Found only through the Google listing\nThey can try: a page\nWe propose: Starter Website" }, OLU, { create: true });
  if (!r.ok) throw new Error(r.message);
  ids.push(String(r.lead.id));
};
const queue = () => sampleQueue(db, t, 20, NOMAP);

describe("rows kept by their hash", () => {
  beforeEach(async () => {
    dropRowCache();
    ids.length = 0;
    db = await memoryDb();
    const c = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    t = c.tenant.id;
    OLU = { kind: "person", name: "Olu", userId: c.owner.id };
    for (const b of ["Taco Uno", "Taco Dos", "Taco Tres"]) await mk(b);
    await saveDraft(db, t, ids[0], "eat", V3, "Site Builder", NOMAP);
  });
  afterEach(() => {
    delete process.env.PEEK_ROW_CACHE;
  });

  it("the queue reads a row in full only when it changed, and answers as before", async () => {
    const first = await queue();
    expect(first.map((i) => i.facts.business).sort()).toEqual(["Taco Dos", "Taco Tres"]);
    const miss = rowCacheStats.miss;
    expect(await queue()).toEqual(first);
    expect(rowCacheStats.miss).toBe(miss); // nothing changed: no row read in full
    await writeLead(db, t, { id: ids[2] }, { business: "Taco Tres Hermanos" }, OLU);
    const after = await queue();
    expect(rowCacheStats.miss).toBe(miss + 1); // only the changed lead
    expect(after.map((i) => i.facts.business).sort()).toEqual(["Taco Dos", "Taco Tres Hermanos"]);
    process.env.PEEK_ROW_CACHE = "0";
    expect(await queue()).toEqual(after);
  });

  it("a pushed list is read in full only when it changed", async () => {
    expect(await listData(db, t, "send-next")).toBeNull();
    await saveList(db, t, "send-next", { next: [{ id: ids[0] }] }, "validator");
    expect(await listData(db, t, "send-next")).toEqual({ next: [{ id: ids[0] }] });
    const miss = rowCacheStats.miss;
    expect(await listData(db, t, "send-next")).toEqual({ next: [{ id: ids[0] }] });
    expect(rowCacheStats.miss).toBe(miss);
    await saveList(db, t, "send-next", { next: [{ id: ids[1] }] }, "validator");
    expect(await listData(db, t, "send-next")).toEqual({ next: [{ id: ids[1] }] });
    expect(rowCacheStats.miss).toBe(miss + 1);
  });
});
