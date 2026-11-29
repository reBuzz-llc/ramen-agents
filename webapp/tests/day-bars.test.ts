import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { barsThatFit, BAR_GAP, BAR_W, MIN_BARS, shortDate, weekStarts } from "../lib/day-bars.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("the bars that fit at their own size, never squeezed thinner", () => {
  assert.deepEqual([BAR_W, BAR_GAP, MIN_BARS], [20, 6, 7]);
  // n bars take 20n + 6(n-1) px
  assert.equal(barsThatFit(176, 30), 7, "7 bars need 176 px");
  assert.equal(barsThatFit(201, 30), 7, "an 8th needs 202");
  assert.equal(barsThatFit(202, 30), 8);
  assert.equal(barsThatFit(326, 30), 12, "a phone's row");
  assert.equal(barsThatFit(480, 30), 18);
  assert.equal(barsThatFit(2000, 30), 30, "never more than the data holds");
  assert.equal(barsThatFit(100, 30), 7, "a narrow row still shows a week");
  assert.equal(barsThatFit(0, 30), 7);
  assert.equal(barsThatFit(400, 5), 5, "a member with fewer days shows what it has");
});

test("weeks start on Monday, with the date under it", () => {
  assert.equal(weekStarts("2026-11-23"), true);
  assert.equal(weekStarts("2026-11-24"), false);
  assert.equal(weekStarts("2026-11-30"), true);
  assert.equal(shortDate("2026-11-23"), "11/23");
});

test("the route sends 30 days once; the 7 days and the seven before them are as they were", () => {
  const wp = read("lib/work-plan.ts");
  assert.match(wp, /export const HISTORY_DAYS = 30;/);
  assert.match(wp, /const fromHistory = localIso\(Date\.now\(\) - \(HISTORY_DAYS - 1\) \* 86400e3\)\.slice\(0, 10\);/);
  // the previous week is exactly the seven days before this one, though the read now reaches 30 days back
  assert.match(wp, /const prevWeek = \[\.\.\.byDay\.values\(\)\]\.filter\(\(d\) => d\.day >= from14 && d\.day < from\)\.reduce\(addDay, emptyDay\("prev"\)\);/);
  assert.match(wp, /for \(let i = 6; i >= 0; i--\) \{\s*const d = localIso\(Date\.now\(\) - i \* 86400e3\)\.slice\(0, 10\);\s*days\.push/, "the 7 days the rates use");
  assert.match(wp, /if \(kind !== "allowed" && kind !== "fence" && day >= from\)/, "the reasons stay the week's");
});

test("the row measures its width, keeps its height meanwhile, and a tap says the day in words", () => {
  const v = read("app/work-plan-view.tsx");
  assert.match(v, /new ResizeObserver\(\(\[e\]\) => setWidth\(Math\.floor\(e\.contentRect\.width\)\)\)/);
  assert.match(v, /history\.slice\(-barsThatFit\(width, history\.length\)\)/, "newest on the right");
  assert.match(v, /style=\{\{ minHeight: BAR_H \+ 34 \}\}/);
  assert.match(v, /weekStart=\{i > 0 && weekStarts\(d\.day\)\}/);
  assert.match(v, /\$\{d\.allowed\} accepted, \$\{d\.refused\} refused/);
  assert.match(v, /sm:grid-cols-\[10rem_8rem_minmax\(11\.5rem,1fr\)_minmax\(0,22rem\)\]/);
});
