import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
// @ts-expect-error TS5097
import { isTextModel, noApiKnown, webAnswer, WEB_SAYS } from "../lib/provider-models.ts";

const WEBAPP = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLOUDFLARE = `<!DOCTYPE html><html lang="en-US"><head><title>Just a moment...</title><meta http-equiv="refresh" content="390"><script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script></head><body><h1>rewind.ai</h1></body></html>`;
const PAGE = `<!doctype html><html><head><title>Rewind - your memory</title></head><body><h1>Rewind</h1></body></html>`;

async function serve(answer: (url: string) => { status: number; type: string; body: string }) {
  const srv = createServer((req, res) => {
    const a = answer(req.url ?? "/");
    res.writeHead(a.status, { "content-type": a.type });
    res.end(a.body);
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const port = (srv.address() as { port: number }).port;
  return { base: `http://127.0.0.1:${port}`, close: () => new Promise<void>((r) => srv.close(() => r())) };
}
const answerOf = async (base: string) => {
  const r = await fetch(`${base}/v1/models`);
  return webAnswer(await r.text(), r.headers.get("content-type") ?? "");
};

test("a web page or a website's bot check is named as such, never as a key verdict, never as markup", async () => {
  assert.equal(webAnswer(CLOUDFLARE, "text/html; charset=UTF-8"), "botcheck");
  assert.equal(webAnswer(PAGE, ""), "html");
  assert.equal(webAnswer('{"error":"bad key"}', "application/json"), "");
  const cf = await serve(() => ({ status: 403, type: "text/html; charset=UTF-8", body: CLOUDFLARE }));
  assert.equal(await answerOf(cf.base), "botcheck");
  await cf.close();
  const site = await serve(() => ({ status: 200, type: "text/html", body: PAGE }));
  assert.equal(await answerOf(site.base), "html");
  await site.close();
  const api = await serve(() => ({ status: 401, type: "application/json", body: '{"error":{"message":"Invalid API key"}}' }));
  assert.equal(await answerOf(api.base), "", "a real API refusal stays a key verdict");
  await api.close();
  assert.doesNotMatch(WEB_SAYS.botcheck + WEB_SAYS.html, /Key rejected|<|>/);
  // the key test and the model list check for a web page before any key verdict
  const keys = readFileSync(path.join(WEBAPP, "lib/keys.ts"), "utf8");
  assert.match(keys, /if \(models\.web && models\.status >= 300\) return webResult\(models\.web\);\n    if \(models\.status === 401 \|\| models\.status === 403\)/);
  assert.match(keys, /if \(chat\.web\) return webResult\(chat\.web\);/);
  assert.match(keys, /titled/, "an HTML error reads as its title at most");
  const route = readFileSync(path.join(WEBAPP, "app/api/provider-finds/route.ts"), "utf8");
  assert.match(route, /if \(found\?\.web\) return Response\.json\(\{ error: WEB_SAYS\[found\.web\] \}/);
});

test("only text models are offered for a text test", () => {
  for (const m of ["FLUX.1-schnell", "black-forest-labs/flux-dev", "stable-diffusion-xl", "dall-e-3", "whisper-1", "tts-1", "veo-2", "text-embedding-3-small", "bge-reranker"]) assert.equal(isTextModel(m), false, m);
  for (const m of ["llama-3.3-70b", "Qwen/Qwen3-4B", "gpt-4o-mini", "llama-3.2-11b-vision-instruct", "mistral-small"]) assert.equal(isTextModel(m), true, m);
});

test("a find with only a site's front address and no docs: no API address known", () => {
  assert.equal(noApiKnown({ endpoint: "https://rewind.ai", sources: ["https://rewind.ai/pricing"] }), true);
  assert.equal(noApiKnown({ endpoint: "https://www.example.com/", sources: [] }), true);
  assert.equal(noApiKnown({ endpoint: "", sources: [] }), true);
  assert.equal(noApiKnown({ endpoint: "https://api.example.com", sources: [] }), false);
  assert.equal(noApiKnown({ endpoint: "https://integrate.api.nvidia.com/v1", sources: [] }), false);
  assert.equal(noApiKnown({ endpoint: "https://llm7.io", sources: ["https://docs.llm7.io/"] }), false);
});

test("Save after a test that did not answer says so; every page notices a new build", () => {
  const route = readFileSync(path.join(WEBAPP, "app/api/provider-finds/route.ts"), "utf8");
  assert.match(route, /const answered = !!\(await readVerdicts\(VERDICTS\(\)\)\)\.tests\[slug\]\?\.ok;/);
  const view = readFileSync(path.join(WEBAPP, "app/settings/providers/finds-view.tsx"), "utf8");
  assert.match(view, /this key has not answered a test yet/);
  assert.match(view, /No API address known/);
  const layout = readFileSync(path.join(WEBAPP, "app/layout.tsx"), "utf8");
  assert.match(layout, /<NewBuildNotice build=\{buildId\(\)\} \/>/);
  const notice = readFileSync(path.join(WEBAPP, "app/new-build-notice.tsx"), "utf8");
  assert.match(notice, /fetch\("\/api\/build"/);
  assert.match(notice, /A newer version of the dashboard is live\./);
  assert.doesNotMatch(notice, /location\.reload\(\);\s*\}\s*,/, "never reloads by itself");
});
