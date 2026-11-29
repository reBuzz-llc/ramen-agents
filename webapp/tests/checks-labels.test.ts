import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { againLabel, reasonLabel } from "../lib/checks.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("a site page's design refusal has a label of its own, apart from the design notes' length", () => {
  assert.equal(reasonLabel("rejected: design: the palette (hex), the 2 fonts, the section order, the headline style and what leads -- for this business"), "Wrote a page without its design plan (palette, fonts, section order)");
  assert.equal(reasonLabel("rejected: design_reason: 3-6 lines (yours had 2)"), "The page's design notes were too short or too long (3 to 6 lines)");
});

test("a question waiting on the member is said as what the member was refused for", () => {
  assert.equal(reasonLabel('rejected: The CEO is waiting for your answer (5 actions since you read it): "For KR1: Please fill all missing contact cells"'), "Kept working before answering the CEO's question");
  assert.equal(reasonLabel('rejected: Owner is waiting for your answer (4 actions since you read it): "the focused site still seem incomplete."'), "Kept working before answering the owner's question");
});

test("a generic 'refused or done already' says what was repeated, by the refused action", () => {
  const today = "rejected: that was refused or done already today; it stays blocked until tomorrow. Do something different.";
  const episode = "rejected: that action is blocked for this episode (repeated too often, or refused earlier)";
  assert.equal(reasonLabel(today, "read_lead"), "Read the same lead again");
  assert.equal(reasonLabel(episode, "read_lead"), "Read the same lead again", "the two wordings of the same block count together");
  assert.equal(reasonLabel(today, "update_task"), "Updated the same task again");
  assert.equal(reasonLabel(today, "message"), "Sent the same message again");
  assert.equal(reasonLabel(today, "search"), "Searched the same thing again", "the same label as the engine's own search wording");
  assert.equal(reasonLabel(episode, "site"), "Tried the same site page again");
  assert.equal(reasonLabel(today, "draft_email"), "Tried the same draft email again", "an action with no wording of its own");
  assert.equal(reasonLabel(today), "Tried again what was refused or done today", "no action known: the old label");
  assert.equal(againLabel(""), "Tried again what was refused or done today");
  // a specific verdict keeps its own label whatever the action
  assert.equal(reasonLabel("rejected: Done already: you posted that in the room. Next: wait.", "message"), "Posted the same thing in the room again");
});

test("the route groups refusals by action too, without changing a day's totals", () => {
  const wp = read("lib/work-plan.ts");
  assert.match(wp, /CASE WHEN verdict = 'allowed' THEN '' ELSE action_type END AS t, COUNT\(\*\) AS n FROM actions WHERE ts >= \$\{sq\(fromHistory\)\} GROUP BY 1, 2, 3/);
  assert.match(wp, /const key = reasonLabel\(v, String\(r\.t \?\? ""\)\);/);
  assert.match(wp, /reasonLabel\(String\(c\.v \?\? ""\), String\(c\.t \?\? ""\)\) === reason/, "the examples under a reason are of that action");
});

test("'The CEO this week' says what the CEO answers for", () => {
  assert.match(read("app/work-plan-view.tsx"), /What the CEO answers for: the Team&apos;s checks getting greener, the proposals it sends you and how you answer them, and leads that answered the human team/);
});
