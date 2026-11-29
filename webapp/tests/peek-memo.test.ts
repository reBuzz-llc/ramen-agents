// Run: npm test. A page's small Peek reads are kept five minutes.
import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { forgetPeekMemo, PEEK_MEMO_MS, peekMemo } from "../lib/peek-memo.ts";

test("an answer is kept five minutes per key; a failed read is asked again; two at once share one read", async () => {
  forgetPeekMemo();
  let n = 0;
  const read = async () => ({ n: ++n });
  const t0 = Date.parse("2026-11-29T18:00:00Z");
  assert.deepEqual(await peekMemo("k", read, { now: t0 }), { n: 1 });
  assert.deepEqual(await peekMemo("k", read, { now: t0 + PEEK_MEMO_MS - 1 }), { n: 1 }, "kept");
  assert.deepEqual(await peekMemo("other", read, { now: t0 }), { n: 2 }, "per key");
  assert.deepEqual(await peekMemo("k", read, { now: t0 + PEEK_MEMO_MS }), { n: 3 }, "asked again after five minutes");
  let fails = 0;
  const down = async () => (fails++, null);
  assert.equal(await peekMemo("down", down, { now: t0 }), null);
  assert.equal(await peekMemo("down", down, { now: t0 + 1 }), null);
  assert.equal(fails, 2, "a null answer is never kept");
  let slow = 0;
  const once = () => new Promise<{ s: number }>((ok) => setTimeout(() => ok({ s: ++slow }), 5));
  const [a, b] = await Promise.all([peekMemo("slow", once, { now: t0 }), peekMemo("slow", once, { now: t0 })]);
  assert.deepEqual([a, b, slow], [{ s: 1 }, { s: 1 }, 1]);
});
