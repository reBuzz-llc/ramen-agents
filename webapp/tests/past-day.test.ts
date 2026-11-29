import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { dayLanes, dayOf, stepDay } from "../lib/past-day.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const job = (slug: string, started: string | null, ended: string | null, activeMin: number | null, status = "done", closedReason = "") => ({ slug, name: slug.toUpperCase(), task: `${slug} task`, status, started, ended, activeMin, closedReason });

test("a bar starts when the job started and is as long as it was active", () => {
  const d = dayLanes([job("ceo", "2026-11-24T13:13:00", "2026-11-24T15:00:00", 30, "stuck", "no write 2 h"), job("gen", "2026-11-24T09:00:00", "2026-11-24T09:45:00", 45), job("ceo", "2026-11-24T06:52:00", "2026-11-24T12:43:00", 202)], "2026-11-24");
  assert.deepEqual(d.lanes.map((l: { slug: string }) => l.slug), ["ceo", "gen"], "lanes by name");
  const ceo = d.lanes[0].bars;
  assert.deepEqual(ceo.map((b: { at: number; len: number }) => [b.at, b.len]), [[412, 202], [793, 30]], "by start, active minutes long");
  assert.equal(ceo[1].reason, "no write for 2 hours");
  assert.equal(d.jobs, 3);
});

test("a job across midnight is cut at the day's edges; one with no active time uses the clock, marked", () => {
  const d = dayLanes([job("a", "2026-11-23T23:30:00", "2026-11-24T00:40:00", 50), job("a", "2026-11-24T23:00:00", "2026-11-25T01:00:00", null), job("b", "2026-11-22T10:00:00", "2026-11-22T11:00:00", 60)], "2026-11-24");
  const [early, late] = d.lanes[0].bars;
  assert.deepEqual([early.at, early.len, early.wall], [0, 40, false], "50 active minutes, 40 of them on this day at most");
  assert.deepEqual([late.at, late.len, late.wall], [1380, 60, true], "the clock to midnight");
  assert.equal(d.lanes.length, 1, "another day's job is not drawn");
});

test("a job with no start is placed by its end; the day steps and defaults to today", () => {
  const d = dayLanes([job("a", null, "2026-11-24T10:00:00", 30)], "2026-11-24");
  assert.deepEqual([d.lanes[0].bars[0].at, d.lanes[0].bars[0].len], [570, 30]);
  assert.equal(stepDay("2026-11-01", -1), "2026-10-31");
  assert.equal(stepDay("2026-11-30", 1), "2026-12-01");
  assert.equal(dayOf("2026-11-20", 0), "2026-11-20");
  assert.equal(dayOf("bad", new Date(2026, 10, 24, 9).getTime()), "2026-11-24");
});

test("the timeline scrolls sideways on a phone with names kept in view; bars never take less than 3 px", () => {
  const v = read("app/past-day-view.tsx");
  assert.match(v, /className="overflow-x-auto">\s*<div className="min-w-\[46rem\]">/);
  assert.match(v, /sticky left-0/);
  assert.match(v, /width: `max\(3px, \$\{pct\(b\.len\)\}\)`/);
  assert.match(read("app/api/work-plan/route.ts"), /if \(part === "past-day"\) return jsonResponse\(req, dayLanes\(await pastJobs\(bots\), dayOf\(req\.nextUrl\.searchParams\.get\("day"\), Date\.now\(\)\)\)\);/);
});
