// Recording an answer in one tap where the sender works: the Clock home's "Any answer?" list and the Follow up rows carry
// Replied, Meeting booked, Paid, Not interested and Bounced; a WhatsApp send has no Bounced. A lead sent on WhatsApp only is
// on the list as a WhatsApp send. Invented rows.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import FollowUps from "@/app/follow-ups";
import { memoryDb } from "@/lib/db";
import { leads } from "@/lib/db/schema";
import { sentWaiting } from "@/lib/follow-up";
import { writeLead, type Actor } from "@/lib/leads";
import { createTenant } from "@/lib/tenants";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }) }));

const chips = (html: string) => [...html.matchAll(/<span[^>]*data-result-chips[^>]*>(.*?)<\/span>/g)].map((m) => [...m[1].matchAll(/<button[^>]*>([^<]*)<\/button>/g)].map((b) => b[1]));

describe("the answer chips", () => {
  it("an email send offers all five, a WhatsApp send all but Bounced", () => {
    const sentAt = "2026-11-28T10:00:00.000Z";
    const html = renderToStaticMarkup(createElement(FollowUps, { due: [], waiting: [{ id: "a", business: "Mail Shop", sentAt, channel: "email" }, { id: "b", business: "Chat Shop", sentAt, channel: "whatsapp" }] }));
    expect(chips(html)).toEqual([
      ["Replied", "Meeting booked", "Paid", "Not interested", "Bounced"],
      ["Replied", "Meeting booked", "Paid", "Not interested"],
    ]);
  });

  it("a lead sent on WhatsApp only waits for its answer as a WhatsApp send", async () => {
    const db = await memoryDb();
    const made = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    const t = made.tenant.id;
    const olu: Actor = { kind: "person", name: "Olu", userId: made.owner.id };
    const [w] = await db.insert(leads).values({ tenantId: t, business: "Chat Shop", whatsapp: "https://wa.me/17185550100", whatsappStatus: "WhatsApp Verified" }).returning();
    const [e] = await db.insert(leads).values({ tenantId: t, business: "Mail Shop", emailStatus: "Ready to Send Email" }).returning();
    await writeLead(db, t, { id: w.id }, { whatsapp_status: "WhatsApp msg sent" }, olu);
    await writeLead(db, t, { id: e.id }, { email_status: "Email Sent", result: "Emailed" }, olu);
    const waiting = await sentWaiting(db, t, "Olu");
    expect(waiting.map((l) => [l.business, l.channel]).sort()).toEqual([["Chat Shop", "whatsapp"], ["Mail Shop", "email"]]);
  });
});
