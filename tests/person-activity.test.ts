// This week's drop-down under a name: what each person did in the period, from the records Peek keeps with who and
// when. One line per lead per day naming what changed (sent first, never a draft's text), the clock, presses with the
// business or person they were about, an agent's writes never, and nothing outside the period. Invented people.
import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { memoryDb, type Db } from "@/lib/db";
import { leadCells, leads, samples, sessionPresses, shifts } from "@/lib/db/schema";
import { activityOf, byDay, editLine, isSettingsAction } from "@/lib/person-activity";
import { addUser, createTenant } from "@/lib/tenants";

const at = (s: string) => new Date(s);
const FROM = at("2026-11-23T00:00:00Z");
const UNTIL = at("2026-11-30T00:00:00Z");

describe("a lead's edits in one line", () => {
  it("says what happened first, then the rest by name; never a value it was not meant to read", () => {
    expect(editLine([{ column: "draft_email", value: null }, { column: "email_status", value: "Email Sent" }, { column: "sent_by", value: null }, { column: "sent_at", value: null }])).toBe("email sent; changed draft email");
    expect(editLine([{ column: "result", value: "Meeting" }, { column: "result_date", value: null }])).toBe("result: Meeting");
    expect(editLine([{ column: "pain_point", value: null }, { column: "pain_point", value: null }, { column: "contact_person", value: null }])).toBe("changed pain point, contact person");
    expect(editLine([{ column: "whatsapp_status", value: "WhatsApp msg sent" }])).toBe("WhatsApp sent");
  });
  it("keeps only the Settings actions it knows", () => {
    expect([isSettingsAction("sendGoals"), isSettingsAction("toString"), isSettingsAction("nope")]).toEqual([true, false, false]);
  });
});

describe("what each person did", () => {
  let d: Db;
  let t = "";
  let owner = "";
  let mia = "";
  let gus = "";
  beforeEach(async () => {
    d = await memoryDb();
    const c = await createTenant(d, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    t = c.tenant.id;
    owner = c.owner.id;
    mia = (await addUser(d, t, "m@acme.example", "Mia")).id;
    gus = (await addUser(d, t, "g@acme.example", "Gus")).id;
  });

  it("gathers the clock, a lead's edits per day, presses by name, and leaves out agents and other periods", async () => {
    const [shop] = await d.insert(leads).values({ tenantId: t, business: "Delta Deli" }).returning();
    const mine = { tenantId: t, leadId: shop.id, actorKind: "person", actorName: "Mia", actorUserId: mia };
    await d.insert(leadCells).values([
      { ...mine, column: "draft_email", new: "Secret draft words", at: at("2026-11-24T09:00:00Z") },
      { ...mine, column: "email_status", new: "Email Sent", at: at("2026-11-24T09:05:00Z") },
      { ...mine, column: "pain_point", new: "x", at: at("2026-11-25T10:00:00Z") },
      { ...mine, column: "pain_point", new: "y", at: at("2026-11-25T10:01:00Z"), outcome: "refused", reason: "person_wins" },
      { ...mine, column: "website", new: "z", at: at("2026-11-20T10:00:00Z") }, // the week before
      { tenantId: t, leadId: shop.id, column: "industry", new: "Food", actorKind: "bot", actorName: "engine", via: "engine", at: at("2026-11-24T11:00:00Z") },
    ]);
    await d.insert(shifts).values({ tenantId: t, userId: mia, startedAt: at("2026-11-24T08:00:00Z"), endedAt: at("2026-11-24T12:30:00Z") });
    const [s] = await d.insert(samples).values({ tenantId: t, leadId: shop.id, slug: "delta-deli", template: "t" }).returning();
    await d.insert(sessionPresses).values([
      { tenantId: t, userId: mia, action: "sample.reject", rowKind: "sample", rowId: s.id, at: at("2026-11-26T07:00:00Z") },
      { tenantId: t, userId: owner, action: "settings.save", rowKind: "settings", rowId: "sendGoals", at: at("2026-11-25T13:36:00Z") },
      { tenantId: t, userId: owner, action: "team.add", rowKind: "user", rowId: gus, at: at("2026-11-25T14:00:00Z") },
    ]);

    const got = await activityOf(d, t, [mia, owner, gus], FROM, UNTIL, "UTC");
    const texts = (id: string) => got.get(id)!.map((e) => e.text);
    expect(texts(mia)).toEqual([
      "Rejected the sample site for Delta Deli",
      "Delta Deli: changed pain point",
      "Delta Deli: email sent; changed draft email",
      "Clocked 08:00 to 12:30 (4h 30m)",
    ]);
    expect(got.get(mia)![0].href).toBe(`/leads?lead=${shop.id}`);
    expect(JSON.stringify(got.get(mia))).not.toMatch(/Secret draft words/);
    expect(texts(owner)).toEqual(["Added to the team: Gus", "Saved the daily send goals and time zone in Settings"]);
    expect(texts(gus)).toEqual([]);
    expect([...(await activityOf(d, t, null, FROM, UNTIL, "UTC")).keys()].sort()).toEqual([mia, owner, gus].sort()); // null: everyone active
    expect(byDay(got.get(mia)!, "UTC").map((g) => [g.day, g.lines.length])).toEqual([["2026-11-26", 1], ["2026-11-25", 1], ["2026-11-24", 2]]);
  });

  it("a clock still running, and one that began before the period, are said as such", async () => {
    await d.insert(shifts).values([
      { tenantId: t, userId: mia, startedAt: at("2026-11-22T22:00:00Z"), endedAt: at("2026-11-23T01:00:00Z") },
      { tenantId: t, userId: mia, startedAt: at("2026-11-26T06:00:00Z") },
    ]);
    const texts = (await activityOf(d, t, [mia], FROM, UNTIL, "UTC")).get(mia)!.map((e) => e.text);
    expect(texts).toEqual(["Clocked in; the clock is still running", "Clocked out (started before this period)"]);
  });
});

describe("the page", () => {
  it("opens the list on This week itself, under the row, and shows the owner's own actions outside the totals", () => {
    const page = readFileSync("app/week/page.tsx", "utf8");
    expect(page).toMatch(/q\.set\("who", id\)/);
    expect(page).toMatch(/who\.role === "owner" \? people\.filter\(\(p\) => off\.has\(p\.id\)\)/);
    expect(readFileSync("app/week/person-activity.tsx", "utf8")).not.toMatch(/dangerouslySetInnerHTML/);
  });
});
