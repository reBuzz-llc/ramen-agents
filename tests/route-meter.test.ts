// Reads counted by route as well as by key and day (which reads cost the most): the method and the path with ids as
// :id, numbers as :n and a photo's name as :name; a 304 counted as one. Invented key.
import { describe, expect, it, vi } from "vitest";
import { mintKey } from "@/lib/api-keys";
import { routeOf } from "@/lib/board-api";
import { memoryDb } from "@/lib/db";
import { apiKeyRoutes } from "@/lib/db/schema";
import { createTenant } from "@/lib/tenants";

describe("a read's route", () => {
  it("names the route, not the row", () => {
    expect(routeOf(new Request("http://p.test/v1/rows/0b9a3a52-7f3e-4a44-9d1e-3f6d2c1b0a99/history?limit=5"))).toBe("GET /v1/rows/:id/history");
    expect(routeOf(new Request("http://p.test/v1/samples/0b9a3a527f3e4a449d1e3f6d2c1b0a99/photos/front-2x.webp", { method: "PUT", body: "x" }))).toBe("PUT /v1/samples/:id/photos/:name");
    expect(routeOf(new Request("http://p.test/v1/boards/leads/rows?since=12"))).toBe("GET /v1/boards/leads/rows");
    expect(routeOf(new Request("http://p.test/v1/tasks/42"))).toBe("GET /v1/tasks/:n");
  });

  it("each request adds to its route's day, a metered read its bytes and a 304 its count", async () => {
    const d = await memoryDb();
    vi.doMock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => d }));
    vi.resetModules();
    const t = (await createTenant(d, "Acme", "acme", { email: "o@acme.example", name: "Olu" })).tenant.id;
    const { token } = await mintKey(d, t, "engine", ["board:read", "board:write"]);
    const { GET } = await import("@/app/v1/boards/[board]/rows/route");
    const ask = (h: Record<string, string> = {}) => GET(new Request("http://p.test/v1/boards/leads/rows", { headers: { authorization: `Bearer ${token}`, ...h } }), { params: Promise.resolve({ board: "leads" }) });
    const first = await ask();
    expect(first.status).toBe(200);
    expect((await ask({ "if-none-match": first.headers.get("etag")! })).status).toBe(304);
    // a write is counted on its route too (one line per route; no bytes)
    const { PATCH } = await import("@/app/v1/rows/[id]/route");
    await PATCH(new Request("http://p.test/v1/rows/0b9a3a52-7f3e-4a44-9d1e-3f6d2c1b0a99", { method: "PATCH", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: "{}" }), { params: Promise.resolve({ id: "0b9a3a52-7f3e-4a44-9d1e-3f6d2c1b0a99" }) });
    await new Promise((r) => setTimeout(r, 50)); // the key check's count is not awaited
    const rows = (await d.select().from(apiKeyRoutes)).filter((r) => r.route.startsWith("GET"));
    const writes = (await d.select().from(apiKeyRoutes)).filter((r) => r.route.startsWith("PATCH"));
    expect(writes.map((r) => [r.route, r.requests, r.bytes])).toEqual([["PATCH /v1/rows/:id", 1, 0]]);
    expect(rows.map((r) => [r.route, r.requests, r.notModified])).toEqual([["GET /v1/boards/leads/rows", 2, 1]]);
    expect(rows[0].bytes).toBeGreaterThan(0);
    vi.doUnmock("@/lib/db");
  });
});

describe("the sample list's ETag", () => {
  it("304 while nothing changed; a sample's change or an open request changes it; the query is part of it", async () => {
    const d = await memoryDb();
    vi.doMock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => d }));
    vi.resetModules();
    const { leads, samples, sampleRequests } = await import("@/lib/db/schema");
    const { eq } = await import("drizzle-orm");
    const t = (await createTenant(d, "Acme", "acme", { email: "o@acme.example", name: "Olu" })).tenant.id;
    const { token } = await mintKey(d, t, "engine", ["board:read"]);
    const [lead] = await d.insert(leads).values({ tenantId: t, business: "Delta Deli" }).returning();
    const [s] = await d.insert(samples).values({ tenantId: t, leadId: lead.id, slug: "delta-deli", template: "t" }).returning();
    const { GET } = await import("@/app/v1/samples/route");
    const ask = (q = "", tag?: string) => GET(new Request(`http://p.test/v1/samples${q}`, { headers: { authorization: `Bearer ${token}`, ...(tag ? { "if-none-match": tag } : {}) } }));
    const first = await ask();
    const tag = first.headers.get("etag")!;
    expect([first.status, (await first.json()).samples.length]).toEqual([200, 1]);
    const again = await ask("", tag);
    expect([again.status, await again.text()]).toEqual([304, ""]);
    expect((await ask("?status=shell", tag)).status).toBe(200); // another query, another tag
    await d.insert(sampleRequests).values({ tenantId: t, sampleId: s.id, text: "Bigger logo", byName: "Olu", madeOnVersion: 1 } as never);
    const withRequest = await ask("", tag);
    expect(withRequest.status).toBe(200);
    expect((await withRequest.json()).samples[0].openRequests).toBe(1);
    const tag2 = withRequest.headers.get("etag")!;
    await d.update(samples).set({ note: "changed" }).where(eq(samples.id, s.id));
    expect((await ask("", tag2)).status).toBe(200);
    vi.doUnmock("@/lib/db");
  });
});
