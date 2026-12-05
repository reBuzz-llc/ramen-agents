// The bell notice to the people who messaged a lead when a sample site is made for it: first as a draft to review and
// Approve, then approved, then live with its link to send in their follow-up. One notice per person and sample (key
// sample:<id>): a later stage changes its words, so it shows unread again; a later version of the page makes no new one.
// Peek writes it itself where the sample is saved, approved or published; no agent route reaches the bell.
import { and, desc, eq, sql } from "drizzle-orm";
import type { Db } from "./db";
import { leadCells, leads, samples, users } from "./db/schema";
import { WHATSAPP_SENT_MARK as WHATSAPP_SENT } from "./activity";
import { notify, type NewNotice } from "./notifications";
import { settingsOf } from "./tenants";

export type SampleStage = "draft" | "approved" | "live";

/** The people who messaged this lead: by name in Sent by (email), and whoever marked its WhatsApp sent. Active only. */
export async function sendersOf(d: Db, tenantId: string, leadId: string): Promise<{ ids: string[]; sentAt: Date | null; business: string }> {
  const [l] = await d.select({ business: leads.business, sentBy: leads.sentBy, sentAt: leads.sentAt }).from(leads).where(and(eq(leads.tenantId, tenantId), eq(leads.id, leadId)));
  if (!l) return { ids: [], sentAt: null, business: "" };
  const [team, wa] = await Promise.all([
    d.select({ id: users.id, name: users.name, email: users.email }).from(users).where(and(eq(users.tenantId, tenantId), eq(users.active, true))),
    d
      .select({ userId: leadCells.actorUserId, at: leadCells.at })
      .from(leadCells)
      .where(and(eq(leadCells.tenantId, tenantId), eq(leadCells.leadId, leadId), eq(leadCells.column, "whatsapp_status"), eq(leadCells.actorKind, "person"), eq(leadCells.outcome, "applied"), sql`${leadCells.new} = ${JSON.stringify(WHATSAPP_SENT)}::jsonb`))
      .orderBy(desc(leadCells.id))
      .limit(1),
  ]);
  const named = (n: string) => {
    const k = n.trim().toLowerCase();
    return team.find((u) => (u.name ?? "").trim().toLowerCase() === k) ?? team.find((u) => u.email.toLowerCase() === k);
  };
  const ids = new Set<string>();
  for (const n of l.sentBy ?? []) {
    const u = named(n);
    if (u) ids.add(u.id);
  }
  if (wa[0]?.userId && team.some((u) => u.id === wa[0].userId)) ids.add(wa[0].userId);
  return { ids: [...ids], sentAt: l.sentAt ?? wa[0]?.at ?? null, business: l.business };
}

/** The notice's words at each stage. */
export function sampleNoticeText(stage: SampleStage, business: string, sentOn: string | null, url = ""): { title: string; text: string } {
  const when = sentOn ? ` You messaged them on ${sentOn}.` : "";
  if (stage === "live") return { title: "Their sample site is live", text: `${business}'s sample is live: ${url}. Send them your follow-up with this link.` };
  if (stage === "approved") return { title: "Their sample site is approved", text: `${business}'s sample is approved and goes live within about 10 minutes; this notice then gives its link.${when}` };
  return { title: "A sample site for your lead", text: `${business} now has a sample site, a draft waiting for approval.${when} Review it on Peek and Approve it; once it is live you can follow up with its link.` };
}

/** Make or update the notice for this sample's lead's senders. Never throws (a notice never stops the sample's own save). */
export async function noticeSample(d: Db, tenantId: string, sampleId: string, stage: SampleStage, url = ""): Promise<number> {
  try {
    const [s] = await d.select({ leadId: samples.leadId }).from(samples).where(and(eq(samples.tenantId, tenantId), eq(samples.id, sampleId)));
    if (!s) return 0;
    const who = await sendersOf(d, tenantId, s.leadId);
    if (!who.ids.length) return 0;
    const tz = (await settingsOf(d, tenantId)).timezone;
    let sentOn: string | null = null;
    if (who.sentAt) {
      try {
        sentOn = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: tz || undefined }).format(who.sentAt);
      } catch {
        sentOn = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(who.sentAt);
      }
    }
    const { title, text } = sampleNoticeText(stage, who.business || "Your lead", sentOn, url);
    // the draft and approved notices open the sample to review; the live one the lead, to send the follow-up
    const link = stage === "live" ? `/leads?lead=${s.leadId}` : `/samples?s=${sampleId}`;
    const list: NewNotice[] = who.ids.map((userId) => ({ userId, kind: "sample", title, text, link, key: `sample:${sampleId}` }));
    return await notify(d, tenantId, list);
  } catch {
    return 0;
  }
}
