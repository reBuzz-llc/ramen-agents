// A lead silent on one channel may be tried on the other 21 days after the last send on either (follow-ups included), never
// before, never after an answer; the lists follow it and the waiting ones show the date they become free. Invented leads.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import WaitingOtherList from "@/app/waiting-other";
import { accept, takenCounts } from "@/lib/claims";
import { otherChannel, otherChannelOf, waitingFor, WAIT_DAYS } from "@/lib/cross-channel";
import { memoryDb, type Db } from "@/lib/db";
import { leadFollowUps, leads, leadSends } from "@/lib/db/schema";
import { followUpCount, followUpsDue } from "@/lib/follow-up";
import { writeLead, type Actor } from "@/lib/leads";
import { packRows } from "@/lib/pack-rows";
import { sendNext } from "@/lib/send-next";
import { fillPack, packOf } from "@/lib/send-pack";
import { createTenant } from "@/lib/tenants";
import { checkList, fillChecks, sendList, VERIFIED } from "@/lib/whatsapp-pack";
import { saveBoardAsList } from "./helpers/saved-send-list";

const DAY = 86_400_000;
const ago = (d: number) => new Date(Date.now() - d * DAY);
let db: Db;
let t = "";
let u = "";
let OLU: Extract<Actor, { kind: "person" }>;

async function mk(business: string, v: Partial<typeof leads.$inferInsert> = {}) {
  const r = await writeLead(db, t, {}, { business, website: `https://${business.replace(/\W+/g, "").toLowerCase()}.example`, business_email: "hi@x.example", whatsapp: "+17185550100", draft_email: "Hi.", draft_whatsapp: "Hi." }, OLU, { create: true });
  if (!r.ok) throw new Error(r.message);
  const id = String(r.lead.id);
  if (Object.keys(v).length) await db.update(leads).set(v).where(eq(leads.id, id));
  return id;
}
const emailed = (days: number, v: Partial<typeof leads.$inferInsert> = {}) => ({ emailStatus: "Email Sent", result: "Emailed", sentAt: ago(days), sentBy: ["Olu"], whatsappStatus: VERIFIED, ...v });
const messaged = (days: number, v: Partial<typeof leads.$inferInsert> = {}) => ({ whatsappStatus: "WhatsApp msg sent", sentAt: ago(days), sentBy: ["Olu"], ...v });
const wa = async () => (await sendList(db, t, u)).map((l) => l.business).sort();
async function emailSide() {
  await saveBoardAsList(db, t);
  return (await sendNext(db, t));
}

beforeEach(async () => {
  db = await memoryDb();
  const c = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
  t = c.tenant.id;
  u = c.owner.id;
  OLU = { kind: "person", name: "Olu", userId: u };
});

describe("the WhatsApp lists", () => {
  it("take an emailed lead 21 days after the last send, not a day before, and never after an answer", async () => {
    await mk("Fresh", { whatsappStatus: VERIFIED });
    await mk("Free", emailed(WAIT_DAYS + 1));
    await mk("Too soon", emailed(WAIT_DAYS - 1));
    for (const result of ["Replied", "Meeting", "Client", "Not interested", "Bounced"]) await mk(`Was ${result}`, emailed(60, { result }));
    await mk("No date", emailed(1, { sentAt: null }));
    expect(await wa()).toEqual(["Free", "Fresh"]);
  });

  it("count a follow-up as the last send", async () => {
    const id = await mk("Followed up", emailed(40));
    await db.insert(leadFollowUps).values({ tenantId: t, leadId: id, step: 1, channel: "email", sentAt: ago(10), byUser: u, byName: "Olu" });
    expect(await wa()).toEqual([]);
    await db.update(leadFollowUps).set({ sentAt: ago(WAIT_DAYS + 1) });
    expect(await wa()).toEqual(["Followed up"]);
  });

  it("check numbers of a free emailed lead, not of one still waiting; a person's claim on it counts as taken", async () => {
    await mk("Free", emailed(30, { whatsappStatus: null }));
    await mk("Too soon", emailed(5, { whatsappStatus: null }));
    expect(await fillChecks(db, t, u)).toBe(1);
    expect((await checkList(db, t, u)).map((l) => l.business)).toEqual(["Free"]);
    expect((await takenCounts(db, t)).get(u)).toBe(1);
  });
});

describe("the email lists", () => {
  it("leave out a lead messaged on WhatsApp until it is free, and Send next says from when", async () => {
    await mk("Fresh");
    const free = await mk("Free", messaged(30));
    const soon = await mk("Too soon", messaged(5));
    const s = await emailSide();
    expect(s.rows.map((r) => r.business).sort()).toEqual(["Free", "Fresh"]);
    expect(s.held).toEqual([{ business: "Too soon", reason: `WhatsApp message sent: free to email from ${new Date(ago(5).getTime() + WAIT_DAYS * DAY).toISOString().slice(0, 10)} (21 days after the last send).` }]);
    await fillPack(db, t, u);
    expect((await packOf(db, t, u)).map((l) => l.id)).toContain(free);
    await accept(db, t, soon, u); // taken before it was messaged
    expect((await packOf(db, t, u)).map((l) => l.id)).not.toContain(soon);
    const r = await packRows(db, t);
    expect(r.rows.filter((x) => x.channel === "email").map((x) => x.id)).not.toContain(soon);
    expect(r.rows.filter((x) => x.channel === "email").map((x) => x.id)).toContain(free);
  });
});

describe("the date it becomes free", () => {
  it("is on the waiting list, soonest first, for each channel, and not for a free, answered or numberless lead", async () => {
    await mk("Later", emailed(3));
    await mk("Sooner", emailed(15));
    await mk("Free", emailed(30));
    await mk("Answered", emailed(3, { result: "Replied" }));
    await mk("No number", emailed(3, { whatsapp: null, phone: null, whatsappStatus: null }));
    await mk("False", emailed(3, { whatsappStatus: "False Whatsapp Number" }));
    await mk("Messaged", messaged(2));
    const w = await waitingFor(db, t, "whatsapp");
    expect(w.map((r) => r.business)).toEqual(["Sooner", "Later"]);
    expect(Math.round((new Date(w[0].freeAt).getTime() - Date.now()) / DAY)).toBe(WAIT_DAYS - 15);
    expect((await waitingFor(db, t, "email")).map((r) => r.business)).toEqual(["Messaged"]);
    const html = renderToStaticMarkup(createElement(WaitingOtherList, { rows: w, channel: "whatsapp" }));
    expect(html).toContain("Sooner");
    expect(html).toContain("free from");
  });

  it("is in the lead's panel", async () => {
    const id = await mk("Panel", emailed(5));
    const o = await otherChannelOf(db, t, id);
    expect(o).toMatchObject({ channel: "whatsapp", free: false });
    expect(await otherChannelOf(db, t, await mk("New"))).toBeNull();
    const base = { emailStatus: "Email Sent", whatsappStatus: null, result: "Emailed", lastSend: ago(30), hasEmail: true, hasNumber: true };
    expect(otherChannel(base)).toMatchObject({ channel: "whatsapp", free: true });
    expect(otherChannel({ ...base, result: "Replied" })).toBeNull();
    expect(otherChannel({ ...base, hasNumber: false })).toBeNull();
    expect(otherChannel({ ...base, whatsappStatus: "WhatsApp msg sent" })).toBeNull(); // both were tried
    expect(otherChannel({ ...base, lastSend: null })).toMatchObject({ free: false, freeAt: null });
  });
});

describe("a lead tried on both", () => {
  it("has follow-ups on the channel tried last only, counted from that send: none on the same day, and none on the other", async () => {
    const id = await mk("Both", { ...emailed(40), whatsappStatus: "WhatsApp msg sent" });
    await db.insert(leadSends).values([{ tenantId: t, leadId: id, channel: "email", variant: "no_sample", sentAt: ago(40) }, { tenantId: t, leadId: id, channel: "whatsapp", variant: "no_sample", sentAt: ago(0) }]);
    expect(await followUpsDue(db, t, null)).toEqual([]);
    expect(await followUpCount(db, t, null)).toBe(0);
    await db.update(leads).set({ followupDrafts: { "1": { text: "Hi again", channel: "whatsapp", by: "bot", at: "2026-11-01" } } as never }).where(eq(leads.id, id));
    await db.update(leadSends).set({ sentAt: ago(3) }).where(eq(leadSends.channel, "whatsapp"));
    expect((await followUpsDue(db, t, null)).map((f) => f.channel)).toEqual(["whatsapp"]);
    expect(await followUpCount(db, t, null)).toBe(1);
  });
});
