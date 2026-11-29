// The team notice: one message at the top of every page until each person presses Seen. The file's text and its one
// https link, Seen per person and per notice (a new notice is seen afresh), the sign-up notice untouched, the owner's
// "Seen by N of M", and the Seen route taking only the notice that is up now.
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryDb, type Db } from "@/lib/db";
import { acknowledged } from "@/lib/notice";
import { can } from "@/lib/roles";
import { clearTeamNotice, markSeen, noticeForPerson, noticeFromFile, safeLink, seenBy, setTeamNotice, shownNotice, TEAM_NOTICE_MAX } from "@/lib/team-notice";
import { addUser, createTenant, settingsOf } from "@/lib/tenants";

describe("the notice file", () => {
  it("plain text and at most one Link: line, which must be a plain https address", () => {
    expect(noticeFromFile("Please review the outreach.\n\nLink: https://peek.example/leads?x=1\n")).toEqual({ text: "Please review the outreach.", link: "https://peek.example/leads?x=1" });
    expect(noticeFromFile("Just text\r\n")).toEqual({ text: "Just text" });
    expect(noticeFromFile("A\nLink: http://peek.example/")).toEqual({ problem: expect.stringMatching(/https/) });
    expect(noticeFromFile("A\nlink: javascript:alert(1)")).toEqual({ problem: expect.stringMatching(/https/) });
    expect(noticeFromFile("A\nLink: https://a.example\nLink: https://b.example")).toEqual({ problem: expect.stringMatching(/one link/) });
    expect(noticeFromFile("Link: https://a.example")).toEqual({ problem: expect.stringMatching(/no text/) });
    expect(noticeFromFile("x".repeat(TEAM_NOTICE_MAX + 1))).toEqual({ problem: expect.stringMatching(/characters/) });
  });
  it("a link stored some other way is shown only if it is https, without a user name or password", () => {
    expect(safeLink("https://peek.example/a")).toBe("https://peek.example/a");
    for (const bad of ["http://peek.example", "javascript:alert(1)", "/leads", "https://u:p@peek.example", "", 7, null]) expect(safeLink(bad)).toBeNull();
    expect(shownNotice({ teamNotice: { id: "n1", text: " <b>hi</b> ", link: "data:text/html,x", setAt: "" } })).toEqual({ id: "n1", text: "<b>hi</b>", link: null });
    expect(shownNotice({ teamNotice: { id: "n1", text: "   ", setAt: "" } })).toBeNull();
  });
  it("the banner and the owner's page write the text as text, never as HTML", () => {
    for (const f of ["app/team-notice-banner.tsx", "app/settings/notice/page.tsx", "app/layout.tsx"]) expect(readFileSync(f, "utf8")).not.toMatch(/dangerouslySetInnerHTML/);
  });
});

describe("Seen, per person and per notice", () => {
  let d: Db;
  let tenantId = "";
  let owner = "";
  let member = "";
  let manager = "";
  beforeEach(async () => {
    d = await memoryDb();
    const t = await createTenant(d, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    tenantId = t.tenant.id;
    owner = t.owner.id;
    member = (await addUser(d, tenantId, "m@acme.example", "Mia")).id;
    manager = (await addUser(d, tenantId, "g@acme.example", "Gus", "manager")).id;
  });

  it("shown to everyone until they press Seen; the owner sees who has and when; the sign-up notice is untouched", async () => {
    expect(await noticeForPerson(d, tenantId, member)).toBeNull();
    const n = await setTeamNotice(d, tenantId, { text: "Review the outreach", link: "https://peek.example/leads" }, new Date("2026-11-25T12:00:00Z"));
    for (const u of [owner, member, manager]) expect(await noticeForPerson(d, tenantId, u)).toEqual({ id: n.id, text: "Review the outreach", link: "https://peek.example/leads" });
    expect(await markSeen(d, tenantId, member, n.id, await settingsOf(d, tenantId))).toBe(true);
    expect(await markSeen(d, tenantId, member, n.id, await settingsOf(d, tenantId))).toBe(true); // twice is once
    expect(await noticeForPerson(d, tenantId, member)).toBeNull();
    expect(await noticeForPerson(d, tenantId, owner)).not.toBeNull();
    const people = await seenBy(d, tenantId, n.id);
    expect(people.map((p) => [p.name, !!p.seenAt])).toEqual([["Mia", true], ["Gus", false], ["Olu", false]]);
    expect(await acknowledged(d, member)).toBeNull(); // Seen is not the sign-up notice's acknowledgment
  });

  it("only the notice up now can be marked; a new notice is seen afresh; taken down, nobody sees it", async () => {
    const first = await setTeamNotice(d, tenantId, { text: "One" });
    await markSeen(d, tenantId, member, first.id, await settingsOf(d, tenantId));
    const second = await setTeamNotice(d, tenantId, { text: "Two" });
    expect(await markSeen(d, tenantId, member, first.id, await settingsOf(d, tenantId))).toBe(false);
    expect(await noticeForPerson(d, tenantId, member)).toMatchObject({ id: second.id, text: "Two" });
    expect(await clearTeamNotice(d, tenantId)).toBe(true);
    expect(await noticeForPerson(d, tenantId, member)).toBeNull();
    expect(await markSeen(d, tenantId, member, second.id, await settingsOf(d, tenantId))).toBe(false);
    expect(await clearTeamNotice(d, tenantId)).toBe(false);
    expect((await seenBy(d, tenantId, first.id)).filter((p) => p.seenAt).length).toBe(1); // who saw it stays recorded
  });

  it("the owner alone has Settings > Notice", () => {
    expect([can("owner", "notice.team"), can("manager", "notice.team"), can("member", "notice.team")]).toEqual([true, false, false]);
  });
});

describe("the Seen route", () => {
  const h: { who: { userId: string; tenantId: string; role: string; acked: boolean } | null } = { who: null };
  let d: Db;
  let id = "";
  beforeEach(async () => {
    vi.resetModules();
    d = await memoryDb();
    const t = await createTenant(d, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    const m = await addUser(d, t.tenant.id, "m@acme.example", "Mia");
    id = (await setTeamNotice(d, t.tenant.id, { text: "Review the outreach" })).id;
    h.who = { userId: m.id, tenantId: t.tenant.id, role: "member", acked: true };
    vi.doMock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => d }));
    vi.doMock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), me: async () => (h.who ? { ...h.who, settings: await settingsOf(d, h.who.tenantId) } : null) }));
  });
  afterEach(() => {
    vi.doUnmock("@/lib/db");
    vi.doUnmock("@/lib/auth");
  });
  const post = async (body: unknown, origin = "http://peek.test") => {
    const { POST } = await import("@/app/api/team-notice/seen/route");
    return POST(new Request("http://peek.test/api/team-notice/seen", { method: "POST", headers: { origin, host: "peek.test", "content-type": "application/json" }, body: JSON.stringify(body) }));
  };

  it("marks the person's own Seen on the notice up now; another id, another site or nobody signed in is refused", async () => {
    expect((await post({ id }, "https://evil.example")).status).toBe(403);
    expect((await post({ id: "not-it" })).status).toBe(409);
    expect((await post({ id })).status).toBe(200);
    expect(await noticeForPerson(d, h.who!.tenantId, h.who!.userId)).toBeNull();
    h.who = null;
    expect((await post({ id })).status).toBe(401);
  });
});
