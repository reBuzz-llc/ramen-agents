import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error TS5097
import { allowanceOf, allowancePct, estimateCaption, estimateHeader, estimateOf } from "../lib/provider-allowance.ts";
// @ts-expect-error TS5097
import { confirmBasis, markedStatus } from "../lib/key-mark-status.ts";

const NOW = Date.parse("2026-11-14T15:00:00Z");
const TODAY = "2026-11-14";
const LEDGER = { callsToday: 500, tokensToday: 90_000, tokensMonth: 0, modelCalls: {} };
const ZAI = { chain_name: "zai", published: {}, ours: { calls_per_day: 3000 } };
const open = allowanceOf("api.z.ai", ZAI, {}, LEDGER, NOW, { chain: "zai" });
const COUNTS = { calls: 500, tokens: 90_000 };
const day = (ok: number, refused = 0, host = "api.z.ai") => ({ outcomes: { [`${host}/glm`]: { ok, fail: 7, empty: 0, refused, lat: [] } } });
const DAYS = { "2026-11-10": day(100), "2026-11-11": day(900), "2026-11-12": day(400), "2026-11-13": day(250), [TODAY]: day(450) };
const must = <T,>(x: T | null): T => {
  assert.ok(x);
  return x;
};
const view = () => readFileSync(new URL("../app/settings/providers/key-overview-view.tsx", import.meta.url), "utf8");
const actions = () => readFileSync(new URL("../app/settings/providers/key-row-actions.tsx", import.meta.url), "utf8");

test("learned limit in calls: the count, its date, today against it, and the provider's limit stays empty", () => {
  const e = must(estimateOf(open, { learned: { calls_per_day: 1000, from: ["2026-11-12"], set_at: "2026-11-13T10:00:00" } }, DAYS, TODAY, COUNTS));
  assert.equal(e.kind, "learned");
  assert.equal(e.label, "learned limit 1,000 requests/day");
  assert.equal(e.basis, "learned Nov 13, when the provider refused a call");
  assert.equal(e.today, "500 requests today");
  assert.equal(e.pct, 50);
  assert.equal(open.limit, null);
  assert.equal(allowancePct(open), null, "an estimate never becomes the provider's share");
});

test("learned limit in tokens is measured in tokens", () => {
  const e = must(estimateOf(open, { learned: { tokens_per_day: 180_000, set_at: "2026-11-13T00:06:21" } }, DAYS, TODAY, COUNTS));
  assert.deepEqual([e.label, e.unit, e.used, e.pct, e.today], ["learned limit 180,000 tokens/day", "tokens", 90_000, 50, "90,000 tokens today"]);
});

test("a learned number the provider answered far past is not shown as its limit", () => {
  const gemini = { learned: { calls_per_day: 42, set_at: "2026-11-13T14:23:04" } };
  assert.equal(must(estimateOf(open, gemini, DAYS, TODAY, COUNTS)).kind, "best day", "900 answered in a day against 42 learned");
  const near = { learned: { calls_per_day: 500, set_at: "2026-11-13T14:23:04" } };
  assert.equal(must(estimateOf(open, near, DAYS, TODAY, COUNTS)).kind, "learned", "a small overrun at the limit keeps it");
  const tokens = { learned: { tokens_per_day: 1000, set_at: "2026-11-13T00:00:00" } };
  assert.equal(must(estimateOf(open, tokens, DAYS, TODAY, COUNTS)).kind, "best day", "today's tokens are far past it");
});

test("best day: the most answered with no day-limit refusal, against today's answered calls", () => {
  const e = must(estimateOf(open, {}, DAYS, TODAY, COUNTS));
  assert.equal(e.kind, "best day");
  assert.equal(e.label, "most answered in one day with no day-limit refusal: 900");
  assert.equal(e.basis, "Nov 11, last 30 days");
  assert.equal(e.today, "450 answered today");
  assert.equal(e.pct, 50);
});

test("best day leaves out today, a refused day, a day-limit day, another provider and anything over 30 days old", () => {
  assert.equal(must(estimateOf(open, {}, { ...DAYS, [TODAY]: day(5000) }, TODAY, COUNTS)).value, 900, "today");
  assert.equal(must(estimateOf(open, {}, { ...DAYS, "2026-11-11": day(900, 1) }, TODAY, COUNTS)).value, 400, "a refused call");
  assert.equal(must(estimateOf(open, { seen: [{ date: "2026-11-11", period: "day" }] }, DAYS, TODAY, COUNTS)).value, 400, "a day limit");
  assert.equal(must(estimateOf(open, { seen: [{ date: "2026-11-11", period: "month" }] }, DAYS, TODAY, COUNTS)).value, 400, "a month limit");
  assert.equal(must(estimateOf(open, { seen: [{ date: "2026-11-11", period: "minute" }] }, DAYS, TODAY, COUNTS)).value, 900, "a per-minute 429 is not a day limit");
  assert.equal(must(estimateOf(open, {}, { ...DAYS, "2026-11-09": day(9000, 0, "api.mistral.ai") }, TODAY, COUNTS)).value, 900, "another host");
  assert.equal(must(estimateOf(open, {}, { ...DAYS, "2026-10-15": day(8000) }, TODAY, COUNTS)).value, 8000, "30 days ago is inside");
  assert.equal(must(estimateOf(open, {}, { ...DAYS, "2026-10-13": day(8000) }, TODAY, COUNTS)).value, 900, "31 days ago");
});

test("a full refusal list cannot vouch for days older than what it still holds", () => {
  const seen = Array.from({ length: 20 }, () => ({ date: "2026-11-12", period: "day" }));
  assert.equal(estimateOf(open, { seen }, { ...DAYS, "2026-11-13": day(250), "2026-11-12": day(300) }, TODAY, COUNTS), null, "only one day is known clean");
  const kept = seen.map(() => ({ date: "2026-11-09", period: "day" }));
  const e = must(estimateOf(open, { seen: kept }, { ...DAYS, "2026-11-08": day(9000) }, TODAY, COUNTS));
  assert.equal(e.value, 900, "the day before the oldest kept refusal is unknown");
});

test("no estimate under 3 days of data, or where a limit is published", () => {
  assert.equal(estimateOf(open, {}, { "2026-11-12": day(10), "2026-11-13": day(20), [TODAY]: day(30) }, TODAY, COUNTS), null);
  assert.equal(estimateOf(open, { learned: { calls_per_day: 42 } }, { "2026-11-13": day(20) }, TODAY, COUNTS), null);
  assert.equal(estimateOf(open, { seen: [{ date: "2026-11-11", period: "day" }] }, { "2026-11-10": day(1), "2026-11-11": day(2), "2026-11-12": day(3) }, TODAY, COUNTS), null, "two clean days");
  const published = allowanceOf("api.groq.com", { published: { requests_per_day: 1000 } }, {}, LEDGER, NOW);
  assert.equal(estimateOf(published, { learned: { calls_per_day: 42 } }, DAYS, TODAY, COUNTS), null);
});

test("the words: always 'estimate', our cap a separate number, past it in plain words", () => {
  const e = must(estimateOf(open, {}, DAYS, TODAY, COUNTS));
  assert.equal(e.ourCap, "3,000 calls/day");
  assert.equal(estimateHeader(e), "estimate 50%");
  assert.equal(estimateCaption(e), "estimate 50% of best day · our cap 3,000 calls/day");
  const past = { ...e, pct: 130 };
  assert.equal(estimateHeader(past), "past our estimate");
  assert.equal(estimateCaption({ ...past, kind: "learned", ourCap: null }), "past our estimate of learned limit");
});

test("the page: hatched and outlined, says it is ours, and 'provider says full' still comes first", () => {
  const v = view();
  assert.match(v, /const HATCH = \{ backgroundImage: "repeating-linear-gradient\(135deg/);
  assert.match(v, /share of our estimate, not the provider's limit/);
  assert.match(v, /Estimate \(ours, not the provider&apos;s\):/);
  assert.match(v, /a\.providerFull \? "provider says full" : est \? estimateHeader\(est\)/);
  assert.match(v, /const est = !a\.providerFull && a\.estimate \? a\.estimate : null/);
  assert.match(v, /`Our cap: \$\{a\.estimate\.ourCap\}`/);
});

test("a provider marked unusable or declined does not read Ready; its key test is the second line", () => {
  assert.deepEqual(markedStatus("ready", "unusable"), { label: "Unusable", second: "key answers a test" });
  assert.deepEqual(markedStatus("ready", "rejected"), { label: "Declined", second: "key answers a test" });
  assert.deepEqual(markedStatus("on file", "unusable"), { label: "Unusable", second: "key not tested" });
  assert.deepEqual(markedStatus("no key", "unusable"), { label: "Unusable", second: "no key on this Mac" }, "857");
  for (const [state, verdict] of [["ready", "usable"], ["ready", null], ["ready", undefined], ["not working", "unusable"], ["limited", "rejected"], ["paused", "unusable"]]) assert.equal(markedStatus(state as string, verdict), null);
  const v = view();
  assert.match(v, /working = rows\.filter\(\(r\) => r\.available === "ready" && !isMarked\(r\)\)/);
  assert.match(v, /label: "Ready", value: working\.length \+ onFile\.length/);
});

test("the input boxes: the confirm shows the whole name, the reason is two full-width lines and is shown in full", () => {
  assert.equal(confirmBasis("groq"), "calc(16ch + 1.25rem)");
  assert.equal(confirmBasis("a-very-long-provider-name"), "calc(27ch + 1.25rem)");
  const a = actions();
  assert.match(a, /style=\{\{ flexBasis: confirmBasis\(name\) \}\}/);
  assert.match(a, /<textarea\s+className="block min-h-16 w-full[^"]*"\s+rows=\{2\}/);
  assert.match(a, /className="w-full whitespace-pre-wrap text-muted \[overflow-wrap:anywhere\]" data-mark-note/);
  assert.ok(!/className="h-7 /.test(a), "no 28 px box is left");
  assert.ok(!/Marked \{mark\.verdict\} /.test(a), "a rejected mark reads declined");
  const finds = readFileSync(new URL("../app/settings/providers/finds-view.tsx", import.meta.url), "utf8");
  assert.match(finds, /const field = "[^"]*text-base sm:text-sm/, "16 px on a phone, so iOS does not zoom in");
  assert.match(finds, /Model to ask<\/label>\s+<div className="mt-1 flex flex-col gap-2 sm:flex-row">/, "the model box takes the full width on a phone");
});
