import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { ATTEMPTS_SENT, fold, matches, NO_QUERY, PAGE_SIZE, pastPage, queryOf, searchOf, tookWords } from "../lib/past-page.ts";
// @ts-expect-error TS5097 -- as above
import { pastBoard } from "../lib/past-board.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const NOW = new Date(2026, 10, 24, 20, 0, 0).getTime();
const job = (slug: string, task: string, status: string, ended: string, o: Partial<{ closedReason: string; activeMin: number | null; note: string; steps: { text: string; done: boolean }[] }> = {}) => ({
  slug, name: slug.toUpperCase(), task, status, started: ended.replace(/T(\d\d)/, (_, h: string) => `T${String(Math.max(0, Number(h) - 1)).padStart(2, "0")}`), ended,
  note: o.note ?? "", steps: o.steps ?? [], activeMin: o.activeMin === undefined ? 10 : o.activeMin, closedBy: "engine" as const, closedReason: o.closedReason ?? "",
});

test("the same task by the same member folds into one row at its newest attempt; another member's stays apart", () => {
  const jobs = [
    job("ceo", "Complete the daily pack", "stuck", "2026-11-24T13:15:00", { closedReason: "no write 2 h" }),
    job("gen", "Complete the daily pack", "done", "2026-11-24T12:00:00"),
    job("ceo", "complete the  daily pack.", "stuck", "2026-11-24T11:00:00"), // case, spacing and a closing stop: the same task
    job("ceo", "Something else", "done", "2026-11-24T10:00:00"),
    job("ceo", "Complete the daily pack", "done", "2026-11-23T10:00:00"),
  ];
  const f = fold(jobs);
  assert.deepEqual(f.map((g: { row: { slug: string; tries: number } }) => [g.row.slug, g.row.tries]), [["ceo", 3], ["gen", 1], ["ceo", 1]]);
  const page = pastPage(jobs, NO_QUERY, 0, NOW);
  assert.equal(page.total, 3);
  assert.equal(page.jobs, 5);
  const first = page.rows[0];
  assert.deepEqual(first.attempts.map((a: { status: string; ended: string | null }) => [a.status, (a.ended ?? "").slice(0, 10)]), [["stuck", "2026-11-24"], ["stuck", "2026-11-24"], ["done", "2026-11-23"]], "newest first");
  assert.equal(first.attempts[0].reason, "no write for 2 hours");
  assert.equal(first.attempts[2].reason, "", "a done attempt has no stuck reason");
});

test("a row carries its steps ticked and planned, and at most ten attempts", () => {
  const steps = [{ text: "a", done: true }, { text: "b", done: true }, { text: "c", done: false }];
  const many = Array.from({ length: 14 }, (_, i) => job("ceo", "Same", "stuck", `2026-11-${String(24 - i).padStart(2, "0")}T10:00:00`, { steps }));
  const row = pastPage(many, NO_QUERY, 0, NOW).rows[0];
  assert.equal(row.tries, 14);
  assert.equal(row.attempts.length, ATTEMPTS_SENT);
  assert.deepEqual([row.attempts[0].stepsDone, row.attempts[0].stepsAll], [2, 3]);
  assert.equal(tookWords(125), "2 h 5 min");
  assert.equal(tookWords(null), "—");
});

test("fifty rows a page, the next page from an offset", () => {
  const jobs = Array.from({ length: 120 }, (_, i) => job("ceo", `Task ${i}`, "done", `2026-11-24T${String(23 - Math.floor(i / 6)).padStart(2, "0")}:00:00`));
  assert.equal(PAGE_SIZE, 50);
  const p1 = pastPage(jobs, NO_QUERY, 0, NOW), p3 = pastPage(jobs, NO_QUERY, 100, NOW);
  assert.deepEqual([p1.rows.length, p1.total, p3.rows.length, p3.offset], [50, 120, 20, 100]);
  assert.equal(p3.rows[0].task, "Task 100");
  assert.equal(pastPage(jobs, NO_QUERY, -5, NOW).offset, 0);
});

test("with a window and no outcome, the list counts what the scoreboard counts", () => {
  const jobs = [job("a", "x", "done", "2026-11-24T10:00:00"), job("a", "y", "stuck", "2026-11-24T10:00:00"), job("a", "z", "open", "2026-11-24T10:00:00")];
  const q = { ...NO_QUERY, when: "today" as const };
  const board = pastBoard(jobs, NOW).today;
  assert.equal(pastPage(jobs, q, 0, NOW).jobs, board.done + board.stuck);
  assert.equal(matches(jobs[2], q, NOW), false);
  assert.equal(matches(jobs[2], NO_QUERY, NOW), true, "with no filter every job shows, as before");
});

test("filters by member and words in the task or the note, all words, any case", () => {
  const a = job("ceo", "Fill Contact role cells", "stuck", "2026-11-24T10:00:00", { note: "Peek refused the write" });
  const b = job("gen", "List new bakeries", "done", "2026-11-24T10:00:00");
  assert.deepEqual([a, b].map((j) => matches(j, { ...NO_QUERY, member: "ceo" }, NOW)), [true, false]);
  assert.deepEqual([a, b].map((j) => matches(j, { ...NO_QUERY, q: "contact PEEK" }, NOW)), [true, false]);
  assert.deepEqual([a, b].map((j) => matches(j, { ...NO_QUERY, q: "contact bakeries" }, NOW)), [false, false]);
});

test("the query reads from and writes to an address, dropping what it does not know", () => {
  const q = queryOf(new URLSearchParams("when=week&outcome=stuck&reason=row%20blocked%20today&member=the-ceo&q=daily%20pack&x=1"));
  assert.deepEqual(q, { when: "week", outcome: "stuck", reason: "row blocked today", member: "the-ceo", q: "daily pack" });
  assert.equal(searchOf(q), "?when=week&outcome=stuck&reason=row+blocked+today&member=the-ceo&q=daily+pack");
  assert.deepEqual(queryOf(new URLSearchParams("when=year&outcome=maybe&member=Bad Slug!")), NO_QUERY);
  assert.equal(searchOf(NO_QUERY), "");
});

test("the route pages on the server with the family's order; the page draws the world's portrait, head and shoulders", () => {
  const r = read("app/api/work-plan/route.ts");
  assert.match(r, /const family = board \? \[\.\.\.board\.cards\.map\(\(c\) => c\.slug\), \.\.\.board\.stopped\.map\(\(x\) => x\.slug\)\] : \[\];/, "the home page's order");
  const v = read("app/past-rows-view.tsx");
  assert.match(read("app/past-tab.tsx"), /if \(board\.data\?\.family\?\.length\) setFamily\(board\.data\.family\);/, "set during render, before any portrait draws");
  assert.match(v, /<Portrait slug=\{r\.slug\} size=\{PORTRAIT\} \/>/);
  assert.match(v, /height: Math\.round\(\(PORTRAIT \* 16\) \/ 26\)/, "the top 16 of the portrait's 26 rows");
  assert.doesNotMatch(read("app/work-plan-view.tsx"), /part=past"/, "the whole list is no longer loaded");
});
