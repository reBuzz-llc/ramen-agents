// Each person's own send goals: the owner's per-person numbers replace the company's for that person only, where set.
import { describe, expect, it, vi } from "vitest";
import { POST as settingsPost } from "@/app/api/settings/route";
import { memoryDb } from "@/lib/db";
import { leadCells, leads } from "@/lib/db/schema";
import { goalDaysIn } from "@/lib/leaderboard-db";
import { goalsOf, personGoalsFromForm, weeklyGoalsOf } from "@/lib/send-goals";
import { todayOf } from "@/lib/send-goals-db";
import { sectionOf } from "@/lib/settings-nav";
import { addUser, createTenant, settingsOf, updateSettings } from "@/lib/tenants";

const h = vi.hoisted(() => ({ db: null as unknown, who: null as unknown }));
vi.mock("@/lib/auth", () => ({ me: async () => h.who, sessionHint: async () => null }));
vi.mock("@/lib/db", async (real) => ({ ...(await real<typeof import("@/lib/db")>()), db: async () => h.db }));

const form = (o: Record<string, string>) => ({ get: (k: string) => (k in o ? o[k] : null) });

describe("goalsOf and weeklyGoalsOf with a person", () => {
  const settings = {
    sendGoals: {
      email: 5,
      whatsapp: 3,
      weeklyEmail: 20,
      weeklyWhatsapp: null as unknown as number,
      people: {
        mia: { email: 9 },
        bo: { email: -1, whatsapp: 2.5 },
        cy: { email: 201, whatsapp: 200, weeklyEmail: 1001, weeklyWhatsapp: 1000 },
        di: { weeklyEmail: 50 },
        ed: { weeklyWhatsapp: 7 },
      },
    },
  };

  it("no user id gives the company's goals", () => {
    expect(goalsOf(settings)).toEqual({ email: 5, whatsapp: 3 });
    expect(goalsOf(settings, null)).toEqual({ email: 5, whatsapp: 3 });
    expect(weeklyGoalsOf(settings)).toEqual({ email: 20, whatsapp: null });
  });
  it("a person with an own email goal gets it and the company's WhatsApp goal; another person is unaffected", () => {
    expect(goalsOf(settings, "mia")).toEqual({ email: 9, whatsapp: 3 });
    expect(goalsOf(settings, "someone-else")).toEqual({ email: 5, whatsapp: 3 });
  });
  it("invalid own values fall back to the company's", () => {
    expect(goalsOf(settings, "bo")).toEqual({ email: 5, whatsapp: 3 });
    expect(goalsOf(settings, "cy")).toEqual({ email: 5, whatsapp: 200 });
    expect(weeklyGoalsOf(settings, "cy")).toEqual({ email: 20, whatsapp: 1000 });
  });
  it("an own weekly goal beats the company's; an unset one falls back, even to null", () => {
    expect(weeklyGoalsOf(settings, "di")).toEqual({ email: 50, whatsapp: null });
    expect(weeklyGoalsOf(settings, "ed")).toEqual({ email: 20, whatsapp: 7 });
    expect(weeklyGoalsOf(settings, "mia")).toEqual({ email: 20, whatsapp: null });
    expect(weeklyGoalsOf({ sendGoals: { people: { mia: { weeklyEmail: undefined } } } }, "mia")).toEqual({ email: null, whatsapp: null });
  });
});

describe("personGoalsFromForm", () => {
  it("keeps listed people's valid numbers only, leaves out blanks and a person with nothing set, keeps 0", () => {
    const f = form({
      "email:a": "4",
      "whatsapp:a": "",
      "weeklyEmail:a": "300",
      "email:b": "",
      "whatsapp:b": " ",
      "weeklyEmail:b": "",
      "weeklyWhatsapp:b": "",
      "email:c": "0",
      "whatsapp:c": "x",
      "email:zz": "6", // not a listed person
    });
    expect(personGoalsFromForm(f, ["a", "b", "c"])).toEqual({ a: { email: 4, weeklyEmail: 300 }, c: { email: 0 } });
  });
});

describe("a person's own goal in the day and the goal days", () => {
  it("todayOf uses the person's own daily goal; another person gets the company's", async () => {
    const d = await memoryDb();
    const { tenant } = await createTenant(d, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    const t = tenant.id;
    const mia = (await addUser(d, t, "m@acme.example", "Mia")).id;
    const ben = (await addUser(d, t, "b@acme.example", "Ben")).id;
    await updateSettings(d, t, () => ({ sendGoals: { email: 5, whatsapp: 3, people: { [mia]: { email: 8 } } } }));
    const now = new Date("2026-11-25T12:00:00Z");
    expect((await todayOf(d, t, mia, now)).email).toEqual({ sent: 0, goal: 8, left: 8 });
    expect((await todayOf(d, t, mia, now)).whatsapp.goal).toBe(3);
    expect((await todayOf(d, t, ben, now)).email.goal).toBe(5);
  });

  it("goalDaysIn compares each person's day to that person's own goal", async () => {
    const d = await memoryDb();
    const { tenant } = await createTenant(d, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    const t = tenant.id;
    const mia = (await addUser(d, t, "m@acme.example", "Mia")).id;
    const ben = (await addUser(d, t, "b@acme.example", "Ben")).id;
    await updateSettings(d, t, () => ({ sendGoals: { email: 5, whatsapp: 0, people: { [mia]: { email: 1 } } }, timezone: "UTC" }));
    const lead = async (business: string) => (await d.insert(leads).values({ tenantId: t, business, emailStatus: "Email Sent" }).returning())[0].id;
    const sent = (leadId: string, name: string, userId: string) => ({ tenantId: t, leadId, column: "email_status", new: "Email Sent", actorKind: "person", actorName: name, actorUserId: userId, at: new Date("2026-11-25T09:00:00Z") });
    await d.insert(leadCells).values([sent(await lead("A Deli"), "Mia", mia), sent(await lead("B Deli"), "Ben", ben)]);
    const days = await goalDaysIn(d, t, new Date("2026-11-25T00:00:00Z"), new Date("2026-11-26T00:00:00Z"), await settingsOf(d, t));
    expect(days.get(mia)?.email).toBe(1);
    expect(days.get(ben)?.email ?? 0).toBe(0);
  });
});

describe("the settings route's personGoals action", () => {
  async function setup() {
    const d = await memoryDb();
    h.db = d;
    const { tenant, owner } = await createTenant(d, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    const mia = await addUser(d, tenant.id, "m@acme.example", "Mia");
    const person = (u: { id: string; name: string | null; email: string }, role: string) => ({ tenantId: tenant.id, userId: u.id, name: u.name ?? "", email: u.email, acked: true, role, tenantName: "Acme", settings: {} });
    return { d, t: tenant.id, mia, asOwner: person(owner, "owner"), asMember: person(mia, "member") };
  }
  const post = (fields: Record<string, string>) => {
    const body = new URLSearchParams({ action: "personGoals", ...fields });
    return settingsPost(new Request("http://peek.test/api/settings", { method: "POST", headers: { origin: "http://peek.test", host: "peek.test", "content-type": "application/x-www-form-urlencoded" }, body }));
  };

  it("the owner saves each person's goals and goes back to Rates; empty boxes clear them", async () => {
    const s = await setup();
    h.who = s.asOwner;
    const r = await post({ [`email:${s.mia.id}`]: "7", [`weeklyWhatsapp:${s.mia.id}`]: "12", "email:not-a-user": "9" });
    expect(r.status).toBe(303);
    expect(new URL(r.headers.get("location")!).pathname).toBe("/settings/rates");
    expect((await settingsOf(s.d, s.t)).sendGoals?.people).toEqual({ [s.mia.id]: { email: 7, weeklyWhatsapp: 12 } });
    // a change stamps limitsChangedAt for the agents; the same numbers again do not
    const stamped = (await settingsOf(s.d, s.t)).sendGoals?.limitsChangedAt;
    expect(typeof stamped).toBe("string");
    await post({ [`email:${s.mia.id}`]: "7", [`weeklyWhatsapp:${s.mia.id}`]: "12" });
    expect((await settingsOf(s.d, s.t)).sendGoals?.limitsChangedAt).toBe(stamped);
    const cleared = await post({ [`email:${s.mia.id}`]: "" });
    expect(cleared.status).toBe(303);
    expect((await settingsOf(s.d, s.t)).sendGoals?.people).toEqual({});
  });
  it("a member is refused and nothing is saved", async () => {
    const s = await setup();
    h.who = s.asMember;
    const r = await post({ [`email:${s.mia.id}`]: "7" });
    expect(r.status).toBe(403);
    expect((await settingsOf(s.d, s.t)).sendGoals?.people).toBeUndefined();
  });
  it("the action's form comes back to the Rates page", () => {
    expect(sectionOf("personGoals")).toBe("rates");
  });
});
