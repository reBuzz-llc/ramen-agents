import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-ignore TS5097
import { restartLogMarkers, withoutLogged, restartMarkers } from "../lib/checks.ts";

const RESTARTS = [
  '{"slug": "the-ceo", "at": "2026-11-25T21:00:05+00:00", "killed": false}',
  '{"slug": "the-ceo", "at": "2026-11-25T23:10:00+00:00", "killed": true}',
  '{"slug": "scout", "at": "2026-11-25T22:00:30+00:00", "killed": false}',
  '{"slug": "old", "at": "2026-11-01T10:00:00+00:00", "killed": false}',
  "not json",
].join("\n");
const CONTROLS = [
  '{"who":"Owner","bot":"scout","action":"start","ts":"2026-11-25T21:59:40","ok":true}',
  '{"who":"Owner","bot":"lead-gen","action":"start","ts":"2026-11-25T22:30:00","ok":true}',
  '{"who":"Owner","bot":"lead-gen","action":"start","ts":"2026-11-25T22:31:00","ok":false}',
  '{"who":"Owner","bot":"scout","action":"stop","ts":"2026-11-25T20:00:00","ok":true}',
].join("\n");

test("every restart in the log is a mark, at its local time, with the member's name", () => {
  const m = restartLogMarkers(RESTARTS, "", { "the-ceo": "The CEO" }, "2026-11-11T00:00:00");
  assert.deepEqual(m.map((x) => [x.at, x.bots[0]]), [["2026-11-25T21:00:05", "the-ceo"], ["2026-11-25T23:10:00", "the-ceo"], ["2026-11-25T22:00:30", "scout"]]);
  assert.equal(m[0].what, "The CEO restarted");
  assert.ok(m.every((x) => x.kind === "restart"));
});

test("a forced stop says so in the tap text", () => {
  const m = restartLogMarkers(RESTARTS, "", {}, "2026-11-11T00:00:00");
  assert.match(m[1].what, /forced stop/);
  assert.doesNotMatch(m[0].what, /forced/);
});

test("the owner's start is one mark with the restart it caused; a failed start or a stop is none", () => {
  const m = restartLogMarkers(RESTARTS, CONTROLS, { scout: "Scout", "lead-gen": "Lead Gen" }, "2026-11-11T00:00:00");
  const scout = m.filter((x) => x.bots[0] === "scout");
  assert.equal(scout.length, 1);
  assert.equal(scout[0].what, "Scout started by the owner");
  const leadGen = m.filter((x) => x.bots[0] === "lead-gen");
  assert.deepEqual(leadGen.map((x) => [x.at, x.what]), [["2026-11-25T22:30:00", "Lead Gen started by the owner"]]);
});

test("lines older than the window are left out", () => {
  const m = restartLogMarkers(RESTARTS, CONTROLS, {}, "2026-11-11T00:00:00");
  assert.ok(!m.some((x) => x.bots[0] === "old"));
});

test("the tick report's last start is dropped when the log has it", () => {
  const logged = restartLogMarkers(RESTARTS, "", {}, "2026-11-11T00:00:00");
  const tick = restartMarkers({ fleet: [{ slug: "the-ceo", name: "The CEO", started: "2026-11-25T23:10:40" }, { slug: "example-member", name: "Example Member", started: "2026-11-25T08:00:00" }] });
  assert.deepEqual(withoutLogged(tick, logged).map((x) => x.bots[0]), ["example-member"]);
});
