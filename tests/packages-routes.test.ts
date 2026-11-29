// The Packages page's routes, as each person: a member is refused every write, a manager publishes one at a time and
// only the owner publishes several, nobody reaches another company's package, Save never publishes, a set-aside package
// is out of every list and every write until it is restored, and a key never publishes or touches a set-aside one
// (its refused price change is logged nowhere, its allowed one is). Invented people and packages.
import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { addDraft, keyPatchPackage, listPackages, listSetAside, savePackages, SET_ASIDE } from "@/lib/assets";
import { memoryDb, type Db } from "@/lib/db";
import { assetPackageChanges, assetPackages } from "@/lib/db/schema";
import { addUser, createTenant, settingsOf } from "@/lib/tenants";

type Who = { userId: string; tenantId: string; role: string; name: string; email: string; acked: boolean };
const h: { who: Who | null } = { who: null };
let d: Db;
let t = "";
let other = "";
const people: Record<string, Who> = {};
const ids: Record<string, string> = {};
const site = { origin: "http://peek.test", host: "peek.test", "content-type": "application/json" };

beforeEach(async () => {
  vi.resetModules();
  d = await memoryDb();
  const a = await createTenant(d, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
  t = a.tenant.id;
  const m = await addUser(d, t, "m@acme.example", "Mia");
  const g = await addUser(d, t, "g@acme.example", "Gus", "manager");
  people.owner = { userId: a.owner.id, tenantId: t, role: "owner", name: "Olu", email: "o@acme.example", acked: true };
  people.member = { userId: m.id, tenantId: t, role: "member", name: "Mia", email: "m@acme.example", acked: true };
  people.manager = { userId: g.id, tenantId: t, role: "manager", name: "Gus", email: "g@acme.example", acked: true };
  const blank = { offer: "", buyer: "", deliverables: [], email: "", why: "", sources: [] };
  await savePackages(d, t, [
    { name: "Starter Website", price: "$670", status: "draft", ...blank },
    { name: "Monthly Care", price: "$99/month", status: "draft", ...blank },
    { name: "Live Offer", price: "$200", status: "published", ...blank },
  ], "Olu");
  for (const p of await listPackages(d, t)) ids[p.name] = p.id;
  const b = await createTenant(d, "Other", "other", { email: "o@other.example", name: "Ora" });
  other = b.tenant.id;
  await savePackages(d, other, [{ name: "Theirs", price: "$1", status: "draft", ...blank }], "Ora");
  ids.Theirs = (await listPackages(d, other))[0].id;
  vi.doMock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => d }));
  vi.doMock("@/lib/auth", async (orig) => ({ ...(await orig<typeof import("@/lib/auth")>()), me: async () => (h.who ? { ...h.who, settings: await settingsOf(d, h.who.tenantId) } : null) }));
});
afterEach(() => {
  vi.doUnmock("@/lib/db");
  vi.doUnmock("@/lib/auth");
});

const ctx = (id: string) => ({ params: Promise.resolve({ id }) });
const req = (url: string, method: string, body?: unknown) => new Request(`http://peek.test${url}`, { method, headers: site, body: body === undefined ? undefined : JSON.stringify(body) });
const one = async () => import("@/app/api/assets/package/[id]/route");
const add = async (body: unknown) => (await import("@/app/api/assets/package/route")).POST(req("/api/assets/package", "POST", body));
const publish = async (list: string[]) => (await import("@/app/api/assets/publish/route")).POST(req("/api/assets/publish", "POST", { ids: list }));
const aside = async (id: string, restore = false) => (await import("@/app/api/assets/package/[id]/set-aside/route")).POST(req(`/api/assets/package/${id}/set-aside`, "POST", restore ? { restore: true } : {}), ctx(id));
const put = async (id: string, fields: unknown) => (await one()).PUT(req(`/api/assets/package/${id}`, "PUT", { fields }), ctx(id));
const del = async (id: string) => (await one()).DELETE(req(`/api/assets/package/${id}`, "DELETE"), ctx(id));

describe("who may write", () => {
  it("nobody signed in: 401; a member: 403 on every write, nothing changed", async () => {
    h.who = null;
    expect((await put(ids["Starter Website"], { price: "$1" })).status).toBe(401);
    h.who = people.member;
    expect((await put(ids["Starter Website"], { price: "$1" })).status).toBe(403);
    expect((await del(ids["Starter Website"])).status).toBe(403);
    expect((await add({ name: "New" })).status).toBe(403);
    expect((await publish([ids["Starter Website"]])).status).toBe(403);
    expect((await aside(ids["Starter Website"])).status).toBe(403);
    expect((await listPackages(d, t)).map((p) => [p.name, p.price, p.status])).toEqual([
      ["Starter Website", "$670", "draft"],
      ["Monthly Care", "$99/month", "draft"],
      ["Live Offer", "$200", "published"],
    ]);
  });

  it("a manager publishes one at a time; only the owner publishes several", async () => {
    h.who = people.manager;
    expect((await publish([ids["Starter Website"], ids["Monthly Care"]])).status).toBe(403);
    expect((await publish([ids["Starter Website"]])).status).toBe(200);
    h.who = people.owner;
    await savePackages(d, t, [...(await listPackages(d, t)).map((p) => ({ ...p, status: "draft" as const }))], "Olu");
    expect((await publish([ids["Starter Website"], ids["Monthly Care"]])).status).toBe(200);
    expect((await listPackages(d, t, "published")).length).toBe(2);
  });

  it("another company's package is out of reach by id", async () => {
    h.who = people.owner;
    expect((await put(ids.Theirs, { price: "$0" })).status).toBe(404);
    expect((await del(ids.Theirs)).status).toBe(404);
    expect((await aside(ids.Theirs)).status).toBe(404);
    expect((await listPackages(d, other))[0]).toMatchObject({ name: "Theirs", price: "$1" });
  });

  it("Save never publishes a draft, and a new package starts as a draft", async () => {
    h.who = people.owner;
    const r = await put(ids["Starter Website"], { status: "published" });
    expect(r.status).toBe(400);
    expect((await r.json()).error).toMatch(/Publish button/);
    expect((await add({ name: "New", status: "published" })).status).toBe(400);
    // a published one may go back to draft through Save
    expect((await put(ids["Live Offer"], { status: "draft" })).status).toBe(200);
  });
});

describe("set aside", () => {
  it("leaves every list and every write until restored; restore brings it back as a draft", async () => {
    h.who = people.manager;
    expect((await aside(ids["Live Offer"])).status).toBe(200);
    expect((await listPackages(d, t)).map((p) => p.name)).toEqual(["Starter Website", "Monthly Care"]);
    expect((await listPackages(d, t, SET_ASIDE as never)).map((p) => p.name)).toEqual(["Starter Website", "Monthly Care"]); // never listed, whatever is asked
    expect((await listSetAside(d, t)).map((p) => [p.name, p.setAsideBy])).toEqual([["Live Offer", "Gus"]]);
    expect((await put(ids["Live Offer"], { price: "$1" })).status).toBe(409);
    expect((await del(ids["Live Offer"])).status).toBe(404);
    expect((await aside(ids["Live Offer"])).status).toBe(404); // twice is refused
    // a key: no patch, no new draft of that name, and the full-list PUT cannot reach it
    expect(await keyPatchPackage(d, t, ids["Live Offer"], { price: "$1" }, "engine", "engine")).toMatchObject({ ok: false, status: 404 });
    expect(await addDraft(d, t, { name: "live offer", price: "$9", offer: "", buyer: "", deliverables: ["x"], why: "", sources: [] }, "Package Designer")).toEqual({ refused: expect.stringMatching(/set aside/) });
    expect(await savePackages(d, t, [{ id: ids["Live Offer"], name: "Live Offer", price: "$1", status: "draft", offer: "", buyer: "", deliverables: [], email: "", why: "", sources: [] }], "owner key")).toMatchObject({ ok: false });
    expect((await aside(ids["Live Offer"], true)).status).toBe(200);
    expect((await listPackages(d, t)).find((p) => p.id === ids["Live Offer"])).toMatchObject({ status: "draft" });
  });
});

describe("a key's change to one package", () => {
  it("never changes a published package's price (405, nothing logged); an allowed change is logged", async () => {
    const r = await keyPatchPackage(d, t, ids["Live Offer"], { price: "$1" }, "Validator", "validator");
    expect(r).toMatchObject({ ok: false, status: 405 });
    expect(await d.select().from(assetPackageChanges)).toEqual([]);
    expect(await keyPatchPackage(d, t, ids["Live Offer"], { email: "Hello" }, "Validator", "validator")).toMatchObject({ ok: true });
    const log = await d.select().from(assetPackageChanges);
    expect(log.map((l) => [l.field, l.new, l.by, l.via])).toEqual([["email", "Hello", "Validator", "validator"]]);
    expect((await d.select({ price: assetPackages.price }).from(assetPackages).where(eq(assetPackages.id, ids["Live Offer"])))[0].price).toBe("$200");
  });
});

describe("solves and competitors", () => {
  it("a person saves them; a key sets them on a draft only; bad competitor lines are refused; the API shows them", async () => {
    const { competitorsOf, packageJson } = await import("@/lib/assets");
    expect(competitorsOf([{ name: "Wix", price: "$17/mo", url: "https://wix.example/plans", checked: "2026-11" }])).toEqual([{ name: "Wix", price: "$17/mo", url: "https://wix.example/plans", checked: "2026-11" }]);
    expect(competitorsOf([{ price: "$1" }])).toEqual({ error: expect.stringMatching(/no name/) });
    expect(competitorsOf([{ name: "X", url: "http://x.example" }])).toEqual({ error: expect.stringMatching(/https/) });
    expect(competitorsOf(Array.from({ length: 7 }, () => ({ name: "X" })))).toEqual({ error: expect.stringMatching(/at most 6/) });
    h.who = people.manager;
    const r = await put(ids["Starter Website"], { solves: "No website, so nobody finds the menu", competitors: [{ name: "Wix", price: "$17/mo", url: "", checked: "2026-11" }] });
    expect(r.status).toBe(200);
    const kept = (await listPackages(d, t)).find((p) => p.id === ids["Starter Website"])!;
    expect(kept).toMatchObject({ solves: "No website, so nobody finds the menu", competitors: [{ name: "Wix", price: "$17/mo", url: "", checked: "2026-11" }] });
    expect(packageJson(kept)).toMatchObject({ solves: "No website, so nobody finds the menu", competitors: [{ name: "Wix" }] });
    expect(await keyPatchPackage(d, t, ids["Monthly Care"], { solves: "The site goes stale" }, "Package Designer", "engine")).toMatchObject({ ok: true });
    expect(await keyPatchPackage(d, t, ids["Live Offer"], { solves: "x" }, "Package Designer", "engine")).toMatchObject({ ok: false, status: 405 });
  });
});

describe("an agent's proposed change", () => {
  it("needs evidence; waits on the package untouched; one agent at a time; a person applies or dismisses; set aside is 404", async () => {
    const { mintKey } = await import("@/lib/api-keys");
    const token = (await mintKey(d, t, "engine", ["board:read", "board:write"])).token;
    const route = await import("@/app/v1/assets/[list]/[id]/proposal/route");
    const send = async (id: string, b: unknown) =>
      route.POST(new Request(`http://peek.test/v1/assets/packages/${id}/proposal`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(b) }), { params: Promise.resolve({ list: "packages", id }) });
    const live = ids["Live Offer"];
    const noEvidence = await send(live, { fields: { price: "$250" }, by: "Package Designer" });
    expect(noEvidence.status).toBe(400);
    expect((await noEvidence.json()).error.message ?? "").toMatch(/evidence/);
    expect((await send(live, { fields: { status: "draft" }, evidence: "x", by: "Package Designer" })).status).toBe(400);
    const ok = await send(live, { fields: { price: "$250", solves: "No site of their own" }, evidence: "Wix $17-$39/month, wix.example, read 2026-11", note: "closer to the market", by: "Package Designer" });
    expect(ok.status).toBe(201);
    const now = (await listPackages(d, t)).find((p) => p.id === live)!;
    expect(now.price).toBe("$200"); // nothing changes until Apply
    expect(now.proposal).toMatchObject({ fields: { price: "$250", solves: "No site of their own" }, evidence: expect.stringMatching(/Wix/), by: "Package Designer", via: "engine" });
    expect((await send(live, { fields: { price: "$300" }, evidence: "y", by: "The CEO" })).status).toBe(409); // another agent waits
    expect((await send(live, { fields: { price: "$260" }, evidence: "newer", by: "Package Designer" })).status).toBe(201); // its own replaces
    h.who = people.member;
    const decide = async (id: string, action: string) => (await import("@/app/api/assets/package/[id]/proposal/route")).POST(req(`/api/assets/package/${id}/proposal`, "POST", { action }), ctx(id));
    expect((await decide(live, "apply")).status).toBe(403);
    h.who = people.manager;
    expect((await decide(live, "apply")).status).toBe(200);
    expect((await listPackages(d, t)).find((p) => p.id === live)).toMatchObject({ price: "$260", proposal: null, status: "published", updatedBy: "Gus" });
    expect((await decide(live, "dismiss")).status).toBe(409); // nothing waits now
    expect((await send(ids["Starter Website"], { fields: { offer: "Reply for the sample" }, evidence: "z", by: "Package Designer" })).status).toBe(201);
    expect((await decide(ids["Starter Website"], "dismiss")).status).toBe(200);
    expect((await listPackages(d, t)).find((p) => p.id === ids["Starter Website"])).toMatchObject({ offer: "", proposal: null });
    await aside(ids["Monthly Care"]);
    expect((await send(ids["Monthly Care"], { fields: { price: "$1" }, evidence: "z" })).status).toBe(404);
  });
});
