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

  it("each metered read and each 304 adds to its route's day", async () => {
    const d = await memoryDb();
    vi.doMock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => d }));
    vi.resetModules();
    const t = (await createTenant(d, "Acme", "acme", { email: "o@acme.example", name: "Olu" })).tenant.id;
    const { token } = await mintKey(d, t, "engine", ["board:read"]);
    const { GET } = await import("@/app/v1/boards/[board]/rows/route");
    const ask = (h: Record<string, string> = {}) => GET(new Request("http://p.test/v1/boards/leads/rows", { headers: { authorization: `Bearer ${token}`, ...h } }), { params: Promise.resolve({ board: "leads" }) });
    const first = await ask();
    expect(first.status).toBe(200);
    expect((await ask({ "if-none-match": first.headers.get("etag")! })).status).toBe(304);
    const rows = await d.select().from(apiKeyRoutes);
    expect(rows.map((r) => [r.route, r.requests, r.notModified])).toEqual([["GET /v1/boards/leads/rows", 2, 1]]);
    expect(rows[0].bytes).toBeGreaterThan(0);
    vi.doUnmock("@/lib/db");
  });
});
