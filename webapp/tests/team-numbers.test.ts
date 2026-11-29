import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error TS5097 -- run by Node's own type stripping
import { staleLine, teamNumbersFresh } from "../lib/team-numbers.ts";

test("team numbers are shown only while under two days old", () => {
  const now = Date.parse("2026-11-16T21:30:00");
  assert.equal(teamNumbersFresh("2026-11-04T21:35:28", now), false);
  assert.equal(teamNumbersFresh("2026-11-15T07:00:00", now), true);
  assert.equal(teamNumbersFresh("2026-11-14T21:29:00", now), false);
  assert.equal(teamNumbersFresh(undefined, now), false);
  assert.equal(teamNumbersFresh("not a date", now), false);
  assert.equal(staleLine("2026-11-04T21:35:28"), "Not shown: over 2 days old (written 11-04 21:35).");
  assert.equal(staleLine(undefined), "Not shown: over 2 days old.");
});
