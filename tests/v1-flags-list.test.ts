// GET /v1/flags: the company's lead flags as ids and rule codes, filtered by actor and status, in id pages, with an
// ETag that changes when a flag is added or resolved. Invented rows.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mintKey } from "@/lib/api-keys";
import { memoryDb, type Db } from "@/lib/db";
import { leadFlags, leads } from "@/lib/db/schema";
import { createTenant } from "@/lib/tenants";
import { eq } from "drizzle-orm";

let current: Db;
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => current }));

describe("GET /v1/flags", () => {
  let token = "";
  let other = "";
  beforeEach(async () => {
    current = await memoryDb();
    const t = (await createTenant(current, "Acme", "acme", { email: "o@acme.example", name: "Olu" })).tenant.id;
    const t2 = (await createTenant(current, "Beta", "beta", { email: "o@beta.example", name: "Bo" })).tenant.id;
    token = (await mintKey(current, t, "validator", ["board:read"])).token;
    const [a] = await current.insert(leads).values({ tenantId: t, business: "A" }).returning();
    const [b] = await current.insert(leads).values({ tenantId: t2, business: "B" }).returning();
    await current.insert(leadFlags).values([
      { tenantId: t, leadId: a.id, rule: "LD01", detail: "secret detail", actor: "validator" },
      { tenantId: t, leadId: a.id, rule: "LD02", actor: "validator", status: "resolved" },
      { tenantId: t, leadId: a.id, rule: "LD03", actor: "someone" },
      { tenantId: t2, leadId: b.id, rule: "LD01", actor: "validator" },
    ]);
    other = b.id;
  });
  const get = async (q: string, tag?: string) => {
    const { GET } = await import("@/app/v1/flags/route");
    return GET(new Request(`http://peek.test/v1/flags${q}`, { headers: { authorization: `Bearer ${token}`, ...(tag ? { "if-none-match": tag } : {}) } }));
  };

  it("ids and rules only, this company's, by actor and status; 304 while unchanged; pages by id", async () => {
    const r = await get("?actor=validator&status=open");
    const j = await r.json();
    expect(j.flags.map((f: { rule: string }) => f.rule)).toEqual(["LD01"]);
    expect(Object.keys(j.flags[0]).sort()).toEqual(["created_at", "id", "row_id", "rule", "status"]);
    expect(JSON.stringify(j)).not.toMatch(/secret detail/);
    expect(JSON.stringify(j)).not.toContain(other);
    const tag = r.headers.get("etag")!;
    expect((await get("?actor=validator&status=open", tag)).status).toBe(304);
    await current.update(leadFlags).set({ status: "resolved" }).where(eq(leadFlags.rule, "LD01"));
    expect((await get("?actor=validator&status=open", tag)).status).toBe(200);
    const p1 = await (await get("?limit=1")).json();
    expect([p1.flags.length, p1.more]).toEqual([1, true]);
    const p2 = await (await get(`?limit=5&after=${p1.next}`)).json();
    expect(p2.flags.length + 1).toBe(3);
    expect((await get("?status=closed")).status).toBe(400);
  });
});
