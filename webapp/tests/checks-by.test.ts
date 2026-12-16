import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { addMonths, barLabel, bucketKeys, bucketOf, byOf, HOURS_READ, LOW_BY, MIN_BARS, mondayOf, searchWithBy, spanOf, windowsOf } from "../lib/time-bars.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const at = (y: number, mo: number, d: number, h = 12, mi = 0) => new Date(y, mo - 1, d, h, mi).getTime();

test("the hour windows run across midnight, newest on the right", () => {
  const now = at(2026, 11, 25, 2, 30);
  const keys = bucketKeys("hour", now);
  assert.equal(keys.length, HOURS_READ);
  assert.equal(keys.at(-1), "2026-11-25T02", "the current hour last");
  assert.equal(keys[0], "2026-11-23T03", "48 hours back");
  const i = keys.indexOf("2026-11-25T00");
  assert.equal(keys[i - 1], "2026-11-24T23", "midnight follows 23:00 of the day before");
  const w = windowsOf("hour", keys);
  assert.equal(w.head, "2026-11-25T02");
  assert.deepEqual([w.window.length, w.window[0], w.window.at(-1)], [24, "2026-11-24T03", "2026-11-25T02"], "the last 24 hours, this one included");
  assert.deepEqual([w.prev.length, w.prev[0], w.prev.at(-1)], [24, "2026-11-23T03", "2026-11-24T02"], "the 24 hours before");
  assert.equal(bucketOf("hour", "2026-11-24T23:59:59"), "2026-11-24T23");
  // the hour under each midnight and every sixth hour, the date on the bottom line at midnight
  assert.deepEqual(barLabel("hour", "2026-11-25T00"), { top: "00", under: "11/25", divider: true, name: "11-25 00:00-01:00" });
  assert.equal(barLabel("hour", "2026-11-24T23").top, "");
  assert.equal(barLabel("hour", "2026-11-24T23").name, "11-24 23:00-00:00");
  assert.equal(barLabel("hour", "2026-11-24T18").top, "18");
  assert.equal(barLabel("hour", "2026-11-25T02", true).top, "02", "the current hour shows its hour");
  assert.match(barLabel("hour", "2026-11-25T02", true).name, /this hour, so far/);
  assert.equal(MIN_BARS.hour, 12);
});

test("a week runs Monday to Sunday, across a month's end", () => {
  assert.equal(mondayOf("2026-11-23"), "2026-11-23");
  assert.equal(mondayOf("2026-11-29"), "2026-11-23", "Sunday ends the week");
  assert.equal(mondayOf("2026-12-02"), "2026-11-30", "a week across November's end is the week of 11-30");
  assert.equal(mondayOf("2027-01-01"), "2026-12-28", "and across a year's");
  const keys = bucketKeys("week", at(2026, 12, 2));
  assert.deepEqual(keys.slice(-3), ["2026-11-16", "2026-11-23", "2026-11-30"]);
  const rows = [
    { k: "2026-11-29", v: "", t: "", n: 5 },
    { k: "2026-11-30", v: "", t: "", n: 7 },
    { k: "2026-12-01", v: "rejected: the lead has no email", t: "lead", n: 2 },
  ];
  const s = spanOf("x", "week", at(2026, 12, 2), rows, [], "2026-10-01T09:00:00");
  const by = Object.fromEntries(s.buckets.map((d: { day: string; allowed: number; refused: number }) => [d.day, [d.allowed, d.refused]]));
  assert.deepEqual(by["2026-11-23"], [5, 0], "Sunday 11-29 stays in the week of 11-23");
  assert.deepEqual(by["2026-11-30"], [7, 2], "Monday 11-30 and Tuesday 12-01 are one week");
  assert.deepEqual(barLabel("week", "2026-11-30"), { top: "30", under: "", divider: false, name: "Week of 11-30 to 12-06" });
  assert.deepEqual(barLabel("week", "2026-12-07"), { top: "7", under: "Dec", divider: true, name: "Week of 12-07 to 12-13" }, "a month's first week names it");
});

test("the current week and month are partial, marked so, and say since when a member is newer than the row", () => {
  const now = at(2026, 11, 25); // a Wednesday
  const rows = [
    { k: "2026-11-24", v: "", t: "", n: 40 },
    { k: "2026-11-17", v: "", t: "", n: 300 },
  ];
  const w = spanOf("x", "week", now, rows, [], "2026-09-28T23:18:13");
  assert.equal(w.buckets.at(-1)?.day, "2026-11-23", "this week, so far");
  assert.equal(w.head.allowed, 40);
  assert.equal(w.window.allowed, 40);
  assert.equal(w.prev.allowed, 300, "the week before");
  assert.match(barLabel("week", "2026-11-23", true).name, /this week, so far/);
  assert.equal(w.buckets[0].day, "2026-09-28", "from the member's first week");
  assert.deepEqual([w.buckets.length, w.trimmed, w.first], [9, true, "2026-09-28"], "nine weeks: the row says since 09/28");
  assert.ok((w.buckets.at(-1)?.allowed ?? 0) < LOW_BY.week, "a week just begun can sit under the week's low line");

  const monthRows = [
    { k: "2026-11", v: "", t: "", n: 900 },
    { k: "2026-10", v: "", t: "", n: 2000 },
    { k: "2026-09", v: "", t: "", n: 10 },
  ];
  const m = spanOf("x", "month", now, monthRows, [], "2026-09-28T23:18:13");
  assert.deepEqual(m.buckets.map((d: { day: string }) => d.day), ["2026-09", "2026-10", "2026-11"], "three months today, the current one last");
  assert.deepEqual([m.window.allowed, m.prev.allowed], [900, 2000], "this month so far, and the month before");
  assert.equal(barLabel("month", "2026-11", true).name, "November 2026 (so far)");
  assert.deepEqual(barLabel("month", "2027-01"), { top: "Jan", under: "2027", divider: true, name: "January 2027" });
  assert.equal(addMonths("2026-01", -2), "2025-11");

  // a member older than the read is not trimmed; hours read 48 back
  const h = spanOf("x", "hour", at(2026, 11, 25, 13), [], [], "2026-09-28T23:18:13");
  assert.deepEqual([h.buckets.length, h.trimmed], [48, false]);
  const fresh = spanOf("x", "hour", at(2026, 11, 25, 13), [], [], "2026-11-25T09:10:00");
  assert.deepEqual([fresh.buckets.length, fresh.buckets[0].day, fresh.trimmed], [5, "2026-11-25T09", true], "a member started this morning");
});

test("counted as the day view counts: fence, held, failed and closed apart; the reasons only the window's", () => {
  const now = at(2026, 11, 25, 13, 20);
  const rows = [
    { k: "2026-11-25T13", v: "", t: "", n: 20 },
    // a site that asks bots not to read it is closed, not fence; the fence row below keeps the fence count at 3
    { k: "2026-11-25T13", v: "rejected: that site asks bots not to read it; it stays closed today", t: "read_page", n: 3 },
    { k: "2026-11-25T13", v: "rejected: a personal mailbox is never the business's address", t: "update_lead", n: 3 },
    { k: "2026-11-25T13", v: "held: waiting for the owner", t: "publish_package", n: 2 },
    { k: "2026-11-25T13", v: "failed: the row is already drafted", t: "update_lead", n: 1 },
    { k: "2026-11-25T12", v: "rejected: captcha or no text on the page", t: "read_page", n: 4 },
    { k: "2026-11-25T12", v: "rejected: the lead has no email", t: "lead", n: 5 },
    { k: "2026-11-24T10", v: "rejected: an old reason out of the window", t: "lead", n: 9 },
  ];
  const s = spanOf("x", "hour", now, rows, [], "2026-09-28T23:18:13");
  assert.deepEqual(s.head, { day: "2026-11-25T13", allowed: 20, refused: 0, fence: 3, held: 2, failed: 1, closed: 3 });
  const twelve = s.buckets.find((d: { day: string }) => d.day === "2026-11-25T12");
  assert.deepEqual([twelve?.closed, twelve?.refused], [4, 5]);
  assert.equal(s.window.refused, 5, "11-24 10:00 is older than the last 24 hours");
  assert.equal(s.prev.refused, 9, "it counts in the 24 hours before");
  const kinds = s.reasons.map((r: { kind: string }) => r.kind);
  assert.ok(!kinds.includes("fence") && !kinds.includes("allowed"), "never fence or accepted among the reasons");
  assert.ok(!s.reasons.some((r: { n: number }) => r.n === 9), "the reasons cover the window only");
});

test("the switch keeps its state in the address and round-trips", () => {
  for (const by of ["hour", "week", "month"] as const) {
    const q = searchWithBy("", by);
    assert.equal(q, `?by=${by}`);
    assert.equal(byOf(new URLSearchParams(q)), by);
  }
  assert.equal(searchWithBy("?by=hour", "day"), "", "Days is the plain address");
  assert.equal(byOf(new URLSearchParams("")), "day", "no param is Days");
  assert.equal(byOf(new URLSearchParams("?by=year")), "day", "anything else is Days");
  assert.equal(searchWithBy("?x=1&by=week", "month"), "?x=1&by=month", "the page's other params are kept");

  const v = read("app/work-plan-view.tsx");
  assert.match(v, /const by = byOf\(new URLSearchParams\(params\?\.toString\(\) \?\? ""\)\);/);
  assert.match(v, /router\.push\(`\$\{path\}\$\{searchWithBy\(params\?\.toString\(\) \?\? "", next\)\}`, \{ scroll: false \}\)/, "a switch is a step Back undoes");
  assert.match(v, /\{by === "day" \? <RefusalPanel \{\.\.\.panel\} \/> : <SpanPanel key=\{by\} span=\{by\} panel=\{panel\} \/>\}/, "Days polls nothing more");
  assert.match(v, /usePoll<\{ spans\?: RefusalSpan\[\] \}>\(`work-plan\?part=checks-\$\{span\}`/);
  assert.match(v, /aria-pressed=\{by === o\.by\}/);
  const r = read("app/api/work-plan/route.ts");
  assert.match(r, /\/\^checks-\(hour\|week\|month\)\$\/\.exec\(part \?\? ""\)/);
  assert.match(r, /refusalSpans\(bots, span\)/);
  const wp = read("lib/work-plan.ts");
  assert.match(wp, /SELECT substr\(ts,1,\$\{len\}\) AS k, CASE WHEN verdict = 'allowed' THEN '' ELSE substr\(verdict,1,200\) END AS v/, "one grouped read, the day view's columns");
});
