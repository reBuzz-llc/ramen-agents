import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
// @ts-ignore TS5097
import { fromPeek, summarise } from "../lib/lead-rows.ts";

const fixture = JSON.parse(readFileSync(new URL("./fixtures/peek-leads.json", import.meta.url), "utf8")) as { pages: { leads: Record<string, unknown>[]; next: number; more: boolean }[] };
const peekRows = fixture.pages.flatMap((p) => p.leads);

test("Peek leads become rows: Status mixes the two tracks, empty cells are empty", () => {
  const all = { result: true, whatsapp: true, draftWhatsapp: true, mapLink: true, draftColumn: true };
  const strip = (r: { edited: string }) => ({ ...r, edited: "" });
  assert.deepEqual(peekRows.map(fromPeek).map(strip), [
    { business: "Acme Bakery", website: "https://acmebakery.example", industry: "Bakery", result: "Replied", resultDate: "2026-11-01", status: ["Email Sent", "WhatsApp Verified"], draftEmail: "Hi Maria", draftWhatsapp: "", whatsapp: "https://wa.me/1718", mapLink: "", edited: "", has: all },
    { business: "Bravo Barbers", website: "https://bravo.example", industry: "Barbershop", result: "", resultDate: "", status: [], draftEmail: "skip: chain", draftWhatsapp: "", whatsapp: "", mapLink: "https://maps.example/b", edited: "", has: all },
    { business: "Cedar Dental", website: "", industry: "Dental clinic", result: "", resultDate: "", status: ["Ready to Send Email"], draftEmail: "Hi Cedar", draftWhatsapp: "Hello", whatsapp: "", mapLink: "", edited: "", has: all },
  ]);
});

test("the Reports counts", () => {
  const now = new Date("2026-11-02T12:00:00Z").getTime();
  const src = () => "Web search or added by hand";
  const fromP = summarise(peekRows.map(fromPeek), src, "Draft email", now);
  assert.deepEqual(fromP.pipeline, { leads: 3, drafted: 2, sent: 1, replied: 1, meeting: 0, client: 0 });
  assert.deepEqual(fromP.drafts, { column: "Draft email", stage: "", drafted: 2, skipped: 1, waiting: 0, unsent: 1 });
  assert.equal(fromP.sent, 1);
  assert.equal(fromP.whatsappVerified, 1);
  assert.equal(fromP.repliesWeek, 1);
  assert.deepEqual([fromP.whatsapp, fromP.whatsappDrafts, fromP.mapLinks], [1, 1, 1]);
});

test("readPeekCached: a full pull, then only what changed; a 304 pulls nothing; archived leads leave the cache", async () => {
  // @ts-ignore TS5097
  const { readPeekCached } = await import("../lib/lead-rows.ts");
  const calls: { url: string; inm: string | null }[] = [];
  const respond = (pages: Record<number, { leads: object[]; next: number; more: boolean }>, status = 200) => async (u: string, init?: RequestInit) => {
    const since = Number(new URL(u).searchParams.get("since"));
    calls.push({ url: u, inm: new Headers(init?.headers).get("If-None-Match") });
    if (status === 304) return new Response(null, { status: 304 });
    return new Response(JSON.stringify(pages[since]), { status: 200, headers: { etag: `W/"leads-${pages[since].next}"` } });
  };
  const now = Date.parse("2026-11-06T18:00:00Z");
  const first = await readPeekCached("https://peek.example", "k", null, now, respond({ 0: { leads: [{ id: "a", business: "A" }, { id: "b", business: "B" }], next: 2, more: false } }));
  assert.equal(first.leads.length, 2);
  assert.match(calls[0].url, /since=0&limit=500&archived=true&fields=business,/);
  assert.equal(first.cache.rev, 2);
  // an hour later: only since=2 is asked, with the ETag; b archived, c new
  const second = await readPeekCached("https://peek.example", "k", first.cache, now + 3600e3, respond({ 2: { leads: [{ id: "b", archived: true }, { id: "c", business: "C" }], next: 4, more: false } }));
  assert.equal(calls[1].inm, 'W/"leads-2"');
  assert.match(calls[1].url, /since=2&/);
  assert.deepEqual(second.leads.map((l: Record<string, unknown>) => String(l.id)).sort(), ["a", "c"]);
  assert.equal(second.pulled, 2);
  const third = await readPeekCached("https://peek.example", "k", second.cache, now + 7200e3, respond({}, 304));
  assert.equal(third.pulled, 0);
  assert.equal(third.leads.length, 2);
  // a day on is not a full pull: only what changed, with the ETag
  const day = await readPeekCached("https://peek.example", "k", third.cache, now + 25 * 3600e3, respond({ 4: { leads: [], next: 4, more: false } }));
  assert.match(calls[calls.length - 1].url, /since=4&/);
  assert.equal(calls[calls.length - 1].inm, 'W/"leads-4"');
  assert.equal(day.leads.length, 2, "the cached leads stay");
  // eight days after the last full pull: the whole board again (a row Peek deleted outright leaves the cache this way)
  await readPeekCached("https://peek.example", "k", day.cache, now + 8 * 24 * 3600e3, respond({ 0: { leads: [{ id: "a", business: "A" }], next: 5, more: false } }));
  assert.match(calls[calls.length - 1].url, /since=0&/);
  assert.equal(calls[calls.length - 1].inm, null, "a full pull sends no ETag");
});

test("a changed Peek address still pulls the whole board, whatever the cache's age", async () => {
  // @ts-ignore TS5097
  const { readPeekCached, FULL_EVERY_MS } = await import("../lib/lead-rows.ts");
  assert.equal(FULL_EVERY_MS, 7 * 24 * 3600e3);
  const asked: string[] = [];
  const get = (async (u: string) => {
    asked.push(u);
    return new Response(JSON.stringify({ leads: [{ id: "x", business: "X" }], next: 9, more: false }), { status: 200, headers: { etag: 'W/"leads-9"' } });
  }) as never;
  const now = Date.parse("2026-11-29T18:00:00Z");
  const cache = { url: "https://old.example", rev: 7, fullAt: new Date(now - 60e3).toISOString(), etag: 'W/"leads-7"', leads: { a: { id: "a" } } };
  const r = await readPeekCached("https://new.example", "k", cache, now, get);
  assert.match(asked[0], /^https:\/\/new\.example\/v1\/boards\/leads\/rows\?since=0&/);
  assert.deepEqual(r.leads.map((l: Record<string, unknown>) => l.id), ["x"], "nothing from the old address is kept");
  assert.equal(r.cache.url, "https://new.example");
});
