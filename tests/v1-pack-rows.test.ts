// GET /v1/leads/pack-rows: the leads about to be sent as ids, in_pack (taken, not sent) and next (what
// Fill my pack or Send on WhatsApp would offer), sized by the send goals and the people sending, with an ETag. Invented rows.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mintKey } from "@/lib/api-keys";
import { memoryDb, type Db } from "@/lib/db";
import { claims, leadCells, leadFlags, leadLists, leads, tenants, users } from "@/lib/db/schema";
import { createTenant } from "@/lib/tenants";

let current: Db;
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => current }));

const ask = async (token: string, etag?: string) => {
  const { GET } = await import("@/app/v1/leads/pack-rows/route");
  return GET(new Request("http://peek.test/v1/leads/pack-rows", { headers: { authorization: `Bearer ${token}`, ...(etag ? { "if-none-match": etag } : {}) } }));
};
type Body = { generated_at: string; send_next: { rev: string | null; generated_at: string | null; pushed_at: string | null }; next_size: { email: number; whatsapp: number }; senders: { email: number; whatsapp: number }; rows: { id: string; channel: string; state: string; rank: number; draft: boolean }[] };
const pick = (b: Body, channel: string, state: string) => b.rows.filter((r) => r.channel === channel && r.state === state);

describe("GET /v1/leads/pack-rows", () => {
  let t = "";
  let owner = "";
  let token = "";
  const L: Record<string, string> = {};
  const lead = async (name: string, v: Partial<typeof leads.$inferInsert> = {}) => {
    const [r] = await current.insert(leads).values({ tenantId: t, business: name, ...v }).returning();
    L[name] = r.id;
    return r.id;
  };
  const pushList = (names: string[], generated = "2026-11-30T01:00:00Z") =>
    current.insert(leadLists).values({ tenantId: t, name: "send-next", data: { generated_at: generated, next: names.map((n) => ({ id: L[n] })) }, updatedBy: "validator" })
      .onConflictDoUpdate({ target: [leadLists.tenantId, leadLists.name], set: { data: { generated_at: generated, next: names.map((n) => ({ id: L[n] })) }, updatedAt: new Date() } });

  beforeEach(async () => {
    current = await memoryDb();
    const made = await createTenant(current, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    t = made.tenant.id;
    owner = made.owner.id;
    token = (await mintKey(current, t, "validator", ["board:read"])).token;
  });

  it("with no list and nobody sending: the packs as they are, and next sized by one person's two days of goal", async () => {
    await current.update(tenants).set({ settings: { sendGoals: { email: 4, whatsapp: 2 } } }).where(eq(tenants.id, t));
    await lead("Taken", { draftEmail: "Hi" });
    await lead("TakenNoDraft");
    await current.insert(claims).values([{ tenantId: t, pageId: L.Taken, userId: owner, kind: "email" }, { tenantId: t, pageId: L.TakenNoDraft, userId: owner, kind: "email" }]);
    // the claims above count their taker as a sender; a week-old claim would not
    await current.update(claims).set({ at: new Date(Date.now() - 9 * 86_400_000) }).where(eq(claims.pageId, L.Taken));
    await current.update(claims).set({ at: new Date(Date.now() - 8 * 86_400_000) }).where(eq(claims.pageId, L.TakenNoDraft));
    const r = await ask(token);
    expect(r.status).toBe(200);
    const b = (await r.json()) as Body;
    console.log(`no list: ${b.rows.length} rows, next_size ${JSON.stringify(b.next_size)}, senders ${JSON.stringify(b.senders)}`);
    expect(b.senders).toEqual({ email: 0, whatsapp: 0 });
    expect(b.next_size).toEqual({ email: 8, whatsapp: 4 });
    expect(pick(b, "email", "in_pack").map((x) => [x.id, x.rank, x.draft])).toEqual([[L.Taken, 1, true], [L.TakenNoDraft, 2, false]]);
    expect(b.send_next).toEqual({ rev: null, generated_at: null, pushed_at: null });
    for (const x of b.rows) expect(Object.keys(x).sort()).toEqual(["channel", "draft", "id", "rank", "state"]);
  });

  it("email next walks the Validator's order: skips taken, sent, answered, held and archived rows, lists draftless ones it passes, stops after N with a draft", async () => {
    await current.update(tenants).set({ settings: { sendGoals: { email: 1, whatsapp: 1 } } }).where(eq(tenants.id, t));
    await lead("A", { draftEmail: "Hi A" });
    await lead("NoDraft");
    await lead("Taken", { draftEmail: "x" });
    await lead("Sent", { draftEmail: "x", emailStatus: "Email Sent", result: "Emailed" });
    await lead("Answered", { draftEmail: "x", result: "Not interested" });
    await lead("Held", { draftEmail: "x" });
    await lead("HeldName", { draftEmail: "x" });
    await lead("Archived", { draftEmail: "x", archived: true });
    await lead("E", { draftEmail: "Hi E" });
    await lead("F", { draftEmail: "Hi F" });
    await current.insert(claims).values({ tenantId: t, pageId: L.Taken, userId: owner, kind: "email" });
    await current.insert(leadFlags).values({ tenantId: t, leadId: L.Held, rule: "OW27", actor: "validator" });
    await current.insert(leadFlags).values({ tenantId: t, leadId: L.HeldName, rule: "FM10", actor: "validator" });
    await pushList(["A", "NoDraft", "Taken", "Sent", "Answered", "Held", "HeldName", "Archived", "E", "F"]);
    const b = (await (await ask(token)).json()) as Body;
    // one person took a lead this week: N = 1 goal x 2 days x 1 person
    expect(b.next_size.email).toBe(2);
    expect(pick(b, "email", "in_pack").map((x) => x.id)).toEqual([L.Taken]);
    expect(pick(b, "email", "next").map((x) => [x.id, x.rank, x.draft])).toEqual([[L.A, 1, true], [L.NoDraft, 2, false], [L.E, 3, true]]);
    expect(b.send_next.generated_at).toBe("2026-11-30T01:00:00Z");
    expect(b.send_next.rev).toMatch(/^[0-9a-f]{16}$/);
  });

  it("each person who sent or took a lead on the channel this week adds two days of goal", async () => {
    await current.update(tenants).set({ settings: { sendGoals: { email: 3, whatsapp: 1 } } }).where(eq(tenants.id, t));
    const [u2] = await current.insert(users).values({ tenantId: t, email: "m@acme.example", name: "Mo", role: "member" }).returning();
    const id = await lead("Was sent", { emailStatus: "Email Sent" });
    await current.insert(leadCells).values({ tenantId: t, leadId: id, column: "email_status", old: null, new: "Email Sent", actorKind: "person", actorName: "Mo", actorUserId: u2.id });
    await lead("Held by owner");
    await current.insert(claims).values({ tenantId: t, pageId: L["Held by owner"], userId: owner, kind: "email" });
    const b = (await (await ask(token)).json()) as Body;
    expect(b.senders).toEqual({ email: 2, whatsapp: 0 });
    expect(b.next_size).toEqual({ email: 12, whatsapp: 2 });
  });

  it("WhatsApp: verified numbers taken are in_pack; verified ones nobody holds are next, drafts first, then score", async () => {
    await current.update(tenants).set({ settings: { sendGoals: { email: 1, whatsapp: 2 } } }).where(eq(tenants.id, t));
    await lead("Mine", { whatsapp: "+1 718 555 0100", whatsappStatus: "WhatsApp Verified", draftWhatsapp: "Hello" });
    await lead("Unchecked", { whatsapp: "+1 718 555 0101" });
    await lead("Low", { whatsapp: "+1 718 555 0102", whatsappStatus: "WhatsApp Verified", leadScore: 10, draftWhatsapp: "Hi" });
    await lead("High no draft", { whatsapp: "+1 718 555 0103", whatsappStatus: "WhatsApp Verified", leadScore: 90 });
    await lead("Skip", { whatsapp: "+1 718 555 0104", whatsappStatus: "WhatsApp Verified", leadScore: 95, draftWhatsapp: "skip: no" });
    await lead("Done", { whatsapp: "+1 718 555 0105", whatsappStatus: "WhatsApp msg sent", draftWhatsapp: "x" });
    await current.insert(claims).values([{ tenantId: t, pageId: L.Mine, userId: owner, kind: "whatsapp" }, { tenantId: t, pageId: L.Unchecked, userId: owner, kind: "whatsapp" }]);
    const b = (await (await ask(token)).json()) as Body;
    expect(b.next_size.whatsapp).toBe(4);
    expect(pick(b, "whatsapp", "in_pack").map((x) => [x.id, x.draft])).toEqual([[L.Mine, true]]);
    expect(pick(b, "whatsapp", "next").map((x) => [x.id, x.rank, x.draft])).toEqual([[L.Low, 1, true], [L.Skip, 2, false], [L["High no draft"], 3, false]]);
  });

  it("answers 304 while nothing changed, the same list pushed again keeps its rev, a new order changes it", async () => {
    await lead("A", { draftEmail: "x" });
    await lead("B", { draftEmail: "y" });
    await pushList(["A", "B"]);
    const r1 = await ask(token);
    const etag = r1.headers.get("etag")!;
    const b1 = (await r1.json()) as Body;
    expect(etag).toMatch(/^W\/"pack-rows-/);
    expect((await ask(token, etag)).status).toBe(304);
    await pushList(["A", "B"]);
    const b2 = (await (await ask(token)).json()) as Body;
    expect(b2.send_next.rev).toBe(b1.send_next.rev);
    await pushList(["B", "A"], "2026-11-30T02:00:00Z");
    const r3 = await ask(token, etag);
    expect(r3.status).toBe(200);
    const b3 = (await r3.json()) as Body;
    expect(b3.send_next.rev).not.toBe(b1.send_next.rev);
    expect(pick(b3, "email", "next").map((x) => x.id)).toEqual([L.B, L.A]);
  });

  it("another company's leads never show, and a key without board:read is refused", async () => {
    const t2 = (await createTenant(current, "Beta", "beta", { email: "o@beta.example", name: "Bo" }));
    const [x] = await current.insert(leads).values({ tenantId: t2.tenant.id, business: "Theirs", draftEmail: "x" }).returning();
    await current.insert(claims).values({ tenantId: t2.tenant.id, pageId: x.id, userId: t2.owner.id, kind: "email" });
    const b = (await (await ask(token)).json()) as Body;
    expect(b.rows.map((r) => r.id)).not.toContain(x.id);
    const writeOnly = (await mintKey(current, t, "w", ["board:write"])).token;
    expect((await ask(writeOnly)).status).toBe(403);
  });
});
