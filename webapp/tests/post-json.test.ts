import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
// @ts-expect-error TS5097
import { failText, postJson, UNREACHABLE } from "../lib/post-json.ts";

const ROOT = path.resolve(import.meta.dirname, "..");
type Call = { url: string; init: RequestInit };

async function withFetch<T>(answer: (c: Call) => Response | Promise<Response>, fn: (calls: Call[]) => Promise<T>): Promise<T> {
  const was = globalThis.fetch;
  const calls: Call[] = [];
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return answer({ url, init });
  }) as typeof fetch;
  try {
    return await fn(calls);
  } finally {
    globalThis.fetch = was;
  }
}

test("postJson: one JSON POST to the url, the answer's status and body", async () => {
  await withFetch(() => Response.json({ proposal: { id: "p1" } }, { status: 200 }), async (calls) => {
    assert.deepEqual(await postJson("/api/ceo-proposals", { id: "p1", action: "approve" }), { ok: true, status: 200, data: { proposal: { id: "p1" } } });
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "/api/ceo-proposals");
    assert.equal(calls[0].init.method, "POST");
    assert.deepEqual(calls[0].init.headers, { "content-type": "application/json" });
    assert.equal(calls[0].init.body, JSON.stringify({ id: "p1", action: "approve" }));
  });
});

test("postJson: a refusal keeps the route's words; an answer that is not JSON reads as {}", async () => {
  await withFetch(() => Response.json({ error: "already approved" }, { status: 409 }), async () => {
    const r = await postJson("/api/x", {});
    assert.deepEqual(r, { ok: false, status: 409, data: { error: "already approved" } });
    assert.equal(failText(r), "already approved");
  });
  await withFetch(() => new Response("<html>oops</html>", { status: 502 }), async () => {
    const r = await postJson("/api/x", {});
    assert.deepEqual(r, { ok: false, status: 502, data: {} });
    assert.equal(failText(r), "could not save (502)");
    assert.equal(failText(r, "undo"), "could not undo (502)");
    assert.equal(failText(r, "send"), "could not send (502)");
  });
});

test("postJson: a request that never arrives is status 0 with the words the pages always showed", async () => {
  await withFetch(() => Promise.reject(new TypeError("Failed to fetch")), async () => {
    const r = await postJson("/api/x", {});
    assert.deepEqual(r, { ok: false, status: 0, data: { error: "could not reach the dashboard" } });
    assert.equal(failText(r, "undo"), UNREACHABLE);
  });
});

test("useSaveAction: busy while it runs, the failure words, the refresh after a saved answer only", async () => {
  const src = await readFile(path.join(ROOT, "app", "save-action.ts"), "utf8");
  assert.match(src, /setBusy\(key\);\s*setError\(""\);/);
  assert.match(src, /if \(!r\.ok\) \{\s*setError\(failText\(r, o\.verb\)\);\s*return false;/);
  assert.match(src, /try \{\s*await o\.onOk\?\.\(r\.data\);\s*if \(o\.refresh !== false\) router\.refresh\(\);\s*\} catch \{[^}]*setError\(UNREACHABLE\);\s*return false;/, "an onOk that throws says so");
  assert.match(src, /finally \{\s*setBusy\(null\);/);
  // the public world bundle re-exports hooks.ts and has no router: the hook stays out of it
  assert.doesNotMatch(await readFile(path.join(ROOT, "app", "hooks.ts"), "utf8"), /next\/navigation|save-action/);
});
