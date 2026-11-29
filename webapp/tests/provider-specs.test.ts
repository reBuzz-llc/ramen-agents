import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error TS5097
import { laneOf, median, specsOf } from "../lib/provider-specs.ts";

const ARENA = [{ slug: "gemini", model: "gemini-3.6-flash", textRank: 22 }, { slug: "groq", model: "openai/gpt-oss-120b", textRank: 64 }];
const LANES = { bulk: { "api.groq.com/openai/gpt-oss-120b": 157 }, quality: { "openrouter.ai/nvidia/nemotron:free": 29 } };

test("what the terms' specs say, with the Arena rank, the lane and our 7 days; a dash wherever it is not known", () => {
  const s = specsOf({
    terms: { model: "openai/gpt-oss-120b", verified: true, specs: { context_window: 131072, max_output: 32768, thinking: true, json_mode: true, tool_calls: true, may_train_on_prompts: false } },
    planLines: ["30 requests/min", "1,000 requests/day"], model: "x", host: "api.groq.com", slug: "groq", arena: ARENA, lanes: LANES,
    ours7: { ok: 380, fail: 10, empty: 6, refused: 4, lat: [2100, 2300, 2600] },
  });
  assert.deepEqual(s, {
    plan: "30 requests/min · 1,000 requests/day", planVerified: true, model: "openai/gpt-oss-120b", context: "131k context · 33k out",
    arena: "Arena #64 text", lane: "bulk lane", fit: "JSON mode · tool calls · thinking model: needs a larger max_tokens",
    ours7: "95% answered · median 2.3 s · 10 empty or refused · of 400 calls", ours7Span: "7 days", training: { mayTrain: false, url: "" },
  });
  const none = specsOf({ terms: null, planLines: [], model: "", host: "api.z.ai", slug: "zai", arena: ARENA, lanes: {} });
  assert.deepEqual(none, { plan: "—", planVerified: false, model: "—", context: "—", arena: "Arena —", lane: "", fit: "JSON mode — · tool calls — · thinking —", ours7: "—", ours7Span: "7 days", training: null });
  assert.equal(specsOf({ terms: null, planLines: [], model: "", host: "h", slug: "x", arena: [], lanes: {}, ours7Hours: 5 }).ours7Span, "5 h");
});

test("a model's own specs win over the host's; the model name without its note; a $ budget joins the plan", () => {
  const g = specsOf({
    terms: { model: "gemini-3.6-flash (fallback gemini-flash-lite-latest)", specs: { may_train_on_prompts: true, data_policy_url: "https://provider.example/terms", context_window: 1_000_000 }, models: { "gemini-3.6-flash": { specs: { context_window: 1_048_576, thinking: true } } } },
    planLines: [], model: "", host: "gemini", slug: "gemini", arena: ARENA, lanes: {},
  });
  assert.equal(g.model, "gemini-3.6-flash");
  assert.equal(g.context, "1M context");
  assert.equal(g.arena, "Arena #22 text");
  assert.deepEqual(g.training, { mayTrain: true, url: "https://provider.example/terms" });
  assert.match(g.fit, /thinking model/);
  assert.equal(specsOf({ terms: { specs: { budget_usd_month: 1 } }, planLines: [], model: "m", host: "speka.me", slug: "speka", arena: [], lanes: {} }).plan, "$1 a month");
  assert.equal(laneOf(LANES, "openrouter.ai", "nvidia/nemotron:free"), "quality");
  const two = specsOf({ terms: { model: "m" }, planLines: [], model: "", host: "h", slug: "x", arena: [], lanes: { bulk: { "h/m": 1 }, quality: { "h/m": 2 } } });
  assert.equal(two.lane, "bulk and quality lanes");
  assert.equal(median([5, 1, 3]), 3);
  assert.equal(median([]), null);
});
