import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error TS5097
import { hostLabel, memberModels, modelLine, modelName, monitorLine, cardModel, cardModelWords, useLine, windowDays } from "../lib/member-models.ts";
// @ts-expect-error TS5097
import { mergeDay, snapshot } from "../lib/usage-history.ts";
// @ts-expect-error TS5097
import { COUNT_STARTS } from "../lib/ext-about.ts";

const OLD = {
  "2026-11-08": { bots: { "Lead Gen": 1_000_000 } },
  "2026-11-12": { bots: { "Lead Gen": 500_000 }, callers: { "api.z.ai": { "Lead Gen": 300 }, "api.mistral.ai": { "Lead Gen": 40 } }, models: { "api.z.ai/glm-4.5-flash": 900, "api.z.ai/glm-4.6": 100, "api.mistral.ai/ministral-14b-latest": 200 } },
  "2026-11-13": { bots: { "Lead Gen": 1_600_000 }, callers: { "api.z.ai": { "Lead Gen": 343 }, "api.groq.com": { "Lead Gen": 17 }, gemini: { "The CEO": 9 } }, models: { "api.z.ai/glm-4.5-flash": 1090 } },
  "2026-11-01": { bots: { "Lead Gen": 9_999_999 } }, // outside the 7 days
};
const NEW = {
  ...OLD,
  "2026-11-14": {
    bots: { "Lead Gen": 2_000_000 },
    byModelAt: "2026-11-14T10:00:00.000Z",
    byModel: {
      "Lead Gen": { "api.z.ai/glm-4.5-flash": { calls: 400, tokens: 1_500_000, est: 0 }, "gemini/gemini-flash-lite-latest": { calls: 100, tokens: 300_000, est: 12 }, "api.groq.com/openai/gpt-oss-120b": { calls: 20, tokens: 200_000, est: 0 } },
      "The CEO": { "api.z.ai/glm-4.5-flash": { calls: 9, tokens: 1000, est: 0 } },
    },
  },
  "2026-11-15": { bots: {}, byModel: { "Lead Gen": { "api.z.ai/glm-4.5-flash": { calls: 100, tokens: 500_000, est: 0 } } } },
};

test("per model: the main model's share of the member's calls and tokens, the others, ~ for estimated tokens, since when", () => {
  const m = memberModels(NEW, ["Lead Gen"], "2026-11-15", 7, Date.parse("2026-11-15T08:00:00.000Z"));
  assert.equal(m.perModel, true);
  assert.deepEqual(m.top, { label: "z.ai glm-4.5-flash", model: "glm-4.5-flash", calls: 500, tokens: 2_000_000, est: false });
  assert.deepEqual(m.others.map((o: { model: string }) => o.model), ["gemini-flash-lite-latest", "openai/gpt-oss-120b"]);
  assert.equal(m.calls, 620);
  assert.equal(m.tokens, 2_500_000);
  assert.equal(m.est, true);
  assert.equal(m.callsSince, "2026-11-14");
  assert.equal(m.hours, 22); //now minus the first kept sample
  assert.equal(monitorLine(m), "glm-4.5-flash: 500 of 620 calls · 2.0M of ~2.5M tok / 22 h");
  assert.equal(modelLine(m), "Model: z.ai glm-4.5-flash +2 others: 500 of 620 calls · 2.0M of ~2.5M tokens · 22 h");
  assert.equal(useLine(m.others[0], true), "gemini gemini-flash-lite-latest · 100 calls · ~300k tokens");
  // seven full days of per-model counts: "/ 7d"
  const week = Object.fromEntries(windowDays("2026-11-21").map((d: string) => [d, { byModel: { "Lead Gen": { "api.z.ai/glm-4.5-flash": { calls: 10, tokens: 20_000, est: 0 } } } }]));
  assert.equal(monitorLine(memberModels(week, ["Lead Gen"], "2026-11-21")), "glm-4.5-flash: 70 of 70 calls · 140k of 140k tok / 7d");
});

test("before the stamps: calls per provider and its most-used model, tokens per member; nothing at all is a dash", () => {
  const now = Date.parse("2026-11-13T12:00:00");
  const m = memberModels(OLD, ["Lead Gen"], "2026-11-13", 7, now);
  assert.equal(m.perModel, false);
  assert.deepEqual(m.top, { label: "z.ai glm-4.5-flash", model: "glm-4.5-flash", calls: 643, tokens: 0, est: false });
  assert.equal(m.calls, 700);
  assert.equal(m.tokens, 3_100_000);
  assert.equal(monitorLine(m), "glm-4.5-flash: 643 of 700 calls · 3.1M tok / 36 h");
  const last = { label: "127.0.0.1:8791/local-qwen3.5-4b", ts: "2026-12-01T22:14:18" };
  assert.equal(cardModel(last, m), "local-qwen3.5-4b");
  assert.equal(cardModel({ label: "openrouter.ai/nvidia/nemotron-3:free", ts: "2026-12-01T22:14:18" }, m), "nvidia/nemotron-3:free");
  assert.equal(cardModel(null, m), "7d: glm-4.5-flash");
  assert.equal(cardModel(null, null), "—");
  const words = cardModelWords(last, "z.ai glm-4.5-flash · 643 calls\nover 7 days");
  assert.match(words, /^Last call 22:14: 127\.0\.0\.1:8791 local-qwen3\.5-4b\n/);
  assert.match(words, /z\.ai glm-4\.5-flash · 643 calls\nover 7 days$/);
  assert.equal(monitorLine(memberModels(OLD, ["Nobody"], "2026-11-13")), "—");
  assert.equal(modelLine(memberModels(OLD, ["Nobody"], "2026-11-13")), "—");
  assert.deepEqual(modelName("openrouter.ai/nvidia/nemotron:free"), { label: "openrouter.ai nvidia/nemotron:free", model: "nvidia/nemotron:free" });
  assert.equal(hostLabel("api.groq.com"), "groq");
});

test("the usage snapshot keeps by_caller_model per member and per model, each counter at its highest", () => {
  const raw = { "Lead Gen": { "api.z.ai/glm-4.5-flash": { calls: 10, tokens_in: 800, tokens_out: 200, est_calls: 1 } } };
  const s = snapshot({ day: "2026-11-14", by_caller_model: raw }, {});
  assert.deepEqual(s?.usage.byModel, { "Lead Gen": { "api.z.ai/glm-4.5-flash": { calls: 10, tokens: 1000, est: 1 } } });
  const later = snapshot({ day: "2026-11-14", by_caller_model: { "Lead Gen": { "api.z.ai/glm-4.5-flash": { calls: 12, tokens_in: 900, tokens_out: 300, est_calls: 1 } }, "The CEO": { "gemini/x": { calls: 1, tokens_in: 5, tokens_out: 5, est_calls: 0 } } } }, {});
  assert.deepEqual(mergeDay(s!.usage, later!.usage).byModel, { "Lead Gen": { "api.z.ai/glm-4.5-flash": { calls: 12, tokens: 1200, est: 1 } }, "The CEO": { "gemini/x": { calls: 1, tokens: 10, est: 0 } } });
  // a ledger without it leaves the day as it was
  assert.equal(snapshot({ day: "2026-11-14" }, {})?.usage.byModel, undefined);
});

test("a day's hours count from the install's known start of the count when it has one, else from the first stamp", () => {
  const H = { "2026-11-13": { byModel: { "Lead Gen": { "api.z.ai/glm-4.5-flash": { calls: 4, tokens: 29_000, est: 0 } } }, byModelAt: "2026-11-13T17:00:00.000Z" } };
  const now = Date.parse("2026-11-14T13:41:00.000Z");
  const start = [COUNT_STARTS["2026-11-13"]?.byModelAt, H["2026-11-13"].byModelAt].filter((x): x is string => !!x).sort()[0];
  assert.equal(memberModels(H, ["Lead Gen"], "2026-11-14", 7, now).hours, Math.round((now - Date.parse(start)) / 3600e3));
  const s1 = snapshot({ day: "2026-11-14", by_caller_model: { A: { "h/m": { calls: 1 } } } }, {}, new Date("2026-11-14T01:00:00Z"));
  const s2 = snapshot({ day: "2026-11-14", by_caller_model: { A: { "h/m": { calls: 2 } } } }, {}, new Date("2026-11-14T05:00:00Z"));
  const merged = mergeDay(s1!.usage, s2!.usage);
  assert.equal(merged.byModelAt, "2026-11-14T01:00:00.000Z");
  assert.equal(merged.firstAt, "2026-11-14T01:00:00.000Z");
  assert.equal(merged.recordedAt, "2026-11-14T05:00:00.000Z");
});
