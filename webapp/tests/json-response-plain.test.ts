// Run: npm test. Next 16.5 compresses route responses itself, so jsonResponse must send plain JSON, never its own gzip.
import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { jsonResponse } from "../lib/json-response.ts";

const ask = (encoding = "gzip") => new Request("http://x/api/board", { headers: { "accept-encoding": encoding } });

test("jsonResponse: a big body with accept-encoding gzip is plain JSON with no content-encoding", async () => {
  const big = { rows: new Array(200).fill({ id: "a long row of text", n: 1 }) };
  assert.ok(JSON.stringify(big).length > 2048);
  const res = jsonResponse(ask(), big);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-encoding"), null);
  assert.equal(res.headers.get("content-type"), "application/json");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("vary"), "accept-encoding");
  assert.deepEqual(JSON.parse(await res.text()), big);
});

test("jsonResponse: a small body, a status and extra headers stay as given", async () => {
  const res = jsonResponse(ask(), { ok: true }, { status: 201, headers: { etag: "\"t\"" } });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get("content-encoding"), null);
  assert.equal(res.headers.get("etag"), "\"t\"");
  assert.deepEqual(JSON.parse(await res.text()), { ok: true });
});
