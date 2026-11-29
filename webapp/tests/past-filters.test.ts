import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { NO_QUERY, pastPage, pickers, triedWords } from "../lib/past-page.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const NOW = new Date(2026, 10, 24, 20, 0, 0).getTime();
const job = (slug: string, task: string, status: string, ended: string, closedReason = "") => ({ slug, name: slug.toUpperCase(), task, status, started: ended, ended, note: "", steps: [], activeMin: 5, closedBy: null, closedReason });

test("the pickers offer every member and every stuck reason, most first", () => {
  const p = pickers([job("b", "x", "stuck", "2026-11-24T10:00:00", "rested"), job("a", "y", "stuck", "2026-11-24T10:00:00", "rested"), job("a", "z", "stuck", "2026-11-24T10:00:00", ""), job("a", "w", "done", "2026-11-24T10:00:00")]);
  assert.deepEqual(p.members, [{ slug: "a", name: "A" }, { slug: "b", name: "B" }]);
  assert.deepEqual(p.reasons, [{ reason: "closed when the member rested", n: 2 }, { reason: "not recorded", n: 1 }]);
});

test("a fold over several days says since when; within a day it does not", () => {
  const jobs = [job("w", "update_lead", "stuck", "2026-11-17T10:00:00"), job("w", "update_lead", "done", "2026-11-02T10:00:00"), job("w", "update_lead", "stuck", "2026-10-29T10:00:00"), job("c", "pack", "stuck", "2026-11-24T12:00:00"), job("c", "pack", "stuck", "2026-11-24T09:00:00"), job("c", "once", "done", "2026-11-24T08:00:00")];
  const rows = pastPage(jobs, NO_QUERY, 0, NOW).rows;
  const by = (t: string) => rows.find((r: { task: string }) => r.task === t)!;
  assert.equal(triedWords(by("update_lead")), "tried 3 times since 10-29");
  assert.equal(triedWords(by("pack")), "tried 2 times");
  assert.equal(triedWords(by("once")), "");
});

test("the filters live in the address; the search answers after a pause; the scoreboard keeps member and words", () => {
  const t = read("app/past-tab.tsx");
  assert.match(t, /const query = queryOf\(new URLSearchParams\(params\?\.toString\(\) \?\? ""\)\);/);
  assert.match(t, /router\[how\]\(`\$\{path\}\$\{searchOf\(q\)\}`, \{ scroll: false \}\)/);
  assert.match(t, /how: "push" \| "replace" = "push"/, "a pick is a step Back undoes");
  assert.match(t, /window\.setTimeout\(\(\) => set\(\{ \.\.\.query, q: typed\.trim\(\) \}, "replace"\), 350\)/);
  assert.match(t, /const onBoard = \(f: PastFilter\) => set\(\{ \.\.\.query, \.\.\.f \}\);/);
  for (const label of ["Member", "Outcome", "Why stuck", "When", "Search tasks and notes"]) assert.match(t, new RegExp(`aria-label="${label}"`), label);
  assert.match(t, /<PastRows key=\{searchOf\(query\)\} query=\{query\}/);
  assert.match(read("app/api/work-plan/route.ts"), /return jsonResponse\(req, \{ \.\.\.pastBoard\(jobs, Date\.now\(\)\), \.\.\.pickers\(jobs\), family \}\);/);
});
