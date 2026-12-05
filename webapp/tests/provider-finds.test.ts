import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
// @ts-expect-error TS5097
import { chainKeys, changeVerdicts, keyOnFile, newFinds, parseFinds, readVerdicts, verdictFor, withMark, withoutMark } from "../lib/provider-finds.ts";

const MD = `# Free AI providers and tools the scout has found

## Speka

Found 2026-09-17. Suggested key file: \`~/bots/common-data/keys/speka.key\`.

- **Endpoint:** https://speka.me/v1
- **Free terms:** $1 of included usage, no card
- **Models:** meta/llama-3.3-70b-instruct, openai/gpt-oss-120b

Real free tier with no card.

Sources:
- https://speka.me/models

## Newcomer AI

Found 2026-11-10. Suggested key file: \`~/bots/common-data/keys/newcomer-ai.key\`.

- **Endpoint:** https://api.newcomer.example/v1 (OpenAI-compatible)
- **Free terms:** 100 calls a day

Sources:
- https://newcomer.example/pricing.

## 2026-11-09 (owner): a note

## Speka

Found 2026-10-01 again.

- **Free terms:** $1 a month, 10 requests a minute
`;

test("the Scout's sections: key name, first date, endpoint, terms, models, sources; a name found twice is one find", () => {
  const f = parseFinds(MD);
  assert.deepEqual(f.map((x: { name: string }) => x.name), ["Speka", "Newcomer AI"]);
  const speka = f[0];
  assert.equal(speka.slug, "speka");
  assert.equal(speka.found, "2026-09-17");
  assert.equal(speka.free, "$1 a month, 10 requests a minute");
  assert.equal(f[1].endpoint, "https://api.newcomer.example/v1");
  assert.deepEqual(f[1].sources, ["https://newcomer.example/pricing"]);
});

test("new finds are the unmarked ones, newest first; a mark is matched by key name or name and replaced in place", () => {
  const finds = parseFinds(MD);
  const file = { version: 1 as const, providers: [], tests: {} };
  assert.deepEqual(newFinds(finds, file, new Set(["speka"])).map((x: { slug: string; hasKey: boolean }) => [x.slug, x.hasKey]), [["newcomer-ai", false], ["speka", true]]);
  assert.match(String(withMark(file, { name: "Newcomer AI", slug: "newcomer-ai", verdict: "usable", note: " " })), /short note/);
  assert.match(String(withMark(file, { name: "x", slug: "../etc", verdict: "usable", note: "n" })), /key name/);
  const one = withMark(file, { name: "Newcomer AI", slug: "newcomer-ai", verdict: "usable", note: "Answered our test", url: "https://newcomer.example/" }, new Date("2026-11-12T10:00:00Z"));
  assert.equal(typeof one, "object");
  const v = (one as { providers: { status?: string; by: string; decided_at: string }[] }).providers[0];
  assert.deepEqual([v.status, v.by, v.decided_at], ["verified", "set on the dashboard", "2026-11-12T10:00:00"]);
  assert.deepEqual(newFinds(finds, one as never, new Set()).map((x: { slug: string }) => x.slug), ["speka"]);
  const two = withMark(one as never, { name: "Newcomer AI", slug: "newcomer-ai", verdict: "unusable", note: "Asked for a card" });
  assert.deepEqual((two as { providers: { verdict: string; status?: string }[] }).providers.map((p) => [p.verdict, p.status]), [["unusable", undefined]]);
  assert.equal(verdictFor({ name: "Google Gemini", slug: "google-gemini" }, [{ name: "Google Gemini (AI Studio)", slug: "gemini" }] as never)?.slug, "gemini");
});

test("the marks file is changed under its lock and read back", async () => {
  const file = path.join(await mkdtemp(path.join(tmpdir(), "finds-")), "provider-verdicts.json");
  assert.deepEqual((await readVerdicts(file)).providers, []);
  await changeVerdicts(file, (f) => withMark(f, { name: "Speka", slug: "speka", verdict: "usable", note: "ok" }));
  assert.equal(JSON.parse(await readFile(file, "utf8")).providers[0].slug, "speka");
  assert.equal(await changeVerdicts(file, (f) => withMark(f, { name: "Speka", slug: "speka", verdict: "usable", note: "" })), "say why in a short note");
});

test("reject hides a find without a note and never as usable; Bring back returns it to Finds", () => {
  const finds = parseFinds(MD);
  const file = { version: 1 as const, providers: [], tests: {} };
  const r = withMark(file, { name: "Newcomer AI", slug: "newcomer-ai", verdict: "rejected", note: "" }) as { providers: { verdict: string; status?: string }[] };
  assert.deepEqual(r.providers.map((p) => [p.verdict, p.status]), [["rejected", undefined]]);
  assert.deepEqual(newFinds(finds, r as never, new Set()).map((x: { slug: string }) => x.slug), ["speka"]);
  const back = withoutMark(r as never, "newcomer-ai", "Newcomer AI") as { providers: unknown[] };
  assert.equal(back.providers.length, 0);
  assert.deepEqual(newFinds(finds, back as never, new Set()).map((x: { slug: string }) => x.slug), ["newcomer-ai", "speka"]);
  assert.equal(withoutMark(file as never, "x", "x"), "no mark to take back");
});

test("a find the Scout recorded with only its site gets the address and model from the provider's docs (Bytez)", () => {
  const md = "## Bytez\n\nFound 2026-11-10. Suggested key file: `~/bots/common-data/keys/bytez.key`.\n\n- **Endpoint:** https://api.bytez.com\n- **Models:** OpenAI-compatible API\n";
  const [b] = newFinds(parseFinds(md), { version: 1, providers: [], tests: {} }, new Set());
  assert.equal(b.endpoint, "https://api.bytez.com/models/v2/openai/v1");
  assert.equal(b.models[0], "Qwen/Qwen3-4B");
});

test("a mark's note is private unless ticked public; a rejected one is never public", () => {
  const file = { version: 1 as const, providers: [], tests: {} };
  const priv = withMark(file, { name: "A", slug: "a", verdict: "unusable", note: "mine" }) as { providers: { public_note?: boolean }[] };
  assert.equal(priv.providers[0].public_note, false);
  const pub = withMark(file, { name: "A", slug: "a", verdict: "unusable", note: "Asks for a card.", publicNote: true }) as { providers: { public_note?: boolean }[] };
  assert.equal(pub.providers[0].public_note, true);
  const rej = withMark(file, { name: "A", slug: "a", verdict: "rejected", note: "", publicNote: true }) as { providers: { public_note?: boolean }[] };
  assert.equal(rej.providers[0].public_note, false);
});

test("a find whose provider already has a key on this Mac is marked so: its own key, a key by its name, or a chain provider on its domain", () => {
  const toml = `[model]\nx = 1\n[model.providers.openrouter]\nbase_url = "https://openrouter.ai/api/v1"\nmodel = "m"\napi_key_file = "/Users/x/bots/common-data/keys/openrouter.key"\n\n[model.providers.groq]\nbase_url = "https://api.groq.com/openai/v1"\napi_key_file = "/Users/x/bots/common-data/keys/groq.key"\n`;
  const chain = chainKeys(toml);
  assert.deepEqual(chain, [{ name: "openrouter", host: "openrouter.ai", file: "openrouter.key" }, { name: "groq", host: "api.groq.com", file: "groq.key" }]);
  const keys = new Set(["openrouter", "groq", "speka"]);
  const f = (name: string, slug: string, endpoint: string) => ({ name, slug, endpoint, found: "", free: "", models: [], why: "", sources: [] });
  assert.deepEqual(keyOnFile(f("Google: Gemma 4 (free)", "google-gemma-4", "https://openrouter.ai/api/v1"), keys, chain), { file: "openrouter.key", slug: "openrouter" });
  assert.deepEqual(keyOnFile(f("Speka", "speka-ai", "https://speka.me/v1"), keys, chain), { file: "speka.key", slug: "speka" });
  assert.deepEqual(keyOnFile(f("Groq Cloud", "groq", ""), keys, chain), { file: "groq.key", slug: "groq" });
  assert.equal(keyOnFile(f("Newcomer", "newcomer", "https://api.newcomer.example/v1"), keys, chain), null);
  const [row] = newFinds([f("Google: Gemma 4 (free)", "google-gemma-4", "https://openrouter.ai/api/v1")], { version: 1, providers: [], tests: {} }, keys, chain);
  assert.deepEqual([row.hasKey, row.onFile?.file], [true, "openrouter.key"]);
});

// @ts-expect-error TS5097
import { modelBases, modelIdsOf } from "../lib/provider-finds.ts";
import { readFileSync } from "node:fs";

test("a find we already use: the same provider under another name, a key whose name starts the find's, or keyless in use", () => {
  const keys = new Set(["gemini", "parallel", "groq", "openai"]);
  const f = (name: string, slug: string) => ({ name, slug, endpoint: "", found: "", free: "", models: [], why: "", sources: [] });
  assert.deepEqual(keyOnFile(f("Google AI Studio", "google-ai-studio"), keys, []), { file: "gemini.key", slug: "gemini" });
  assert.deepEqual(keyOnFile(f("Parallel Search", "parallel-search"), keys, []), { file: "parallel.key", slug: "parallel" });
  assert.deepEqual(keyOnFile(f("FreeSerp", "freeserp"), keys, []), { file: "", slug: "freeserp" });
  assert.equal(keyOnFile(f("Groqish Labs", "gro-labs"), keys, []), null, "a key name under 6 letters never matches by its start");
  assert.equal(keyOnFile(f("Perplexity (free)", "perplexity-free"), keys, []), null);
});

test("the model list in any of the usual shapes; the address tidied before asking", () => {
  assert.deepEqual(modelIdsOf({ data: [{ id: "a" }, { id: "b" }, { id: "a" }] }), ["a", "b"]);
  assert.deepEqual(modelIdsOf([{ id: "x" }, "y", { name: "z" }]), ["x", "y", "z"]);
  assert.deepEqual(modelIdsOf({ models: [{ name: "models/gemini-2.5-flash" }, { model: "m" }] }), ["gemini-2.5-flash", "m"]);
  assert.deepEqual(modelIdsOf({ data: [{ id: "has space" }, {}] }), []);
  assert.deepEqual(modelIdsOf(null), []);
  assert.deepEqual(modelBases("https://api.example.com/v1/"), ["https://api.example.com/v1"]);
  assert.deepEqual(modelBases("https://api.example.com/v1/chat/completions"), ["https://api.example.com/v1"]);
  assert.deepEqual(modelBases("https://us-south.ml.cloud.ibm.com/ml/v1/text/chat?version=2025-02-11"), ["https://us-south.ml.cloud.ibm.com/ml/v1/text", "https://us-south.ml.cloud.ibm.com/ml/v1/text/v1"]);
  assert.deepEqual(modelBases("https://router.example.com"), ["https://router.example.com", "https://router.example.com/v1"]);
  assert.deepEqual(modelBases("https://generativelanguage.googleapis.com/v1beta"), ["https://generativelanguage.googleapis.com/v1beta"]);
});

test("a find's card has no marking part (note, public-list box, kind, Usable / Unusable, Reject); a find in use is listed apart", () => {
  const view = readFileSync(new URL("../app/settings/providers/finds-view.tsx", import.meta.url), "utf8");
  const card = view.slice(view.indexOf("function FindCard("), view.indexOf("function DecidedRow("));
  assert.ok(card.length > 1000);
  assert.doesNotMatch(card, /MarkForm|Reject|Show this note on /);
  assert.match(view, /Already in use \(/);
});

test("a change of mark keeps the earlier note (our note), and the public reason's source only while the reason stays", () => {
  const row = { name: "Acme", slug: "acme", kind: "model" as const, url: "", free: "", note: "Needs a card.", verdict: "rejected" as const,
    decided_at: "2026-12-03T08:00:00", by: "x", public_note: true, private_note: "the earlier note, in the owner's words",
    public_note_from: { page: "https://acme.example/pricing", read_on: "2026-12-03" } };
  const file = { _about: "", version: 1, providers: [row] } as never;
  const same = withMark(file, { name: "Acme", slug: "acme", verdict: "unusable", note: "Needs a card." }) as { providers: Record<string, unknown>[] };
  assert.equal(same.providers[0].private_note, "the earlier note, in the owner's words");
  assert.deepEqual(same.providers[0].public_note_from, row.public_note_from);
  const changed = withMark(file, { name: "Acme", slug: "acme", verdict: "unusable", note: "Asked for a card at sign-up." }) as { providers: Record<string, unknown>[] };
  assert.equal(changed.providers[0].private_note, "the earlier note, in the owner's words");
  assert.equal("public_note_from" in changed.providers[0], false);
  const plain = withMark({ _about: "", version: 1, providers: [{ ...row, private_note: undefined, public_note_from: undefined }] } as never,
    { name: "Acme", slug: "acme", verdict: "unusable", note: "n" }) as { providers: Record<string, unknown>[] };
  assert.equal("private_note" in plain.providers[0], false);
});

test("the Finds tab shows our note under the public reason, labelled as ours", async () => {
  const view = await readFile(new URL("../app/settings/providers/finds-view.tsx", import.meta.url), "utf8");
  assert.match(view, /v\.private_note \? \([\s\S]{0,200}our note:<\/span> \{v\.private_note\}/);
});
