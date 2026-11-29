import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { filterWords, hoursWords, jobMatches, NO_REASON, pastBoard, reasonWords, windowDays } from "../lib/past-board.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const NOW = new Date(2026, 10, 24, 20, 0, 0).getTime();
const job = (status: string, ended: string | null, closedReason = "", activeMin: number | null = 10) => ({ status, ended, closedReason, activeMin });

test("the engine's reasons in the owner's words", () => {
  assert.equal(reasonWords("no progress 6 h"), "no progress for 6 hours");
  assert.equal(reasonWords("no write 2 h"), "no write for 2 hours");
  assert.equal(reasonWords("no write 1 h"), "no write for 1 hour");
  assert.equal(reasonWords("row blocked today"), "row blocked today");
  assert.equal(reasonWords(""), NO_REASON);
  assert.equal(reasonWords("  "), "not recorded");
  assert.equal(reasonWords("rested"), "closed when the member rested");
  assert.equal(reasonWords("role guard"), "outside the member's role");
  assert.equal(reasonWords("domain cap"), "site's daily limit reached");
  assert.equal(reasonWords("the bot: Duplicate task already exists on the board; closing plan."), "the member gave up");
  assert.equal(reasonWords("something new"), "something new", "an unknown reason is kept as written");
});

test("counts are the data's own: done, stuck, the stuck share rounded down, active minutes over the timed jobs", () => {
  const jobs = [
    ...Array.from({ length: 18 }, () => job("stuck", "2026-11-24T10:00:00", "no progress 6 h", 30)),
    ...Array.from({ length: 7 }, () => job("done", "2026-11-24T11:00:00", "", null)),
    job("stuck", "2026-11-22T09:00:00", "row blocked today", 5),
    job("stuck", "2026-11-18T09:00:00", "no write 2 h"), // 6 days back: in the week
    job("stuck", "2026-11-17T09:00:00", "no write 2 h"), // 7 days back: out
    job("open", "2026-11-24T12:00:00"), // neither done nor stuck: not counted
    job("stuck", null),
  ];
  const b = pastBoard(jobs, NOW);
  assert.deepEqual([b.today.done, b.today.stuck, b.today.stuckPct], [7, 18, 72], "18 of 25 is 72% stuck");
  assert.deepEqual([b.today.activeMin, b.today.timed], [540, 18], "the 7 untimed jobs add nothing");
  assert.deepEqual(b.today.reasons, [{ reason: "no progress for 6 hours", n: 18 }]);
  assert.deepEqual([b.week.done, b.week.stuck, b.week.stuckPct], [7, 20, 74], "20 of 27 is 74.07%, read 74");
  assert.deepEqual(b.week.reasons, [{ reason: "no progress for 6 hours", n: 18 }, { reason: "no write for 2 hours", n: 1 }, { reason: "row blocked today", n: 1 }]);
  assert.equal(pastBoard([job("done", "2026-11-24T10:00:00"), job("stuck", "2026-11-24T10:00:00"), job("stuck", "2026-11-24T10:00:00")], NOW).today.stuckPct, 66, "66.7 is never shown as 67");
  assert.equal(pastBoard([], NOW).today.stuckPct, null);
  assert.equal([...windowDays("week", NOW)].join(), "2026-11-24,2026-11-23,2026-11-22,2026-11-21,2026-11-20,2026-11-19,2026-11-18");
});

test("the top three reasons, most first, ties by name, 'not recorded' counted too", () => {
  const jobs = ["a", "b", "b", "c", "c", "", "", "", "d"].map((r) => job("stuck", "2026-11-24T10:00:00", r));
  assert.deepEqual(pastBoard(jobs, NOW).today.reasons, [{ reason: "not recorded", n: 3 }, { reason: "b", n: 2 }, { reason: "c", n: 2 }]);
});

test("each number filters the list by window, outcome and reason", () => {
  const today = job("stuck", "2026-11-24T10:00:00", "no progress 6 h");
  const old = job("stuck", "2026-11-10T10:00:00", "no progress 6 h");
  const done = job("done", "2026-11-24T10:00:00");
  const f = { when: "today", outcome: "stuck", reason: "no progress for 6 hours" } as const;
  assert.deepEqual([today, old, done].map((j) => jobMatches(j, f, NOW)), [true, false, false]);
  assert.deepEqual([today, old, done].map((j) => jobMatches(j, { when: "week", outcome: "", reason: "" }, NOW)), [true, false, true]);
  assert.deepEqual([today, old, done].map((j) => jobMatches(j, { when: "", outcome: "done", reason: "" }, NOW)), [false, false, true]);
  assert.equal(filterWords(f), "stuck · today · no progress for 6 hours");
  assert.equal(filterWords({ when: "", outcome: "", reason: "" }), "");
  assert.equal(hoursWords(545.9), "9 h 5 min");
});

test("the route counts on the server; the page draws from it, never from the whole list", () => {
  assert.match(read("app/api/work-plan/route.ts"), /\.\.\.pastBoard\(jobs, Date\.now\(\)\)/);
  assert.match(read("app/past-tab.tsx"), /usePoll<Board>\("work-plan\?part=past-board", 60000\)/);
  const view = read("app/past-board-view.tsx");
  assert.match(view, /width: `\$\{\(w\.done \* 100\) \/ all\}%`/);
});
