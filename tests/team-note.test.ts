// The day's team note: PUT /v1/lists/team-note with the board:validate key only, its shape, replacing, taking it off, and the
// quiet card on the Clock page on its own day only.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TeamNoteCard from "@/app/team-note-card";
import { PUT } from "@/app/v1/lists/[name]/route";
import { mintKey } from "@/lib/api-keys";
import { memoryDb, type Db } from "@/lib/db";
import { leadLists, notifications, tenants } from "@/lib/db/schema";
import { dayIn } from "@/lib/send-goals";
import { NOTE_MAX, putTeamNote, teamNote } from "@/lib/team-note";
import { createTenant } from "@/lib/tenants";

let db: Db;
let t = "";
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => db }));

const TZ = "Asia/Tokyo";
const NOW = new Date("2026-12-01T18:30:00Z"); // 03:30 on 12-02 in Tokyo
const put = (b: Record<string, unknown>, now = NOW) => putTeamNote(db, t, b, TZ, "validator", now);
const note = (text: string, at = "2026-12-01T18:20:00Z", day = "2026-12-02") => ({ day, text, at });

beforeEach(async () => {
  db = await memoryDb();
  t = (await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" })).tenant.id;
});

describe("the note", () => {
  it("is kept for today in the company's timezone, trimmed, and shown on its own day only", async () => {
    expect(await put(note("  Two sites went out.\r\nOne reply.  "))).toEqual({ ok: true, day: "2026-12-02", replaced: false });
    expect(await teamNote(db, t, TZ, NOW)).toEqual({ day: "2026-12-02", text: "Two sites went out.\nOne reply.", at: "2026-12-01T18:20:00.000Z" });
    expect(await teamNote(db, t, TZ, new Date("2026-12-02T18:30:00Z"))).toBeNull();
    expect(await teamNote(db, t, TZ, new Date("2026-12-01T14:00:00Z"))).toBeNull();
  });

  it("another day is refused, yesterday's late retry too", async () => {
    for (const day of ["2026-12-01", "2026-12-03"]) expect(await put(note("x", undefined, day))).toMatchObject({ ok: false, status: 400, code: "not_today" });
    expect(await teamNote(db, t, TZ, NOW)).toBeNull();
  });

  it("the second replaces the first, an older one or a same-day retry out of order does not", async () => {
    await put(note("one"));
    expect(await put(note("two", "2026-12-01T18:25:00Z"))).toEqual({ ok: true, day: "2026-12-02", replaced: true });
    expect(await put(note("one"))).toMatchObject({ ok: false, status: 409, code: "older" });
    expect((await teamNote(db, t, TZ, NOW))?.text).toBe("two");
    expect((await db.select().from(leadLists).where(eq(leadLists.tenantId, t))).length).toBe(1);
  });

  it("an empty text takes the card off, and an older note does not bring it back", async () => {
    await put(note("one"));
    expect(await put(note("  ", "2026-12-01T18:26:00Z"))).toEqual({ ok: true, day: "2026-12-02", replaced: true, removed: true });
    expect(await teamNote(db, t, TZ, NOW)).toBeNull();
    expect(await put(note("one"))).toMatchObject({ ok: false, code: "older" });
    // yesterday's kept note never blocks today's
    expect(await put(note("next", "2026-12-02T20:00:00Z", "2026-12-03"), new Date("2026-12-02T20:01:00Z"))).toMatchObject({ ok: true, replaced: false });
  });

  it("over the limit is refused, never cut; a bad day, text or time is refused", async () => {
    expect(await put(note("x".repeat(NOTE_MAX)))).toMatchObject({ ok: true });
    expect(await put(note("x".repeat(NOTE_MAX + 1), "2026-12-01T18:27:00Z"))).toMatchObject({ ok: false, status: 413 });
    for (const b of [{}, { ...note("x"), day: "2026-13-40" }, { ...note("x"), text: 5 }, note("x", "soon"), note("x", "2026-12-01"), note("x", "2026-12-01T18:20:00"), note("x", "2026-12-01T18:36:00Z")])
      expect(await put(b)).toMatchObject({ ok: false, status: 400 });
    expect(await put(note("y", "2026-12-01T18:34:00+00:00"))).toMatchObject({ ok: true });
  });
});

describe("the route", () => {
  const ask = async (scopes: string[], b: unknown, name = "team-note") => {
    const { token } = await mintKey(db, t, "k", scopes as never);
    return PUT(new Request(`http://x/v1/lists/${name}`, { method: "PUT", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify(b) }), { params: Promise.resolve({ name }) });
  };
  it("takes the board:validate key only, and tells nobody", async () => {
    const [tn] = await db.select({ settings: tenants.settings }).from(tenants).where(eq(tenants.id, t));
    const today = { day: dayIn(new Date(), tn.settings.timezone), text: "Hello", at: new Date().toISOString() };
    for (const s of [["board:read"], ["board:read", "board:write"], ["board:write", "board:import"]]) expect((await ask(s, today)).status).toBe(403);
    expect(await teamNote(db, t, tn.settings.timezone)).toBeNull();
    const r = await ask(["board:read", "board:write", "board:validate"], today);
    expect([r.status, await r.json()]).toEqual([200, { ok: true, day: today.day, replaced: false }]);
    expect((await ask(["board:validate"], { ...today, day: "2020-01-01" })).status).toBe(400);
    expect((await ask(["board:validate"], { ...today, text: "x".repeat(601) })).status).toBe(413);
    expect(await db.select().from(notifications)).toEqual([]);
    // the lists are as they were: a list still needs its next
    expect((await ask(["board:write"], today, "send-next")).status).toBe(400);
    expect((await ask(["board:validate"], today, "other")).status).toBe(404);
  });
});

describe("the card", () => {
  it("shows the words as text, with whose it is and when, and nothing to press", () => {
    const html = renderToStaticMarkup(createElement(TeamNoteCard, { note: { day: "2026-12-02", text: "Hi <b>all</b> https://a.example", at: "2026-12-01T18:20:00.000Z" }, tz: TZ }));
    expect(html).toContain("Hi &lt;b&gt;all&lt;/b&gt; https://a.example");
    expect(html).toContain("The CEO");
    expect(html).not.toMatch(/<a |<button/);
  });
  it("is on the Clock page for everyone signed in, and a failed read never stops the page", () => {
    const page = readFileSync("app/page.tsx", "utf8");
    expect(page).toMatch(/teamNote\(d, who\.tenantId, who\.settings\.timezone\)\.catch\(\(\) => null\)/);
    expect(page.indexOf("<TeamNoteCard")).toBeGreaterThan(page.indexOf("<ClockView"));
    expect(page.indexOf("<TeamNoteCard")).toBeLessThan(page.indexOf("{work ? (\n            <Suspense"));
  });
});
