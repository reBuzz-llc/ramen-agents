import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error TS5097
import { allowanceOf, allowancePct, nextMidnightIn, nextReset, publishedLines, resetSeconds, resetWords } from "../lib/provider-allowance.ts";

const NOW = Date.parse("2026-11-14T15:00:00Z");
const L = (callsToday: number, tokensToday: number, tokensMonth = 0, modelCalls: Record<string, number> = {}) => ({ callsToday, tokensToday, tokensMonth, modelCalls });
const GROQ = {
  chain_name: "groq", published: { requests_per_minute: 30, requests_per_day: 1000, tokens_per_minute: 8000, tokens_per_day: 200000, tokens_per_month: null },
  reset: "midnight UTC", source_url: "https://console.groq.com/docs/rate-limits", checked: "2026-11-14", verified: true,
  ours: { calls_per_day: 900, tokens_per_day: null, tokens_per_month: null, cooldown_minutes: 30, why: "pacing", config: "web-bots.toml" },
  proposal: { raise: { calls_per_day: 1000 }, why: "the provider allows 1,000", status: "proposed" },
};

test("the provider's published limit, its share used today, the source, and our cap shown apart", () => {
  const a = allowanceOf("api.groq.com", GROQ, {}, L(120, 50_000), NOW);
  assert.deepEqual(a.lines, ["30 requests/min", "1,000 requests/day", "8,000 tokens/min", "200,000 tokens/day"]);
  assert.equal(a.limit, 200000);
  assert.equal(a.unit, "tokens");
  assert.equal(allowancePct(a), 25);
  assert.deepEqual(a.source, { url: "https://console.groq.com/docs/rate-limits", checked: "2026-11-14" });
  assert.equal(a.resetsAt, "2026-11-15T00:00:00.000Z");
  assert.deepEqual(a.ours, { text: "our pacing cap 900 calls/day", reached: false });
  assert.deepEqual(a.proposal, { text: "propose raising: calls per day 1,000", why: "the provider allows 1,000" });
});

test("our cap reached while a later test answered: amber, and the bar stays the provider's share, never 100% from our cap", () => {
  const a = allowanceOf("api.groq.com", GROQ, {}, L(900, 60_000), NOW, { lastTest: { ok: true, at: "2026-11-14T14:30:00" } });
  assert.equal(a.ours?.reached, true);
  assert.deepEqual(a.oursOnly, { at: "2026-11-14T14:30:00" });
  assert.equal(allowancePct(a), 30);
  const b = allowanceOf("api.groq.com", GROQ, {}, L(10, 1000), NOW, { lastTest: { ok: true, at: "2026-11-14T14:50:00" }, pausedSince: "2026-11-14T14:40:00" });
  assert.deepEqual(b.oursOnly, { at: "2026-11-14T14:50:00" });
  // a test before the hold does not count
  assert.equal(allowanceOf("api.groq.com", GROQ, {}, L(10, 1000), NOW, { lastTest: { ok: true, at: "2026-11-14T14:00:00" }, pausedSince: "2026-11-14T14:40:00" }).oursOnly, null);
});

test("the provider's headers: remaining requests are the bar and the reset when the limit is in requests", () => {
  const OR = { chain_name: "openrouter", published: { requests_per_day: 50 }, reset: "midnight UTC", verified: true };
  const limits = { "openrouter.ai/meta/llama:free": { source: "headers", status: 200, last_seen: "2026-11-14T14:58:00", limit_requests: "50", remaining_requests: "12", reset_requests: "3600" } };
  const a = allowanceOf("openrouter.ai", OR, limits, L(30, 0), NOW);
  assert.deepEqual(a.remaining, { n: 12, unit: "requests", at: "2026-11-14T14:58:00" });
  assert.equal(a.used, 38);
  assert.equal(allowancePct(a), 76);
  assert.equal(a.resetsAt, new Date(NOW + 3600e3).toISOString());
});

test("Google's per-day HTTP 429: the provider is full until midnight Pacific; Gemini's terms per model follow the most-used model", () => {
  const G = { chain_name: "gemini", models: { "gemini-3.6-flash": { requests_per_day: 250 }, "gemini-flash-lite-latest": { requests_per_day: 1000 } }, reset: "midnight Pacific", verified: true };
  const limits = { "gemini/gemini-3.6-flash": { source: "429 body", status: 429, last_seen: "2026-11-14T14:00:00", quota: { quotaId: "GenerateRequestsPerDayPerProjectPerModel-FreeTier", quotaValue: "250" } } };
  const a = allowanceOf("gemini", G, limits, L(300, 0, 0, { "gemini/gemini-flash-lite-latest": 280, "gemini/gemini-3.6-flash": 20 }), NOW);
  assert.deepEqual(a.lines, ["1,000 requests/day"]);
  assert.equal(a.providerFull, true);
  assert.equal(allowancePct(a), 100);
  assert.equal(a.remaining?.n, 0);
  assert.equal(a.resetsAt, new Date(nextMidnightIn("America/Los_Angeles", Date.parse("2026-11-14T14:00:00"))).toISOString());
});

test("no terms yet: no limit, no bar share, the reset unknown; the small helpers", () => {
  const a = allowanceOf("api.z.ai", null, {}, L(1200, 9_000_000), NOW, { chain: "zai" });
  assert.equal(a.chain, "zai");
  assert.equal(a.limit, null);
  assert.equal(allowancePct(a), null);
  assert.equal(a.verified, false);
  assert.equal(a.resetNote, "reset not known");
  assert.deepEqual(publishedLines(null), []);
  assert.equal(resetSeconds("2m59.5s", NOW), 179.5);
  assert.equal(resetSeconds("250ms", NOW), 0.25);
  assert.equal(resetSeconds("1h2m", NOW), 3720);
  assert.equal(resetSeconds(String(NOW + 5000), NOW), 5);
  assert.equal(nextReset("rolling 24 h", NOW), null);
  assert.equal(nextReset("1st of the month", NOW), Date.UTC(2026, 11, 1));
  assert.match(resetWords("2026-11-14T21:00:00Z", NOW), /^resets \d\d:\d\d · in 6 h$/);
});

test("a per-model limit is measured on its own model once the ledger has per-model use", () => {
  const T = { chain_name: "groq", model: "openai/gpt-oss-120b", published: { tokens_per_day: 200000 }, reset: "midnight UTC", verified: true };
  const whole = allowanceOf("api.groq.com", T, {}, L(400, 260_000), NOW);
  assert.equal(whole.used, 260_000);
  assert.equal(whole.model, "");
  const per = allowanceOf("api.groq.com", T, {}, { ...L(400, 260_000), modelUse: { "api.groq.com/openai/gpt-oss-120b": { calls: 150, tokens: 90_000 }, "api.groq.com/llama-3.3": { calls: 250, tokens: 170_000 } } }, NOW);
  assert.equal(per.used, 90_000);
  assert.equal(per.model, "openai/gpt-oss-120b");
  assert.equal(allowancePct(per), 45);
});

test("a plan counted in requests a month: this month's calls against it", () => {
  const F = { chain_name: "freeai", published: { requests_per_minute: 60, tokens_per_day: null, requests_per_month: 1000 }, reset: "1st of the month", verified: true };
  const a = allowanceOf("api.free.ai", F, {}, { ...L(4, 900), callsMonth: 250 }, NOW);
  assert.deepEqual(a.lines, ["60 requests/min", "1,000 requests/month"]);
  assert.equal(a.window, "this month");
  assert.equal(a.used, 250);
  assert.equal(allowancePct(a), 25);
  assert.equal(a.resetsAt, new Date(Date.UTC(2026, 11, 1)).toISOString());
});
