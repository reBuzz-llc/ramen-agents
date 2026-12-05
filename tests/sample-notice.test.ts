// The bell notice to the people who messaged a lead when a sample site is made for it: one per person and sample, first
// as a draft, then approved, then live with its link. A later version of the page makes no new notice.
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { memoryDb, type Db } from "@/lib/db";
import { users } from "@/lib/db/schema";
import { writeLead, type Actor } from "@/lib/leads";
import { markNoticesRead, noticesOf, unreadCount } from "@/lib/notifications";
import { sampleNoticeText } from "@/lib/sample-notice";
import { recordRequest, reportPublish, reviewSample, sampleFooter, saveDraft } from "@/lib/samples";
import { addUser, createTenant } from "@/lib/tenants";

const NOMAP = async () => "";
const page = (b: string) => `<!doctype html><html lang="en"><head><title>G</title></head><body><h1>Gamma Grill</h1><p>${b}</p>${sampleFooter("Gamma Grill", "")}</body></html>`;

let db: Db;
let t: string;
let ownerId: string;
let miaId: string;
let neoId: string;
let cyId: string;
let zedId: string;
let bobId: string;

const person = (userId: string, name: string): Actor => ({ kind: "person", name, userId });
const base = (business: string) => ({ business, industry: "Restaurant", location: "Astoria, NY", package: "Starter Website" });
async function makeLead(business: string, extra: Record<string, unknown> = {}) {
  const r = await writeLead(db, t, {}, { ...base(business), ...extra }, person(ownerId, "Olu"), { create: true });
  if (!r.ok) throw new Error(r.message);
  return String(r.lead.id);
}
const save = (leadId: string, b: string) => saveDraft(db, t, leadId, "eat", undefined, "Site Builder", NOMAP, { html: page(b) });
const notices = async (userId: string) => (await noticesOf(db, t, userId)).items.filter((n) => n.kind === "sample");
const readAll = async (userId: string) => markNoticesRead(db, t, userId, (await noticesOf(db, t, userId)).items.map((n) => n.id));

beforeEach(async () => {
  db = await memoryDb();
  const made = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
  t = made.tenant.id;
  ownerId = made.owner.id;
  miaId = (await addUser(db, t, "mia@acme.example", "Mia")).id;
  neoId = (await addUser(db, t, "neo@acme.example", "Neo Park")).id;
  cyId = (await addUser(db, t, "cy@acme.example", "Cy")).id;
  zedId = (await addUser(db, t, "zed@acme.example", "Zed")).id;
  bobId = (await addUser(db, t, "bob@acme.example", "Bob")).id;
  await db.update(users).set({ active: false }).where(eq(users.id, zedId));
});

describe("the sample notice", () => {
  it("a first draft tells each person who messaged the lead, once, and nobody else", async () => {
    const lead = await makeLead("Gamma Grill", { sent_by: ["mia", "NEO@acme.example", "Zed"] });
    await writeLead(db, t, { id: lead }, { whatsapp_status: "WhatsApp msg sent" }, person(cyId, "Cy"));
    const s = await save(lead, "v1");
    for (const id of [miaId, neoId, cyId]) {
      const list = await notices(id);
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ title: "A sample site for your lead", link: `/samples?s=${s.id}`, read: false });
      expect(list[0].text).toContain("Gamma Grill");
    }
    expect(await notices(bobId)).toHaveLength(0);
    expect(await notices(zedId)).toHaveLength(0);
    expect(await notices(ownerId)).toHaveLength(0);
  });

  it("a later version makes no new notice and leaves a read one read and its words as they were", async () => {
    const lead = await makeLead("Gamma Grill", { sent_by: ["Mia"] });
    await save(lead, "v1");
    const before = (await notices(miaId))[0];
    await readAll(miaId);
    await save(lead, "v2");
    const after = await notices(miaId);
    expect(after).toHaveLength(1);
    expect(after[0]).toMatchObject({ id: before.id, title: before.title, text: before.text, read: true });
    expect(await unreadCount(db, t, miaId)).toBe(0);
  });

  it("the first approval changes the words and shows it unread; approving a later version leaves it", async () => {
    const lead = await makeLead("Gamma Grill", { sent_by: ["Mia"] });
    const v1 = await save(lead, "v1");
    await readAll(miaId);
    await reviewSample(db, t, v1.id, "approve", { name: "Olu", userId: ownerId });
    let n = await notices(miaId);
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ title: "Their sample site is approved", read: false, link: `/samples?s=${v1.id}` });
    expect(n[0].text).toMatch(/^Gamma Grill's sample is approved and goes live within about 10 minutes/);
    await readAll(miaId);
    const ask = (await recordRequest(db, t, v1.id, { text: "New opening hours", byName: "Olu", byUser: ownerId })).request.id;
    const v2 = await saveDraft(db, t, lead, "eat", undefined, "Site Builder", NOMAP, { html: page("v2"), answers: [ask] });
    await reviewSample(db, t, v2.id, "approve", { name: "Olu", userId: ownerId });
    n = await notices(miaId);
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ title: "Their sample site is approved", read: true });
  });

  it("going live gives the link to follow up with, on the lead, and shows it unread", async () => {
    const lead = await makeLead("Gamma Grill", { sent_by: ["Mia"] });
    const v1 = await save(lead, "v1");
    await reviewSample(db, t, v1.id, "approve", { name: "Olu", userId: ownerId });
    await readAll(miaId);
    const url = `https://proj.pages.dev/${v1.slug}/`;
    await reportPublish(db, t, v1.id, "published", url);
    const n = await notices(miaId);
    expect(n).toHaveLength(1);
    expect(n[0]).toMatchObject({ link: `/leads?lead=${lead}`, read: false });
    expect(n[0].text).toBe(`Gamma Grill's sample is live: ${url}. Send them your follow-up with this link.`);
  });

  it("a lead nobody messaged gets no notice at any stage, and the draft still saves", async () => {
    const lead = await makeLead("Delta Deli");
    const v1 = await save(lead, "v1");
    expect(v1.version).toBe(1);
    await reviewSample(db, t, v1.id, "approve", { name: "Olu", userId: ownerId });
    await reportPublish(db, t, v1.id, "published", `https://proj.pages.dev/${v1.slug}/`);
    for (const id of [ownerId, miaId, neoId, cyId, zedId, bobId]) expect(await notices(id)).toHaveLength(0);
  });

  it("has words for each stage", () => {
    expect(sampleNoticeText("draft", "Gamma Grill", null)).toEqual({
      title: "A sample site for your lead",
      text: "Gamma Grill now has a sample site, a draft waiting for approval. Review it on Peek and Approve it; once it is live you can follow up with its link.",
    });
    expect(sampleNoticeText("draft", "Gamma Grill", "Nov 3").text).toContain(" You messaged them on Nov 3. ");
    expect(sampleNoticeText("approved", "Gamma Grill", null)).toEqual({
      title: "Their sample site is approved",
      text: "Gamma Grill's sample is approved and goes live within about 10 minutes; this notice then gives its link.",
    });
    expect(sampleNoticeText("approved", "Gamma Grill", "Nov 3").text).toMatch(/link\. You messaged them on Nov 3\.$/);
    expect(sampleNoticeText("live", "Gamma Grill", "Nov 3", "https://proj.pages.dev/gamma/")).toEqual({
      title: "Their sample site is live",
      text: "Gamma Grill's sample is live: https://proj.pages.dev/gamma/. Send them your follow-up with this link.",
    });
  });
});
