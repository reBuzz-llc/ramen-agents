// When a lead's sample site is live, the person who messaged the lead picks one of three follow-up texts that carry its
// link; Peek writes the picked one, filled for that lead, into the lead's next follow-up step as that person's text, due
// at once (the gap after an earlier follow-up kept), on the first message's channel. Nothing is sent by Peek: the person
// sends it by hand from the Follow up list. No pick, no draft; a step that already holds a person's text is never
// overwritten. Offered only to someone who messaged the lead, or an owner or manager, and only while the sample is live.
import { and, eq } from "drizzle-orm";
import type { Db } from "./db";
import { leadFollowUps, leads, samples, type TenantSettings } from "./db/schema";
import { nextStep, type FollowUpChannel, type FollowUpDrafts, type StepKey } from "./follow-up-drafts";
import { writeLead } from "./leads";
import type { Role } from "./roles";
import { sendersOf } from "./sample-notice";
import { settingsOf } from "./tenants";

// the defaults; a company keeps its own words (with its prices) in Settings, sampleFollowUps
export const SAMPLE_FOLLOW_UPS = [
  "<greeting>\nWe built a sample website for <business>, and it is live: <site>\nTake a look. If you like it, reply here and we will make it yours.",
  "<greeting>\nHere is the sample website we made for <business>: <site>\nIt is yours as it is, or with your changes, for a one-time price; hosting and domain are separate.\nReply here and we will set it up.",
  "<greeting>\nWe went ahead and built <business> a sample website. See it here: <site>\nIs it close to what you would want? Tell us what you would change.",
] as const;
export const SAMPLE_PICKS = ["A", "B", "C"] as const;
export type SamplePick = (typeof SAMPLE_PICKS)[number];

/** The company's three texts (Settings), else the defaults; each one kept only if it is a non-empty string. */
export function sampleTexts(settings: TenantSettings | null | undefined): string[] {
  const own = settings?.sampleFollowUps;
  return SAMPLE_FOLLOW_UPS.map((d, i) => (Array.isArray(own) && typeof own[i] === "string" && own[i]!.trim() ? own[i]! : d));
}

/** "Hi <first name>," with a contact, else "Hi <business> team,". */
export function greetingOf(contact: string | null | undefined, business: string): string {
  const first = (contact ?? "").trim().split(/\s+/)[0]?.replace(/[^\p{L}'’-]/gu, "") ?? "";
  // a role in the contact cell ("Owner", "(manager)") is not a name
  const role = /^(owner|manager|management|team|office|info|staff|reception|front|desk|admin|sales|contact|n\/?a)$/i.test(first);
  return first && !role ? `Hi ${first},` : `Hi ${business.trim()} team,`;
}

/** The first message's sign-off: its last paragraph when that reads as one (a few short lines, no link), else "". */
export function signOffOf(first: string | null | undefined): string {
  const blocks = (first ?? "").trim().split(/\n\s*\n/);
  if (blocks.length < 2) return "";
  const last = blocks[blocks.length - 1].trim();
  const lines = last.split("\n");
  return lines.length <= 6 && !/https?:\/\//i.test(last) && lines[0].length <= 40 ? last : "";
}

/** A text with the lead's words in place, and the sign-off under it. */
export function fillText(text: string, v: { greeting: string; business: string; site: string; signOff: string }): string {
  const body = text.replaceAll("<greeting>", v.greeting).replaceAll("<business>", v.business).replaceAll("<site>", v.site).trim();
  return v.signOff ? `${body}\n\n${v.signOff}` : body;
}

export type SampleOffer =
  | { ok: true; channel: FollowUpChannel; step: 1 | 2 | 3; site: string; texts: { key: SamplePick; text: string }[] }
  | { ok: false; why: string };

/** What `who` may pick for this lead now, or why not. */
export async function sampleOffer(d: Db, tenantId: string, leadId: string, who: { userId: string; role: Role }): Promise<SampleOffer> {
  const [l] = await d
    .select({ business: leads.business, contact: leads.contactPerson, emailStatus: leads.emailStatus, draftEmail: leads.draftEmail, draftWhatsapp: leads.draftWhatsapp, sentAt: leads.sentAt, drafts: leads.followupDrafts })
    .from(leads)
    .where(and(eq(leads.tenantId, tenantId), eq(leads.id, leadId)));
  if (!l) return { ok: false, why: "No such lead." };
  const [s] = await d.select({ status: samples.status, url: samples.url }).from(samples).where(and(eq(samples.tenantId, tenantId), eq(samples.leadId, leadId)));
  if (!s || s.status !== "live" || !s.url.startsWith("https://")) return { ok: false, why: "The sample site is not live." };
  const senders = await sendersOf(d, tenantId, leadId);
  if (!senders.ids.includes(who.userId) && who.role !== "owner" && who.role !== "manager") return { ok: false, why: "Only the person who messaged this lead, a manager or the owner picks its follow-up." };
  if (!senders.sentAt && !l.sentAt) return { ok: false, why: "This lead was not messaged yet." };
  const done = await d.select({ step: leadFollowUps.step, sentAt: leadFollowUps.sentAt }).from(leadFollowUps).where(eq(leadFollowUps.leadId, leadId));
  const next = nextStep(l.sentAt ?? senders.sentAt ?? new Date(), done);
  if (!next) return { ok: false, why: "This lead already has its three follow-ups." };
  const stored = (l.drafts as FollowUpDrafts | null)?.[String(next.step) as StepKey];
  if (stored && stored.by === "person") return { ok: false, why: `Follow-up ${next.step} already holds a person's text: change it in the lead, not here.` };
  const channel: FollowUpChannel = l.emailStatus === "Email Sent" ? "email" : "whatsapp";
  const v = { greeting: greetingOf(l.contact, l.business), business: l.business.trim(), site: s.url, signOff: signOffOf(channel === "email" ? l.draftEmail : l.draftWhatsapp) };
  const texts = sampleTexts(await settingsOf(d, tenantId)).map((t, i) => ({ key: SAMPLE_PICKS[i], text: fillText(t, v) }));
  return { ok: true, channel, step: next.step, site: s.url, texts };
}

/** Write the picked text into the lead's next follow-up step as `who`, due now. */
export async function pickSampleFollowUp(d: Db, tenantId: string, leadId: string, who: { userId: string; name: string; role: Role }, pick: unknown, now = new Date()): Promise<{ ok: true; step: number } | { ok: false; why: string }> {
  if (!SAMPLE_PICKS.includes(pick as SamplePick)) return { ok: false, why: "Pick A, B or C." };
  const o = await sampleOffer(d, tenantId, leadId, who);
  if (!o.ok) return o;
  const text = o.texts.find((t) => t.key === pick)!.text;
  const r = await writeLead(d, tenantId, { id: leadId }, { followup_drafts: { [String(o.step)]: { text, channel: o.channel } } }, { kind: "person", name: who.name, userId: who.userId });
  if (!r.ok) return { ok: false, why: r.message };
  if (r.refused.length) return { ok: false, why: `Not saved: ${r.refused.map((x) => x.reason).join(", ")}.` };
  // due at once: the mark the Follow up list reads (lib/follow-up-drafts.ts nextStep); only on the step just written by them
  const [l] = await d.select({ drafts: leads.followupDrafts }).from(leads).where(eq(leads.id, leadId));
  const drafts = { ...((l?.drafts as FollowUpDrafts | null) ?? {}) };
  const step = drafts[String(o.step) as StepKey];
  if (step && "text" in step && step.by === "person" && step.text === text) {
    drafts[String(o.step) as StepKey] = { ...step, dueAt: now.toISOString() };
    await d.update(leads).set({ followupDrafts: drafts }).where(eq(leads.id, leadId));
  }
  return { ok: true, step: o.step };
}
