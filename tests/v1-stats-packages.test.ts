// GET /v1/stats/packages: counts per package in a window (sent by channel, replied, meeting, client), older Package
// names folded into the kept four, other names counted apart as not kept, leads with no package apart; counts only. A key
// with board:read; none, or bad days, refused. Invented leads.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mintKey } from "@/lib/api-keys";
import { memoryDb, type Db } from "@/lib/db";
import { leadSends, leads } from "@/lib/db/schema";
import { keptName } from "@/lib/package-names";
import { createTenant, updateSettings } from "@/lib/tenants";

let current: Db;
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => current }));
const get = async (q: string, token?: string) => {
  const { GET } = await import("@/app/v1/stats/packages/route");
  return GET(new Request(`http://peek.test/v1/stats/packages${q}`, { headers: token ? { authorization: `Bearer ${token}` } : {} }));
};
const at = (s: string) => new Date(s);

describe("the name map", () => {
  it("folds the older names into the kept four, any case and spacing; a bigger offer stays itself", () => {
    expect(keptName("SMB Website Care Retainer")).toBe("Monthly Website Care");
    expect(keptName("  starter   website ")).toBe("Starter Website");
    expect(keptName("Boost Your NYC Business with 24/7 AI Customer Support – Only $149-$299/mo + $299 Setup")).toBe("AI Agent Setup");
    expect(keptName("Upgrade Your Website for $690–$990: Modern")).toBe("Website Upgrade");
    expect(keptName("Acme ERP Suite")).toBeNull();
    expect(keptName("")).toBeNull();
  });
});

describe("GET /v1/stats/packages", () => {
  let token = "";
  beforeEach(async () => {
    current = await memoryDb();
    const t = (await createTenant(current, "Acme", "acme", { email: "o@acme.example", name: "Olu" })).tenant.id;
    await updateSettings(current, t, () => ({ timezone: "UTC" }));
    token = (await mintKey(current, t, "validator", ["board:read"])).token;
    const lead = async (business: string, pkg: string | null, result: string | null = null, resultDate: string | null = null) =>
      (await current.insert(leads).values({ tenantId: t, business, package: pkg, result, resultDate }).returning())[0].id;
    const a = await lead("A", "Starter Website", "Client", "2026-11-20");
    const b = await lead("B", "SMB Website Care Retainer", "Meeting", "2026-11-21");
    const c = await lead("C", "Acme ERP Suite");
    const e = await lead("E", null);
    const f = await lead("F", "Starter Website"); // sent before the window
    const send = (leadId: string, channel: string, sentAt: string, repliedAt: string | null = null) => ({ tenantId: t, leadId, channel, variant: "link_first", sentAt: at(sentAt), repliedAt: repliedAt ? at(repliedAt) : null });
    await current.insert(leadSends).values([
      send(a, "email", "2026-11-10T10:00:00Z", "2026-11-12T10:00:00Z"),
      send(a, "whatsapp", "2026-11-11T10:00:00Z"),
      send(b, "email", "2026-11-12T10:00:00Z", "2026-11-14T10:00:00Z"),
      send(c, "email", "2026-11-13T10:00:00Z"),
      send(e, "email", "2026-11-13T10:00:00Z"),
      send(f, "email", "2026-10-01T10:00:00Z"),
    ]);
  });

  it("counts per kept package, the rest apart, in the window; and says the kept names and the map", async () => {
    const r = await get("?from=2026-11-01&to=2026-11-30", token);
    expect(r.status).toBe(200);
    const j = await r.json();
    expect(j.packages).toEqual([
      { name: "Starter Website", kept: true, sent: { email: 1, whatsapp: 1 }, replied: 1, meeting: 1, client: 1 },
      { name: "Monthly Website Care", kept: true, sent: { email: 1, whatsapp: 0 }, replied: 1, meeting: 1, client: 0 },
      { name: "Acme ERP Suite", kept: false, sent: { email: 1, whatsapp: 0 }, replied: 0, meeting: 0, client: 0 },
    ]);
    expect(j.unnamed).toEqual({ sent: { email: 1, whatsapp: 0 }, replied: 0, meeting: 0, client: 0 });
    expect(j.kept_names).toEqual(["Starter Website", "Monthly Website Care", "AI Agent Setup", "Website Upgrade"]);
    expect(j.names["smb website care retainer"]).toBe("Monthly Website Care");
    expect(JSON.stringify(j.packages) + JSON.stringify(j.unnamed)).not.toMatch(/"A"|"B"|"C"|"E"|"F"/); // counts, never a lead
  });

  it("refuses no key, bad days, from after to, and more than a year", async () => {
    expect((await get("?from=2026-11-01&to=2026-11-30")).status).toBe(401);
    expect((await get("?from=2026-13-01&to=2026-11-30", token)).status).toBe(400);
    expect((await get("?from=2026-11-30&to=2026-11-01", token)).status).toBe(400);
    expect((await get("?from=2025-01-01&to=2026-11-30", token)).status).toBe(400);
    expect((await get("", token)).status).toBe(200); // the last 30 days
  });
});
