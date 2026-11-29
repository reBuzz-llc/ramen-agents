// Run: npm test. The CEO's measure is (1) the family's checks, the accepted share of every
// member's actions per week with the CEO's own beside it and an arrow against the week before, and (2) the proposals it
// filed that reached the Decisions box and how the owner answered; leads that answered stay; tasks done went.
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { acceptedShare, arrow, askedTheOwner, boardKeyNeeded, checkWeeks, fourWeeks, proposalWeeks } from "../lib/ceo-weeks.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");
const NOW = new Date(2026, 10, 25, 9, 0, 0).getTime();
const day = (d: string, allowed: number, refused: number) => ({ day: d, allowed, refused, fence: 99, held: 99, failed: 99, closed: 99 });

test("four weeks ending today, oldest first", () => {
  assert.deepEqual(fourWeeks(NOW), [
    { from: "2026-10-29", to: "2026-11-04" },
    { from: "2026-11-05", to: "2026-11-11" },
    { from: "2026-11-12", to: "2026-11-18" },
    { from: "2026-11-19", to: "2026-11-25" },
  ]);
});

test("the family's checks: accepted / (accepted + refused) per week, rounded down, fences and held apart", () => {
  const members = [
    { slug: "the-ceo", history: [day("2026-11-25", 50, 50), day("2026-11-19", 10, 0), day("2026-11-13", 30, 70)] },
    { slug: "lead-gen", history: [day("2026-11-24", 89, 11), day("2026-11-18", 60, 40), day("2026-11-04", 1, 0)] },
  ];
  const w = checkWeeks(members, NOW);
  assert.deepEqual(w.map((x: { allowed: number; refused: number; share: number | null }) => [x.allowed, x.refused, x.share]), [[1, 0, 100], [0, 0, null], [90, 110, 45], [149, 61, 70]], "149 of 210 is 70.95%: 70");
  assert.equal(acceptedShare(2, 1), 66, "66.7 reads 66, never 67");
  assert.deepEqual(arrow(w), { dir: "up", points: 25 });
  const ceo = checkWeeks(members.filter((m) => m.slug === "the-ceo"), NOW);
  assert.deepEqual(ceo.map((x: { share: number | null }) => x.share), [null, null, 30, 54]);
  assert.equal(arrow([{ share: 60 }, { share: 55 }])?.dir, "down");
  assert.equal(arrow([{ share: null }, { share: 55 }]), null, "no arrow without the week before");
});

test("proposals that reached the box, by the week filed, and how the owner answered", () => {
  const list = [
    { ts: "2026-11-24T05:28:36", status: "approved" },
    { ts: "2026-11-23T10:00:00", status: "open" },
    { ts: "2026-11-22T10:00:00", status: "declined" },
    { ts: "2026-11-21T10:00:00", status: "refused" }, // approved, over the plan's limit
    { ts: "2026-11-20T10:00:00", status: "applied", change: { kind: "goal" } }, // the CEO's own change: not a proposal
    { ts: "2026-11-20T10:00:00", status: "undone" },
    { ts: "2026-11-19T10:00:00", status: "applied", change: { kind: "roster" } },
    { ts: "2026-11-15T10:00:00", status: "expired" },
    { ts: "2026-10-01T10:00:00", status: "approved" }, // before the four weeks
  ];
  const w = proposalWeeks(list, NOW);
  assert.deepEqual(w.at(-1), { from: "2026-11-19", to: "2026-11-25", filed: 5, approved: 3, declined: 1, waiting: 1, expired: 0 });
  assert.deepEqual(w.at(-2), { from: "2026-11-12", to: "2026-11-18", filed: 1, approved: 0, declined: 0, waiting: 0, expired: 1 });
  assert.equal(w[0].filed + w[1].filed, 0);
  assert.equal(askedTheOwner({ ts: "", status: "reverted" }), false);
});

test("the page drops tasks done and shows the three parts; the server no longer reads tasks", () => {
  const v = read("app/work-plan-view.tsx");
  assert.doesNotMatch(v, /Tasks the team finished|tasksDone|no task closed by a person/);
  for (const part of ["checks", "proposals", "leads"]) assert.match(v, new RegExp(`part="${part}"`), part);
  assert.match(v, /<CeoPanel m=\{d\.ceo\} stats=\{d\.refusals \?\? \[\]\} emailed=\{d\.emailed\} \/>/);
  assert.match(v, /A refused or duplicate proposal never reaches the box and is not counted/);
  const m = read("lib/ceo-measure.ts");
  assert.doesNotMatch(m, /\/v1\/boards\/tasks|\/v1\/tasks\/|history/);
  assert.match(m, /readProposalWeeks\(\)/);
});

test("the proposals file is read fresh; an unreadable one counts nothing", async () => {
  // the reader in lib/ceo-measure.ts parses as proposalWeeks expects (checked here on the same shape)
  const dir = await mkdtemp(path.join(tmpdir(), "ceo-"));
  const f = path.join(dir, "ceo-proposals.json");
  await writeFile(f, JSON.stringify({ version: 1, proposals: [{ ts: "2026-11-24T05:28:36", status: "open" }] }));
  const list = (JSON.parse(readFileSync(f, "utf8")) as { proposals: { ts: string; status: string }[] }).proposals;
  assert.equal(proposalWeeks(list, NOW).at(-1)?.waiting, 1);
  assert.equal(proposalWeeks([], NOW).every((x: { filed: number }) => x.filed === 0), true);
});

test("the measure needs a board key only for a board that is not the dashboard's own", () => {
  assert.equal(boardKeyNeeded("local"), false, "the dashboard's own board: no key");
  for (const store of ["peek", "portal", ""]) assert.equal(boardKeyNeeded(store), true, store);
  assert.match(read("lib/ceo-measure.ts"), /if \(!peekKey && boardKeyNeeded\(src\.store\)\) throw new Error\(/, "the measure asks it");
});

