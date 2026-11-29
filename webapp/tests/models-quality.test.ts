import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error TS5097
import { judgeText, lanesToday, parseModelsQuality, pct, realModel } from "../lib/models-quality.ts";

test("the Validator's per-model file: nulls kept as not logged, junk rows dropped", () => {
  const q = parseModelsQuality({
    at: "2026-11-12T22:00:00", days: 7, since: "2026-11-05T22:00:00", data_from: "2026-11-12",
    models: [
      { model: "gemini/gemini-3.6-flash", lane: "quality", provider: "gemini", members: { "outreach-writer": 40, "the-ceo": 12, x: "y" }, written: 52, refused: 6, refused_share: 0.115, judge_yes: 30, judge_no: 10, second_opinion_disagree: 3, redo_rate: 0.08 },
      { model: "groq/openai/gpt-oss-120b", lane: "bulk", provider: "groq", members: {}, written: 300, refused: 60, refused_share: 0.2, judge_yes: null, judge_no: null, second_opinion_disagree: null, redo_rate: null },
      { lane: "bulk" },
    ],
  });
  assert.equal(q!.models.length, 2);
  const [g, b] = q!.models;
  assert.deepEqual(g.members, { "outreach-writer": 40, "the-ceo": 12 });
  assert.deepEqual([pct(g.refusedShare), judgeText(g), pct(g.redoRate)], ["12%", "30 / 10 (75% yes)", "8%"]);
  assert.deepEqual([pct(b.redoRate), judgeText(b), b.disagree], ["–", "–", null]);
  assert.equal(parseModelsQuality(null), null);
});

test("today's lanes from the ledger: quality first, most calls first", () => {
  assert.deepEqual(lanesToday({ lanes: { bulk: { "groq/x": 90, "zai/y": 200 }, quality: { "gemini/z": 40, "speka/w": 0 } } }),
    [{ lane: "quality", model: "gemini/z", calls: 40 }, { lane: "bulk", model: "zai/y", calls: 200 }, { lane: "bulk", model: "groq/x", calls: 90 }]);
  assert.deepEqual(lanesToday({}), []);
});

const row = (model: string, lane: string, written: number, refused: number, o: Record<string, unknown> = {}) => ({
  model, lane, provider: "z", members: {}, written, refused, refused_share: written + refused ? Math.round((refused / (written + refused)) * 1000) / 1000 : null,
  judge_yes: null, judge_no: null, second_opinion_disagree: null, redo_rate: null, ...o,
});
const NOTE_A = " (urgency 122.77: 2723 left, lost in 22.18 h, our day cap)";
const NOTE_B = " (urgency 0.0: 0.0 left, lost in 6.43 h, learned limit)";

test("merge: the router's note comes off and rows merge by model and lane", () => {
  const q = parseModelsQuality({ models: [
    row(`z/glm${NOTE_A}`, "bulk", 3, 6, { members: { a: 2, b: 1 } }),
    row(`z/glm${NOTE_B}`, "bulk", 1, 0, { members: { b: 4 } }),
    row(`z/glm${NOTE_B}`, "quality", 5, 5),
    row("g/flash", "bulk", 9, 1),
  ] });
  assert.deepEqual(q!.models.map((m: { model: string; lane: string; written: number }) => [m.lane, m.model, m.written]), [["bulk", "g/flash", 9], ["bulk", "z/glm", 4], ["quality", "z/glm", 5]]);
  const glm = q!.models[1];
  assert.equal(glm.refused, 6);
  assert.deepEqual(glm.members, { a: 2, b: 5 });
  assert.equal(glm.refusedShare, 0.6, "refused / (written + refused), never an average of shares");
  assert.equal(realModel(`z/glm${NOTE_A}`), "z/glm");
  assert.equal(realModel("openrouter.ai/nvidia/nemotron:free"), "openrouter.ai/nvidia/nemotron:free");
});

test("merge: judge counts and the redo rate stay null when no row has them, and add up when some do", () => {
  const empty = parseModelsQuality({ models: [row(`z/m${NOTE_A}`, "bulk", 2, 0), row(`z/m${NOTE_B}`, "bulk", 2, 0)] })!.models[0];
  assert.deepEqual([empty.judgeYes, empty.judgeNo, empty.disagree, empty.redoRate], [null, null, null, null]);
  const some = parseModelsQuality({ models: [
    row(`z/m${NOTE_A}`, "bulk", 30, 0, { judge_yes: 4, judge_no: 1, second_opinion_disagree: 2, redo_rate: 0.1 }),
    row(`z/m${NOTE_B}`, "bulk", 10, 0, { judge_yes: 1, redo_rate: 0.5 }),
    row(`z/m (urgency 1.0: x)`, "bulk", 60, 0),
  ] })!.models[0];
  assert.deepEqual([some.judgeYes, some.judgeNo, some.disagree], [5, 1, 2]);
  assert.ok(Math.abs((some.redoRate as number) - 0.2) < 1e-9, "weighted by written, over the rows that have a rate");
});

test("merge: a file without notes passes through unchanged, in its own order", () => {
  const rows = [row("q/one", "quality", 1, 0, { refused_share: 0.115 }), row("b/two", "bulk", 5, 5), row("b/three", "bulk", 50, 0)];
  const q = parseModelsQuality({ models: rows })!;
  assert.deepEqual(q.models.map((m: { model: string }) => m.model), ["q/one", "b/two", "b/three"]);
  assert.equal(q.models[0].refusedShare, 0.115, "the file's own share stays");
});

test("merge: the same data reads the same before and after the writer's fix", () => {
  const before = parseModelsQuality({ models: [row(`b/m${NOTE_A}`, "bulk", 3, 6), row(`b/m${NOTE_B}`, "bulk", 1, 0), row(`a/n${NOTE_A}`, "bulk", 9, 1), row(`q/k${NOTE_B}`, "quality", 2, 2)] })!;
  const after = parseModelsQuality({ models: [row("a/n", "bulk", 9, 1), row("b/m", "bulk", 4, 6), row("q/k", "quality", 2, 2)] })!;
  assert.deepEqual(before.models, after.models);
});
