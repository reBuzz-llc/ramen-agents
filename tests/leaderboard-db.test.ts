// The Leaderboard's extras from the database: days that met the send goal (a lead once a day, follow-ups count, a goal of
// 0 is never met, a send later undone does not count), and a bounce for the person who sent the lead. Invented people.
import { describe, expect, it } from "vitest";
import { memoryDb } from "@/lib/db";
import { leadCells, leadFollowUps, leads } from "@/lib/db/schema";
import { extrasIn, goalDaysIn } from "@/lib/leaderboard-db";
import { scoreboard, type LeadFact } from "@/lib/scoreboard";
import { addUser, createTenant, settingsOf, updateSettings } from "@/lib/tenants";

const at = (s: string) => new Date(s);

describe("goal days", () => {
  it("counts a day once the person's sends reach the goal, per channel, in the company's day", async () => {
    const d = await memoryDb();
    const { tenant } = await createTenant(d, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    const t = tenant.id;
    const mia = (await addUser(d, t, "m@acme.example", "Mia")).id;
    await updateSettings(d, t, () => ({ sendGoals: { email: 2, whatsapp: 0 }, timezone: "UTC" }));
    const lead = async (business: string, status: string | null) => (await d.insert(leads).values({ tenantId: t, business, emailStatus: status }).returning())[0].id;
    const a = await lead("A Deli", "Email Sent");
    const b = await lead("B Deli", "Email Sent");
    const c = await lead("C Deli", null); // sent, then undone
    const sent = (leadId: string, when: string) => ({ tenantId: t, leadId, column: "email_status", new: "Email Sent", actorKind: "person", actorName: "Mia", actorUserId: mia, at: at(when) });
    await d.insert(leadCells).values([sent(a, "2026-11-24T09:00:00Z"), sent(b, "2026-11-24T10:00:00Z"), sent(a, "2026-11-25T09:00:00Z"), sent(c, "2026-11-25T10:00:00Z")]);
    // the 25th: one lead still sent + one follow-up = 2, the goal
    await d.insert(leadFollowUps).values({ tenantId: t, leadId: b, step: 1, channel: "email", sentAt: at("2026-11-25T11:00:00Z"), byUser: mia, byName: "Mia" });
    const s = await settingsOf(d, t);
    expect((await goalDaysIn(d, t, at("2026-11-23T00:00:00Z"), at("2026-11-30T00:00:00Z"), s)).get(mia)).toEqual({ email: 2, whatsapp: 0 });
    expect((await goalDaysIn(d, t, at("2026-11-25T00:00:00Z"), at("2026-11-30T00:00:00Z"), s)).get(mia)).toEqual({ email: 1, whatsapp: 0 });
    const x = (await extrasIn(d, t, at("2026-11-23T00:00:00Z"), at("2026-11-30T00:00:00Z"), s)).get(mia)!;
    expect(x).toMatchObject({ followUps: 1, goalDays: { email: 2, whatsapp: 0 } });
    expect(x.did).toBeGreaterThan(0);
  });
});

describe("a bounce", () => {
  it("counts for the person who sent the lead, in the period it was marked", () => {
    const people = [{ id: "u1", name: "Mia", email: "m@acme.example", role: "member" }];
    const l = (o: Partial<LeadFact>): LeadFact => ({ id: "l1", emailStatus: "Email Sent", sentBy: ["Mia"], sentAt: at("2026-11-20T10:00:00Z"), result: "Bounced", resultDate: "2026-11-24", updatedAt: at("2026-11-24T10:00:00Z"), ...o });
    expect(scoreboard(people, [], [l({})], [], at("2026-11-23T00:00:00Z"), at("2026-11-26T00:00:00Z"), 0, undefined, "UTC")[0].bounced).toBe(1);
    expect(scoreboard(people, [], [l({ resultDate: "2026-11-21" })], [], at("2026-11-23T00:00:00Z"), at("2026-11-26T00:00:00Z"), 0, undefined, "UTC")[0].bounced).toBeUndefined();
  });
});
