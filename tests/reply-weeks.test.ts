// Sent and replied per channel, the last 7 days and the 7 before, from lead_sends: the Leads page's block and
// GET /v1/stats/replies. Invented rows; the company's days in its own zone.
import { eq } from "drizzle-orm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ReplyWeeksBlock from "@/app/leads/reply-weeks";
import { mintKey } from "@/lib/api-keys";
import { memoryDb, type Db } from "@/lib/db";
import { leadSends, leads, tenants } from "@/lib/db/schema";
import { replyWeeks } from "@/lib/reply-weeks";
import { createTenant } from "@/lib/tenants";

let current: Db;
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => current }));

// 2026-11-30 10:00 in Tokyo; the last 7 days are 11-24 to 11-30, the 7 before 11-17 to 11-23
const NOW = new Date("2026-11-30T01:00:00Z");
const at = (tokyo: string) => new Date(`${tokyo}+09:00`);

describe("replies by week", () => {
  let t = "";
  beforeEach(async () => {
    current = await memoryDb();
    t = (await createTenant(current, "Acme", "acme", { email: "o@acme.example", name: "Olu" })).tenant.id;
    await current.update(tenants).set({ settings: { timezone: "Asia/Tokyo" } }).where(eq(tenants.id, t));
    const send = async (channel: string, sentAt: Date, repliedAt: Date | null = null) => {
      const [l] = await current.insert(leads).values({ tenantId: t, business: `L${sentAt.getTime()}${channel}` }).returning();
      await current.insert(leadSends).values({ tenantId: t, leadId: l.id, channel, variant: "no_sample", sentAt, repliedAt });
    };
    await send("email", at("2026-11-30T08:00:00"));
    await send("email", at("2026-11-24T00:00:00"), at("2026-11-26T09:00:00"));
    await send("email", at("2026-11-25T12:00:00"));
    await send("email", at("2026-11-23T23:59:00"), at("2026-11-29T10:00:00")); // the 7 before, answered later
    await send("email", at("2026-11-17T00:00:00"));
    await send("email", at("2026-11-16T23:00:00"), at("2026-11-18T00:00:00")); // before both windows
    await send("whatsapp", at("2026-11-28T10:00:00"));
    const other = (await createTenant(current, "Beta", "beta", { email: "o@beta.example", name: "Bo" })).tenant.id;
    const [x] = await current.insert(leads).values({ tenantId: other, business: "Theirs" }).returning();
    await current.insert(leadSends).values({ tenantId: other, leadId: x.id, channel: "email", variant: "no_sample", sentAt: at("2026-11-29T10:00:00"), repliedAt: at("2026-11-29T11:00:00") });
  });

  it("counts each week's first messages and how many of them have an answer, per channel, in the company's days", async () => {
    const w = await replyWeeks(current, t, NOW);
    console.log(`replies: ${JSON.stringify(w)}`);
    expect(w.last_7_days).toEqual({ from: "2026-11-24", to: "2026-11-30", email: { sent: 3, replied: 1, rate: 0.333 }, whatsapp: { sent: 1, replied: 0, rate: 0 } });
    expect(w.the_7_before).toEqual({ from: "2026-11-17", to: "2026-11-23", email: { sent: 2, replied: 1, rate: 0.5 }, whatsapp: { sent: 0, replied: 0, rate: null } });
  });

  it("the Leads block shows them, a channel with nothing sent as a dash", async () => {
    const html = renderToStaticMarkup(createElement(ReplyWeeksBlock, { w: await replyWeeks(current, t, NOW) }));
    expect(html).toContain("3 sent · 1 replied · 33%");
    expect(html).toContain("0 sent · 0 replied · –");
  });

  it("GET /v1/stats/replies answers the same counts, then 304 while unchanged", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: NOW });
    try {
      const token = (await mintKey(current, t, "validator", ["board:read"])).token;
      const { GET } = await import("@/app/v1/stats/replies/route");
      const ask = (etag?: string) => GET(new Request("http://peek.test/v1/stats/replies", { headers: { authorization: `Bearer ${token}`, ...(etag ? { "if-none-match": etag } : {}) } }));
      const r = await ask();
      expect(r.status).toBe(200);
      expect((await r.json()).last_7_days.email).toEqual({ sent: 3, replied: 1, rate: 0.333 });
      expect((await ask(r.headers.get("etag")!)).status).toBe(304);
    } finally {
      vi.useRealTimers();
    }
  });
});
