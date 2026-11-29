import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error TS5097
import { localDay, localIso } from "../lib/local-time.ts";

test("localIso: local time, seconds, no zone; localDay: the local date from a Date or milliseconds", () => {
  const t = new Date(2026, 10, 17, 9, 5, 3, 456);
  assert.equal(localIso(+t), "2026-11-17T09:05:03");
  assert.equal(localIso(+new Date(2026, 0, 2, 23, 59, 59)), "2026-01-02T23:59:59");
  assert.equal(localDay(t), "2026-11-17");
  assert.equal(localDay(+t), "2026-11-17");
  assert.equal(localDay(+new Date(2026, 11, 31, 23, 59)), "2026-12-31");
  // the copies it replaces: the field-by-field one and the offset trick give the same date
  const offsetTrick = (d: Date) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  for (const d of [t, new Date(2026, 2, 8, 0, 30), new Date(2026, 10, 1, 23, 30)]) assert.equal(localDay(d), offsetTrick(d));
  assert.match(localIso(), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/);
  assert.match(localDay(), /^\d{4}-\d{2}-\d{2}$/);
});
