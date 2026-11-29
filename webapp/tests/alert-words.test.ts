import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-ignore TS5097
import { boardBack, openBoardAlert, resolveBoard, resolveCondition, resolvedLine } from "../lib/alert-words.ts";
// @ts-expect-error TS5097
import { BOARD_WORDS } from "../lib/ext-board-words.ts";
// @ts-expect-error TS5097
import { alertHref } from "../lib/alert-links.ts";

const at = (h: number, m = 0) => new Date(2026, 10, 18, h, m).getTime();
const iso = (t: number) => new Date(t).toISOString();
const down = (t: number) => ({ type: "board", title: BOARD_WORDS.downTitle, at: iso(t) }) as { type: string; title: string; at: string; resolved?: { at: string; downMin: number | null } };

test("board alerts: the engine's board_back gives the length; a probe after a failed one too; else only when", () => {
  const a = [down(at(3, 58)), { type: "board", title: BOARD_WORDS.okTitle, at: iso(at(4, 10)) }, { type: "stuck", title: "x", at: iso(at(3, 0)) }] as ReturnType<typeof down>[];
  assert.equal(resolveBoard(a, at(4, 10), { downSeconds: 720 }), 1);
  assert.deepEqual(a[0].resolved, { at: iso(at(4, 10)), downMin: 12 });
  assert.equal(a[1].resolved, undefined, "the all-clear itself is not resolved");
  assert.equal(a[2].resolved, undefined, "other kinds untouched");
  assert.equal(resolveBoard(a, at(5, 0)), 0, "resolved once");
  // the dashboard's probe: a failure after the alert, then an answer -> the length up to now
  const b = [down(at(14, 53))];
  resolveBoard(b, at(15, 20), { failedAt: at(15, 10) });
  assert.equal(b[0].resolved?.downMin, 27);
  // first answer seen with no failure after the alert (an old alert, or the probe came late): when, not how long
  const c = [down(at(3, 58))];
  resolveBoard(c, at(16, 0), { failedAt: null });
  assert.equal(c[0].resolved?.downMin, null);
  // older than a day: left alone
  const d = [down(at(3, 58) - 2 * 86400e3)];
  assert.equal(resolveBoard(d, at(16, 0)), 0);
});

test("the resolved line", () => {
  assert.match(resolvedLine({ at: iso(at(14, 5)), downMin: 12 }), /^Answered again by 14:05, down about 12 minutes$/);
  assert.match(resolvedLine({ at: iso(at(14, 5)), downMin: 1 }), /down about 1 minute$/);
  assert.match(resolvedLine({ at: iso(at(16, 0)), downMin: 720 }), /down about 12 hours$/);
  assert.equal(resolvedLine({ at: iso(at(16, 0)), downMin: null }), "Answered again by 16:00");
});

test("condition alerts (stopped, stuck, models) of one bot turn grey once over; the length only when seen still there", () => {
  const a = [
    { bot: "lead-gen", type: "stuck", title: "May be stuck", at: iso(at(10)) },
    { bot: "scout", type: "stuck", title: "May be stuck", at: iso(at(10)) },
    { bot: "lead-gen", type: "models", title: "Models keep failing", at: iso(at(10)) },
  ] as (ReturnType<typeof down> & { bot: string })[];
  assert.equal(resolveCondition(a, "lead-gen", "stuck", at(10, 30), true), 1);
  assert.deepEqual(a[0].resolved, { at: iso(at(10, 30)), downMin: 30 });
  assert.equal(a[1].resolved, undefined, "another bot's stays open");
  assert.equal(a[2].resolved, undefined, "another kind stays open");
  resolveCondition(a, "lead-gen", "models", at(11), false);
  assert.deepEqual(a.at(2)?.resolved, { at: iso(at(11)), downMin: null }, "first seen over after a restart: when, not how long");
});

test("board_back: the new shape gives the length in minutes and plain words; the old shape still reads", () => {
  assert.deepEqual(boardBack({ ts: "x", kind: "board_back", store: "leads", status: "200", since: "2026-11-20T10:02:00", minutes: "12", why: "HTTP 502" }), {
    downSeconds: 720,
    body: "The Leads board answered again (HTTP 200) after about 12 minutes down; the last failure was HTTP 502.",
  });
  assert.equal(boardBack({ store: "tasks", minutes: "1", why: "ReadTimeout" }).body, "The task board answered again after about 1 minute down; the last failure was ReadTimeout.");
  assert.equal(boardBack({ store: "leads", minutes: "180" }).body, "The Leads board answered again after about 3 hours down.");
  assert.deepEqual(boardBack({ kind: "board_back", why: "probe answered", down_seconds: "300" }), { downSeconds: 300, body: "probe answered" });
  assert.deepEqual(boardBack({ kind: "board_back", msg: "back" }), { downSeconds: null, body: "back" });
});

test("a task alert opens the task's own address only where the board has task pages; else the member's card", () => {
  const own = "http://127.0.0.1:3000/boards/tasks#t1";
  assert.equal(alertHref({ type: "task", bot: "scout", href: own }), BOARD_WORDS.taskLink ? own : "/work-plan#scout");
  assert.equal(alertHref({ type: "task", bot: "scout", href: "/work-plan#scout" }), "/work-plan#scout");
  assert.equal(alertHref({ type: "task", bot: "scout", href: "peek-task:abc" }), "/work-plan#scout");
});

test("the pinned board alert: the newest of the last day while it is open; the all-clear by the install's words takes it down", () => {
  const now = at(12);
  const ok = (title: string) => ({ type: "board", title, at: iso(at(11)) });
  assert.equal(openBoardAlert([down(at(10))], now)?.title, BOARD_WORDS.downTitle);
  assert.equal(openBoardAlert([ok(BOARD_WORDS.okTitle), down(at(10))], now), undefined, "the install's own all-clear");
  // the starter's stub words: its all-clear is told apart the same way
  assert.equal(openBoardAlert([ok("The board answers again"), down(at(10))], now, "The board answers again"), undefined);
  assert.ok(openBoardAlert([ok("The board answers again"), down(at(10))], now, "Productive Peek answers again"), "another install's all-clear is not this one's");
  assert.equal(openBoardAlert([{ ...down(at(10)), resolved: { at: iso(at(11)), downMin: 60 } }], now), undefined, "resolved");
  assert.equal(openBoardAlert([down(at(10) - 25 * 3600e3)], now), undefined, "older than a day");
});

