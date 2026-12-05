// GET /v1/samples/queue's ETag: the same answer again with its tag is a 304 with nothing in it; a caller with no tag
// gets the full answer as before; a change in the queue answers 200 with a new tag. Invented leads.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mintKey } from "@/lib/api-keys";
import { memoryDb, type Db } from "@/lib/db";
import { writeLead, type Actor } from "@/lib/leads";
import { createTenant } from "@/lib/tenants";

let current: Db;
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => current }));

describe("the samples queue's ETag", () => {
  let token = "";
  let tenantId = "";
  let owner: Actor = { kind: "person", name: "Olu", userId: "" };
  const mk = (business: string) =>
    writeLead(current, tenantId, {}, { business, industry: "Mexican restaurant", package: "Starter Website", listing_evidence: "Google listing: 4.6★ (212 reviews), Mexican restaurant, open 7 days", pain_point: "No online menu\nThey can try: a menu\nWe propose: Starter Website" }, owner, { create: true });
  beforeEach(async () => {
    current = await memoryDb();
    const t = await createTenant(current, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    tenantId = t.tenant.id;
    owner = { kind: "person", name: "Olu", userId: t.owner.id };
    token = (await mintKey(current, tenantId, "engine", ["board:read", "board:write"])).token;
    await mk("Old Taqueria");
  });

  it("answers 304 while unchanged, the full answer without a tag, and a new tag once the queue changes", async () => {
    const { GET } = await import("@/app/v1/samples/queue/route");
    const ask = (etag?: string) => GET(new Request("http://peek.test/v1/samples/queue?limit=10", { headers: { authorization: `Bearer ${token}`, ...(etag ? { "if-none-match": etag } : {}) } }));
    const first = await ask();
    expect(first.status).toBe(200);
    const tag = first.headers.get("etag")!;
    expect(tag).toMatch(/^W\/"samples-queue-[0-9a-f]{24}"$/);
    const body = await first.json();
    expect(body.items.map((i: { facts: { business: string } }) => i.facts.business)).toEqual(["Old Taqueria"]);
    const again = await ask(tag);
    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");
    const plain = await ask();
    expect(plain.status).toBe(200);
    expect(await plain.json()).toEqual(body);
    await mk("New Taqueria");
    const changed = await ask(tag);
    expect(changed.status).toBe(200);
    expect(changed.headers.get("etag")).not.toBe(tag);
    expect((await changed.json()).items).toHaveLength(2);
  });
});
