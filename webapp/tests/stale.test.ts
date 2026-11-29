import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { staleWhile, type Slots } from "../lib/stale-cache.ts";
// @ts-expect-error TS5097 -- as above
import { asOfLine } from "../lib/as-of.ts";
// @ts-expect-error TS5097 -- as above
import { startWarm, WARM_DELAY_MS } from "../lib/warm-copies.ts";

const TTL = 10 * 60_000;
function gate<T>() {
  let open!: (v: T) => void, shut!: (e: Error) => void;
  const p = new Promise<T>((a, b) => { open = a; shut = b; });
  return { p, open, shut };
}
const tick = () => new Promise((r) => setTimeout(r, 0));
const world = () => {
  const clock = { t: 1_000_000 };
  const slots: Slots = new Map();
  let calls = 0;
  const read = (load: () => Promise<string>) => staleWhile("k", () => { calls++; return load(); }, { ttlMs: TTL, now: () => clock.t, slots });
  return { clock, read, calls: () => calls };
};

test("a first read with no copy waits for it", async () => {
  const w = world(), g = gate<string>();
  let done = false;
  const r = w.read(() => g.p).then((x: { data: string | null }) => { done = true; return x; });
  await tick();
  assert.equal(done, false);
  g.open("first");
  assert.equal((await r).data, "first");
});

test("a stale copy answers at once while the refresh runs behind it, and the next read has the new one", async () => {
  const w = world();
  await w.read(async () => "old");
  w.clock.t += TTL + 1;
  const g = gate<string>();
  const stale = await Promise.race([w.read(() => g.p), new Promise<null>((r) => setTimeout(() => r(null), 50))]);
  assert.ok(stale, "answered without waiting for the refresh");
  assert.equal(stale.data, "old");
  assert.deepEqual([stale.note.at, stale.note.refreshing, stale.note.failed], [1_000_000, true, ""]);
  g.open("new");
  await tick();
  const next = await w.read(async () => assert.fail("still fresh: no read"));
  assert.deepEqual([next.data, next.note.at, next.note.refreshing], ["new", w.clock.t, false]);
});

test("a fresh copy starts no read", async () => {
  const w = world();
  await w.read(async () => "a");
  w.clock.t += TTL - 1;
  await w.read(async () => "b");
  assert.equal(w.calls(), 1);
});

test("two opens at once start one refresh, with a copy or without", async () => {
  const first = world(), g1 = gate<string>();
  const a = first.read(() => g1.p), b = first.read(() => g1.p);
  await tick();
  assert.equal(first.calls(), 1);
  g1.open("x");
  assert.deepEqual([(await a).data, (await b).data], ["x", "x"]);
  first.clock.t += TTL + 1;
  const g2 = gate<string>();
  await Promise.all([first.read(() => g2.p), first.read(() => g2.p), first.read(() => g2.p)]);
  assert.equal(first.calls(), 2);
  g2.open("y");
  await tick();
});

test("a failed refresh keeps the old copy, says so, and does not hammer Peek", async () => {
  const w = world();
  await w.read(async () => "good");
  w.clock.t += TTL + 1;
  await w.read(async () => { throw new Error("Peek answered 500"); });
  await tick();
  const after = await w.read(async () => "not yet");
  assert.deepEqual([after.data, after.note.failed], ["good", "Peek answered 500"]);
  assert.equal(w.calls(), 2, "no second try within a minute");
  w.clock.t += 60_001;
  await w.read(async () => "back");
  await tick();
  const ok = await w.read(async () => assert.fail("fresh again"));
  assert.deepEqual([ok.data, ok.note.failed], ["back", ""]);
});

test("with no copy, a failure is said and the next open tries again, as it always did", async () => {
  const w = world();
  const r = await w.read(async () => { throw new Error("no key"); });
  assert.deepEqual([r.data, r.note.failed], [null, "no key"]);
  const next = await w.read(async () => "x");
  assert.equal(w.calls(), 2);
  assert.deepEqual([next.data, next.note.failed], ["x", ""]);
});

test("a warm read that fails at start is quiet, and the first open then reads as before", async () => {
  const flag = globalThis as { __warmStarted?: boolean };
  delete flag.__warmStarted;
  const w = world();
  const unhandled: unknown[] = [];
  const onBad = (e: unknown) => unhandled.push(e);
  process.on("unhandledRejection", onBad);
  assert.equal(startWarm({ env: "production", delayMs: 1, reads: [() => w.read(async () => { throw new Error("Peek is not answering"); })] }), true);
  await new Promise((r) => setTimeout(r, 25));
  process.off("unhandledRejection", onBad);
  delete flag.__warmStarted;
  assert.deepEqual(unhandled, [], "nothing thrown at the server");
  assert.equal(w.calls(), 1);
  const g = gate<string>();
  let done = false;
  const open = w.read(() => g.p).then((x: { data: string | null; note: { failed: string } }) => { done = true; return x; });
  await tick();
  assert.equal(w.calls(), 2, "the first open reads straight away, inside the minute");
  assert.equal(done, false, "and waits for it, as a first open always has");
  g.open("fresh");
  const got = await open;
  assert.deepEqual([got.data, got.note.failed], ["fresh", ""]);
});

test("the page says how old its data is", () => {
  const now = 10_000_000, n = (min: number, o = {}) => ({ at: now - min * 60_000, refreshing: false, failed: "", ...o });
  assert.equal(asOfLine([n(0)], now), "As of just now");
  assert.equal(asOfLine([n(12)], now), "As of 12 min ago");
  assert.equal(asOfLine([n(3), n(12)], now), "As of 12 min ago", "the oldest copy");
  assert.equal(asOfLine([n(130)], now), "As of 2 h ago");
  assert.equal(asOfLine([n(12, { refreshing: true })], now), "As of 12 min ago, refreshing now");
  assert.equal(asOfLine([n(12, { failed: "Peek answered 500" })], now), "As of 12 min ago. The last refresh failed, so this is the last good copy: Peek answered 500");
  assert.equal(asOfLine([undefined, null], now), "");
  assert.equal(asOfLine([{ at: 0, refreshing: false, failed: "x" }], now), "", "no copy: the page shows its own error");
  assert.equal(asOfLine([n(12)], 0), "");
});

test("the production server reads both copies once after it starts, and a dev server reads none", async () => {
  const flag = globalThis as { __warmStarted?: boolean };
  delete flag.__warmStarted;
  let calls = 0;
  const reads = [async () => { calls++; }, async () => { calls++; throw new Error("Peek is down"); }];
  assert.equal(startWarm({ env: "development", delayMs: 1, reads }), false);
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(calls, 0, "a dev server on a scratch copy reads nothing");
  assert.equal(startWarm({ env: "production", delayMs: 1, reads }), true);
  assert.equal(startWarm({ env: "production", delayMs: 1, reads }), false, "once per server");
  assert.equal(calls, 0, "never during start itself");
  await new Promise((r) => setTimeout(r, 25));
  assert.equal(calls, 2, "both read, and a failed one harms nothing");
  delete flag.__warmStarted;
  assert.match(readFileSync(new URL("../instrumentation.ts", import.meta.url), "utf8"), /startWarm\(\)/);
  assert.ok(WARM_DELAY_MS >= 10_000, "after the server has settled");
});

test("both caches go through it, and the board is read once when both refresh together", () => {
  const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
  assert.match(read("lib/lead-results.ts"), /staleWhile\("lead-results", readResults/);
  assert.match(read("lib/ceo-measure.ts"), /staleWhile\("ceo-measure", readMeasure/);
  assert.equal(read("app/work-plan-view.tsx").split("<AsOf notes=").length, 3);
});
