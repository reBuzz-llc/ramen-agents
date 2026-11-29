import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { cantTest, noteIsFree, REAL_TEST } from "../lib/key-no-bill.ts";
// @ts-expect-error TS5097 -- as above
import { notesVsList } from "../lib/provider-models.ts";

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), "utf8");

test("a card the note says is not needed is not a paid word; a card required alone still is", () => {
  for (const note of [
    "Free tier with no credit card required; verification needed to get initial API credits (no card required)",
    "free tier, no card",
    "free, without a card",
    "Free tier; credit card is not required",
    "Free tier includes AI model access with a daily limit of 10,000 neurons/day. Credit card required: No. (no card required)",
    "5K tokens/day free forever, no sign-up or credit card required",
  ]) assert.equal(noteIsFree(note), true, note);
  for (const note of ["free tier, card required", "Free credits; credit card required", "free trial, then paid", "card required (API access needs credits, $5 trial)"])
    assert.equal(noteIsFree(note), false, note);
});

test("a rate limit is not a price; a paid word the note says is absent is not paid", () => {
  assert.equal(noteIsFree("Free tier available with 1 request per second and 500,000 tokens per minute (no card required)"), true);
  assert.equal(noteIsFree("Free to use, no paid plan required (no card required)"), true);
  assert.equal(noteIsFree("1 req/s, 100,000 tokens per 24h, Free, no billing (no card required)"), true);
  assert.equal(noteIsFree("free tier, billed per second after"), false, "billed per second is a price");
  assert.equal(noteIsFree("PAID per second (trial credit only)"), false);
});

const FOUND: [string, string, boolean][] = [
  ["FreeModel", "Free tier with no credit card required; verification needed to get initial API credits (no card required)", true],
  ["Mistral", "Free tier available with 1 request per second and 500,000 tokens per minute (no card required)", true],
  ["Cloudflare Workers AI", "Free tier includes AI model access deployed on Cloudflare's global edge network with a daily limit of 10,000 neurons/day, ~300 RPM, and no expiration. Credit card required: No. (no card required)", true],
  ["Speka", "$0/month with $1 of included usage, 10 requests per minute, no credit card required (no card required)", true],
  ["Cohere", "trial key, 1,000 calls a month, 20 requests a minute on Chat -- but the signup wanted a card", false],
  ["Cerebras", "1M tokens a day, 5 requests a minute -- only after adding a card", false],
  ["NVIDIA Build (NIM API)", "1,000 credits on joining the Developer Program, 40 requests a minute", false],
  ["Sniffmail", "500 basic verifications every month, forever. Syntax, MX & disposable checks only — deep SMTP verification requires a paid plan. No credit card required.", false],
];
test("the found providers' Free terms lines read as recorded", () => {
  for (const [name, note, free] of FOUND) assert.equal(noteIsFree(note), free, name);
});

test("a card on file, pay-per-call, micropayments, a one-time credit and a TrialStarter plan are paid", () => {
  const lines: [string, string][] = [
    ["Parallel Search API", "Free hosted MCP server with no account, key, or card required; signup credits up to $80; $5 monthly credits with card on file (no card required)"],
    ["AgisHub MCP Server", "Free MCP server tier with no signup or API key required; pay-per-call tools require USDC micropayments (not card-free). (no card required)"],
    ["Mixedbread", "TrialStarter plan: $5 one-time credit (no card) for embeddings, reranking, and multimodal search. Usage-based, non-renewing. (no card required)"],
  ];
  for (const [name, note] of lines) assert.equal(noteIsFree(note), false, name);
  assert.equal(noteIsFree("free tier, pay per call after 100"), false);
  assert.equal(noteIsFree("Free tier with no credit card required"), true, "a card the note says is not needed is still not paid");
  assert.equal(noteIsFree("free industrial-grade API, no card"), true, "'trial' only where a word starts with it");
});

test("the can't-test line offers the Real test only where the card has it; the old 'no card on record' line is gone", () => {
  const free = "Free tier with no credit card required";
  assert.match(cantTest("x has no model list", free, true).message, new RegExp(`press ${REAL_TEST.replace(/[()]/g, "\\$&")} to run it`));
  assert.match(cantTest("x has no model list", free, false).message, /not offered here because the bots do not use this provider yet/);
  assert.match(cantTest("x", "paid, no free tier", true).message, /our notes do not show a free allowance/);
  assert.doesNotMatch(read("lib/key-no-bill.ts"), /recorded as having no card/);
});

test("the route's real test: one tiny call, only for a model provider whose notes read free", () => {
  const r = read("app/api/provider-finds/route.ts");
  assert.match(r, /if \(real && !\(find && isModel && noteIsFree\(freeNote\)\)\)/);
  assert.match(r, /real \? await testKey\(p, key, \{ mayChat: true \}\) : await testKey\(p, key, \{ realTest: isModel && noteIsFree\(freeNote\) \}\)/);
  assert.match(r, /note: freeNote/, "the plain test now knows the find's terms");
  // the chat call itself: at most one output token (lib/keys.ts)
  const k = read("lib/keys.ts");
  assert.match(k, /max_tokens: 1/);
  assert.match(k, /maxOutputTokens: 1/);
  const v = read("app/settings/providers/finds-view.tsx");
  assert.match(v, /const realOk = testable && noteIsFree\(f\.free\);/);
  assert.match(v, /\{realOk \? \(/, "the button only where the notes read free");
  assert.match(v, /it uses a few tokens of the free allowance\. Only when you press it\./);
});

test("the notes and the live model list disagree: both are said", () => {
  const free = ["DeepSeek", "GLM", "Qwen", "MiniMax", "Kimi", "Llama", "auto (model routing)"];
  assert.deepEqual(notesVsList(free, ["gpt-6.1-terra", "gpt-6.1-mini", "claude-x", "o9"]), { notes: free.join(", "), list: "gpt-6.1-terra, gpt-6.1-mini, claude-x, and 1 more" });
  assert.equal(notesVsList(free, ["gpt-6.1-terra", "deepseek-v4-flash"]), null, "one named model listed: they agree");
  assert.equal(notesVsList(["auto (model routing)"], ["gpt-6.1-terra"]), null, "nothing to compare");
  assert.equal(notesVsList(free, []), null);
});
