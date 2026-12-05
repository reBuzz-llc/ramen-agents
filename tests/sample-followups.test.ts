// Follow up with a live sample's link: the three texts, who is offered them, and what a pick writes (a person's step,
// due now, the two-day gap after an earlier follow-up kept). Invented people and businesses.
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { memoryDb, type Db } from "@/lib/db";
import { leads } from "@/lib/db/schema";
import { writeLead, type Actor } from "@/lib/leads";
import { followUpsDue, markFollowUp } from "@/lib/follow-up";
import { fillText, greetingOf, pickSampleFollowUp, sampleOffer, sampleTexts, SAMPLE_FOLLOW_UPS, signOffOf } from "@/lib/sample-followups";
import { reportPublish, reviewSample, sampleFooter, saveDraft } from "@/lib/samples";
import { addUser, createTenant } from "@/lib/tenants";

const NOMAP = async () => "";
const DAY = 86_400_000;
const ENGINE: Actor = { kind: "bot", name: "Outreach Writer", via: "engine" };
const page = `<!doctype html><html lang="en"><head><title>G</title></head><body><h1>Gamma Grill</h1><p>v1</p>${sampleFooter("Gamma Grill", "")}</body></html>`;

let db: Db;
let t: string;
let ownerId: string;
let miaId: string;
let bobId: string;
let mgrId: string;
const person = (userId: string, name: string): Actor => ({ kind: "person", name, userId });
const mia = () => ({ userId: miaId, name: "Mia", role: "member" as const });

async function makeLead(extra: Record<string, unknown> = {}) {
  const r = await writeLead(db, t, {}, { business: "Gamma Grill", industry: "Restaurant", location: "Testville", package: "Starter Website", contact_person: "Dana Reyes-Lee", draft_email: "Hi Gamma Grill\n\nWe make sites.\n\nMia\nAcme Studio", ...extra }, ENGINE, { create: true });
  if (!r.ok) throw new Error(r.message);
  const id = String(r.lead.id);
  await writeLead(db, t, { id }, { email_status: "Email Sent", result: "Emailed", result_date: "2026-12-02", sent_by: ["Mia"] }, person(miaId, "Mia"), { sentAt: new Date() });
  return id;
}
async function goLive(leadId: string) {
  const s = await saveDraft(db, t, leadId, "eat", undefined, "Site Builder", NOMAP, { html: page });
  await reviewSample(db, t, s.id, "approve", { name: "Olu", userId: ownerId });
  const url = `https://proj.pages.dev/${s.slug}/`;
  await reportPublish(db, t, s.id, "published", url);
  return { id: s.id, url };
}
const dueNames = async (who: string, now = new Date()) => (await followUpsDue(db, t, who, now)).map((l) => l.business);

beforeEach(async () => {
  db = await memoryDb();
  const made = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
  t = made.tenant.id;
  ownerId = made.owner.id;
  miaId = (await addUser(db, t, "mia@acme.example", "Mia")).id;
  bobId = (await addUser(db, t, "bob@acme.example", "Bob")).id;
  mgrId = (await addUser(db, t, "meg@acme.example", "Meg", "manager")).id;
});

describe("the words", () => {
  it("greets by the contact's first name, else the business team, dropping punctuation", () => {
    expect(greetingOf("Dana Reyes-Lee", "Gamma Grill")).toBe("Hi Dana,");
    expect(greetingOf("  Dana, owner  ", "Gamma Grill")).toBe("Hi Dana,");
    expect(greetingOf("(  ) 42", "Gamma Grill")).toBe("Hi Gamma Grill team,");
    // a role in the contact cell is not a name
    for (const role of ["Owner", "(manager)", "office", "N/A"]) expect(greetingOf(role, "Gamma Grill")).toBe("Hi Gamma Grill team,");
    expect(greetingOf(null, " Gamma Grill ")).toBe("Hi Gamma Grill team,");
    expect(greetingOf("", "Gamma Grill")).toBe("Hi Gamma Grill team,");
  });

  it("takes the first message's last short paragraph without a link as the sign-off", () => {
    expect(signOffOf("Hi there\n\nWe make sites.\n\nMia\nAcme Studio")).toBe("Mia\nAcme Studio");
    expect(signOffOf("Hi there\n\nSee https://x.example\n\nMia")).toBe("Mia");
    expect(signOffOf("Hi there\n\nSee https://x.example")).toBe("");
    expect(signOffOf("One block only, no sign-off")).toBe("");
    expect(signOffOf("Hi\n\na\nb\nc\nd\ne\nf\ng")).toBe("");
    expect(signOffOf(null)).toBe("");
  });

  it("fills the placeholders and puts the sign-off under a blank line", () => {
    const v = { greeting: "Hi Dana,", business: "Gamma Grill", site: "https://s.example/x/", signOff: "Mia" };
    expect(fillText("<greeting>\nSee <business>: <site>", v)).toBe("Hi Dana,\nSee Gamma Grill: https://s.example/x/\n\nMia");
    expect(fillText("<greeting> <greeting>", { ...v, signOff: "" })).toBe("Hi Dana, Hi Dana,");
  });

  it("uses the defaults, the company's own texts by index, and the default for a blank one", () => {
    expect(sampleTexts(null)).toEqual([...SAMPLE_FOLLOW_UPS]);
    expect(sampleTexts({ sampleFollowUps: ["Mine A", "Mine B", "Mine C"] } as never)).toEqual(["Mine A", "Mine B", "Mine C"]);
    expect(sampleTexts({ sampleFollowUps: ["Mine A", "   ", 5] } as never)).toEqual(["Mine A", SAMPLE_FOLLOW_UPS[1], SAMPLE_FOLLOW_UPS[2]]);
  });
});

describe("what is offered", () => {
  it("is offered to the sender while the sample is live, filled with the link and the first name", async () => {
    const lead = await makeLead();
    const live = await goLive(lead);
    const o = await sampleOffer(db, t, lead, mia());
    if (!o.ok) throw new Error(o.why);
    expect(o).toMatchObject({ channel: "email", step: 1, site: live.url });
    expect(o.texts.map((x) => x.key)).toEqual(["A", "B", "C"]);
    for (const x of o.texts) {
      expect(x.text).toContain(live.url);
      expect(x.text).toContain("Hi Dana,");
      expect(x.text.endsWith("Mia\nAcme Studio")).toBe(true);
    }
  });

  it("is not offered to a member who did not message the lead, but is to a manager and the owner", async () => {
    const lead = await makeLead();
    await goLive(lead);
    expect((await sampleOffer(db, t, lead, { userId: bobId, role: "member" })).ok).toBe(false);
    expect((await sampleOffer(db, t, lead, { userId: mgrId, role: "manager" })).ok).toBe(true);
    expect((await sampleOffer(db, t, lead, { userId: ownerId, role: "owner" })).ok).toBe(true);
  });

  it("is not offered before the sample is live or after it is taken down", async () => {
    const lead = await makeLead();
    const s = await saveDraft(db, t, lead, "eat", undefined, "Site Builder", NOMAP, { html: page });
    expect((await sampleOffer(db, t, lead, mia())).ok).toBe(false);
    await reviewSample(db, t, s.id, "approve", { name: "Olu", userId: ownerId });
    expect((await sampleOffer(db, t, lead, mia())).ok).toBe(false);
    await reportPublish(db, t, s.id, "published", `https://proj.pages.dev/${s.slug}/`);
    expect((await sampleOffer(db, t, lead, mia())).ok).toBe(true);
    await reviewSample(db, t, s.id, "takedown", { name: "Olu", userId: ownerId }, "wrong business");
    expect((await sampleOffer(db, t, lead, mia())).ok).toBe(false);
  });

  it("is not offered when the next step already holds a person's text", async () => {
    const lead = await makeLead();
    await goLive(lead);
    await writeLead(db, t, { id: lead }, { followup_drafts: { "1": { text: "My own words", channel: "email" } } }, person(miaId, "Mia"));
    const o = await sampleOffer(db, t, lead, mia());
    expect(o.ok).toBe(false);
  });
});

describe("a pick", () => {
  it("writes the step as the person, due now, though the first message went today", async () => {
    const lead = await makeLead();
    const live = await goLive(lead);
    expect(await dueNames("Mia")).toEqual([]);
    const now = new Date();
    const r = await pickSampleFollowUp(db, t, lead, mia(), "B", now);
    expect(r).toEqual({ ok: true, step: 1 });
    const [l] = await db.select({ drafts: leads.followupDrafts }).from(leads).where(eq(leads.id, lead));
    const step = (l.drafts as unknown as Record<string, Record<string, string>>)["1"];
    expect(step).toMatchObject({ by: "person", channel: "email", dueAt: now.toISOString() });
    expect(step.text).toContain(live.url);
    expect(step.text).toContain("one-time price");
    expect(await dueNames("Mia", new Date(now.getTime() + 1000))).toEqual(["Gamma Grill"]);
  });

  it("is kept from a bot's write, and a second pick is refused", async () => {
    const lead = await makeLead();
    await goLive(lead);
    expect((await pickSampleFollowUp(db, t, lead, mia(), "A")).ok).toBe(true);
    const bot = await writeLead(db, t, { id: lead }, { followup_drafts: { "1": { text: "Bot words", channel: "email" } } }, ENGINE);
    if (!bot.ok) throw new Error(bot.message);
    expect(bot.refused.length).toBeGreaterThan(0);
    const again = await pickSampleFollowUp(db, t, lead, mia(), "C");
    expect(again.ok).toBe(false);
  });

  it("refuses a pick that is not A, B or C", async () => {
    const lead = await makeLead();
    await goLive(lead);
    for (const bad of ["D", "", null, 1, "a"]) expect((await pickSampleFollowUp(db, t, lead, mia(), bad)).ok).toBe(false);
    expect((await sampleOffer(db, t, lead, mia())).ok).toBe(true);
  });

  it("keeps the two-day gap after an earlier follow-up", async () => {
    const lead = await makeLead();
    await goLive(lead);
    const mark = new Date();
    expect((await markFollowUp(db, t, lead, { userId: miaId, name: "Mia" }, mark)).ok).toBe(true);
    const o = await sampleOffer(db, t, lead, mia());
    expect(o).toMatchObject({ ok: true, step: 2 });
    expect((await pickSampleFollowUp(db, t, lead, mia(), "A", mark)).ok).toBe(true);
    expect(await dueNames("Mia", new Date(mark.getTime() + DAY))).toEqual([]);
    expect(await dueNames("Mia", new Date(mark.getTime() + 2 * DAY + 60_000))).toEqual(["Gamma Grill"]);
  });
});

describe("the panel", () => {
  it("reads only the sample-followup route of the lead", () => {
    const src = ["app/_ui/lead-panel/lead-panel.tsx", "app/_ui/lead-panel/sample-followup-box.tsx"].map((f) => readFileSync(f, "utf8")).join("\n");
    expect(src).toContain("SampleFollowUpBox");
    const box = readFileSync("app/_ui/lead-panel/sample-followup-box.tsx", "utf8");
    expect([...box.matchAll(/fetch\(`([^`]+)`/g)].map((m) => m[1])).toEqual(["/api/leads/${leadId}/sample-followup", "/api/leads/${leadId}/sample-followup"]);
  });
});
