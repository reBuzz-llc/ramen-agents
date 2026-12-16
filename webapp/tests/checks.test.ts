import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error TS5097
import { engineMarkers, kindOf, reasonLabel, restartMarkers, weekIndex } from "../lib/checks.ts";

test("robots is closed, not fence; held and failed are their own; a closed site apart; the rest refused", () => {
  assert.equal(kindOf("allowed"), "allowed");
  assert.equal(kindOf("rejected: that site asks bots not to read it; it stays closed today: take another source"), "closed");
  assert.equal(kindOf("rejected: robots.txt disallows /"), "closed");
  assert.equal(kindOf("held: the packages page shows old prices: republish X"), "held");
  assert.equal(kindOf("failed: 'Pine Ridge' already has a draft; it is done unless the Validator asks for a fix"), "failed");
  assert.equal(kindOf("rejected: data.city.example shows us a captcha or no text, so the whole site is closed today"), "closed");
  assert.equal(kindOf("rejected: you searched that today; the answer did not change"), "refused");
  assert.equal(kindOf("rejected: a personal mailbox is never the business's address"), "fence");
});

test("reasons in plain words; a Validator rule by its code; an unknown one tidied", () => {
  assert.equal(reasonLabel("failed: 'Pine Ridge' already has a draft; it is done unless the Validator asks for a fix"), "Tried a row that's already drafted");
  assert.equal(reasonLabel("rejected: you searched that today; the answer did not change. Open a result"), "Searched the same thing again");
  assert.equal(reasonLabel("rejected: that was refused or done already today; it stays blocked until tomorrow"), "Tried again what was refused or done today");
  assert.equal(reasonLabel("rejected: Validator rules: OWN: the Outreach Writer only fills the Draft email"), "Broke the Validator's rule OWN");
  assert.equal(reasonLabel("failed: 'Shop 12' already has Location"), "Filled a cell that's already filled");
  assert.equal(reasonLabel("rejected: That is the note you already have as 'x'"), "Wrote a note that already exists");
  assert.equal(reasonLabel("rejected: 'x' is already in the report"), "Reported something already in the report");
  assert.equal(reasonLabel("rejected: something new about 'Shop 12' happened 3 times; more"), "Something new about '…' happened N times");
});

test("markers: the engine's commits for every bot, each bot's last restart for that bot", () => {
  const e = engineMarkers("2026-11-09T17:24:29+00:00|0a1b2c3|rows show their source\nnot a line\n");
  assert.deepEqual(e, [{ at: "2026-11-09T17:24:29", by: "engine", bots: ["*"], kind: "engine", what: "0a1b2c3 rows show their source" }]);
  const r = restartMarkers({ fleet: [{ slug: "the-ceo", name: "The CEO", started: "2026-11-09T14:32:41" }, { slug: "x", started: "" }] });
  assert.deepEqual(r, [{ at: "2026-11-09T14:32:41", by: "restart", bots: ["the-ceo"], kind: "restart", what: "The CEO restarted" }]);
  assert.deepEqual(restartMarkers(null), []);
});

test("a time's week of the four, newest first", () => {
  const now = Date.parse("2026-11-09T12:00:00Z");
  assert.equal(weekIndex("2026-11-05T10:00:00Z", now), 0);
  assert.equal(weekIndex("2026-11-01T10:00:00Z", now), 1);
  assert.equal(weekIndex("2026-09-01T10:00:00Z", now), -1);
  assert.equal(weekIndex("2026-11-10T10:00:00Z", now), -1);
});

test("the verdict line: this week against last, agents under target, the worst above it", async () => {
  // @ts-expect-error TS5097
  const { deltaOf, rateOf, verdictOf } = await import("../lib/checks.ts");
  assert.equal(rateOf({ allowed: 80, refused: 20 }), 20);
  assert.equal(rateOf({ allowed: 0, refused: 0 }), null);
  assert.deepEqual(deltaOf({ allowed: 70, refused: 30 }, { allowed: 80, refused: 20 }), { arrow: "↑", points: 10 });
  assert.equal(deltaOf({ allowed: 1, refused: 0 }, { allowed: 0, refused: 0 }), null);
  const v = verdictOf([
    { name: "A", week: { allowed: 90, refused: 10 }, prevWeek: { allowed: 80, refused: 20 } },
    { name: "B", week: { allowed: 50, refused: 50 }, prevWeek: { allowed: 60, refused: 40 } },
    { name: "C", week: { allowed: 0, refused: 0 }, prevWeek: { allowed: 0, refused: 0 } },
  ]);
  assert.equal(v.text, "The Team refused 30% of its actions this week (same as last week); 1 of 2 agents under the 20% target.");
  assert.deepEqual(v.worst, { name: "B", rate: 50 });
  assert.equal(verdictOf([]).text, "No actions in the last seven days.");
});

test("the engine's \"Done already\" wording reads like the old", () => {
  assert.equal(reasonLabel("rejected: Done already today: you searched 'pizza riverside'. The answer has not changed. Next: open a result. It stays blocked until tomorrow."), "Searched the same thing again");
  assert.equal(reasonLabel("rejected: Done already this episode: you searched 'pizza' in other words. Next: note what you found."), "Searched the same thing again");
  assert.equal(reasonLabel("rejected: Done already: the note 'Springfield pizzerias' exists. Next: add to it."), "Wrote a note that already exists");
  assert.equal(reasonLabel("rejected: Done already: you posted that in the room. Next: wait for a reply."), "Posted the same thing in the room again");
  assert.equal(reasonLabel("rejected: Done already today: you changed your goal; one change a day."), "Changed its goal twice in a day");
  assert.equal(reasonLabel("rejected: Done already: something new the engine says."), "Tried again what was refused or done today");
});

test("plain labels with nothing cut mid-quote; the sort says which; too few today is not judged; restart bursts are one line", async () => {
  // @ts-expect-error TS5097
  const { reasonLabel, sortRows, verdictOf, batchMarkers, LOW_DAY } = await import("../lib/checks.ts");
  assert.equal(reasonLabel("failed: NotionError: the team portal answered HTTP 402"), "The old board's error: Peek did not take the write");
  assert.equal(reasonLabel("failed: NotionError: a person set that cell: Draft email; leave it as it is"), "A person had set that cell, so the bot left it");
  assert.equal(reasonLabel("rejected: design_reason: 3-6 lines -- who the site is for"), "The page's design notes were too short or too long (3 to 6 lines)");
  assert.equal(reasonLabel("rejected: plan is not one of your actions; pick another"), "Tried to make a plan; its job has no plans");
  assert.equal(reasonLabel("rejected: your list item 'Basic Site' is a new offer with no record yet"), "Named an offer that has no record yet");
  assert.match(reasonLabel("rejected: the Leads board and the Validator's flags are not on the web: what you need"), /Leads board on the web/);
  assert.match(reasonLabel("rejected: trades break ties; the Enricher works its list"), /Lead Gen's job/);
  const long = reasonLabel("rejected: something entirely new happened with a very long explanation about 'a quoted thing that goes on and on' and more words after it");
  assert.ok(long.length <= 72 && !/'[^']*$/.test(long.replace(/'…'/g, "")), long);
  const c = (allowed: number, refused: number) => ({ allowed, refused });
  const rows = [
    { name: "Lead Gen", week: c(750, 250), today: c(70, 124), prevWeek: c(1, 0) },
    { name: "Writer", week: c(600, 300), today: c(200, 90), prevWeek: c(1, 0) },
    { name: "Scout", week: c(0, 1), today: c(0, 1), prevWeek: c(0, 0) },
  ];
  const s = sortRows(rows);
  assert.equal(s.by, "today");
  assert.match(s.why, /Lead Gen is at 64% today against 25% for the week/);
  assert.deepEqual(s.judged.map((r: { name: string }) => r.name), ["Lead Gen", "Writer"]);
  assert.deepEqual(s.few.map((r: { name: string }) => r.name), ["Scout"]);
  assert.equal(sortRows([rows[1]]).by, "week");
  assert.equal(verdictOf(rows).worst?.name, "Writer", "Scout's one refusal is not the worst");
  assert.equal(LOW_DAY, 30);
  const r = (at: string, slug: string) => ({ at, by: "restart", bots: [slug], kind: "restart" as const, what: `${slug} restarted` });
  const out = batchMarkers([r("2026-11-18T15:29:01", "a"), r("2026-11-18T15:29:02", "b"), r("2026-11-18T15:28:40", "c"), { at: "2026-11-18T14:00:00", by: "engine", bots: ["*"], kind: "engine" as const, what: "abc fix" }, r("2026-11-18T09:00:00", "a")], 3);
  assert.deepEqual(out.map((m: { what: string }) => m.what), ["15:28-15:29 all 3 restarted", "abc fix", "a restarted"]);
});
