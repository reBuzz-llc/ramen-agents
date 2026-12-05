// Run: npm test. A model on this Mac that asks for no key is told from a provider with a key file, so the Key providers
// page does not list its placeholder as a key.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
// @ts-expect-error TS5097
import { NO_KEY_HERE, noKeyHere } from "../lib/key-local.ts";

const KEYS = "/x/bots/common-data/keys";

test("a loopback model whose key file is outside the keys folder needs no key; every other provider keeps its key row", () => {
  const at = (baseUrl: string, keyFile: string) => noKeyHere({ baseUrl, keyFile }, KEYS);
  assert.equal(at("http://127.0.0.1:8791/v1", "/x/local-llm/no-key.txt"), true);
  assert.equal(at("http://localhost:8080/v1", "/x/other/no-key.txt"), true);
  assert.equal(at("http://[::1]:8080/v1", ""), true);
  // a model on this Mac with its own key file is still a key
  assert.equal(at("http://127.0.0.1:8791/v1", `${KEYS}/local.key`), false);
  assert.equal(noKeyHere({ baseUrl: "http://127.0.0.1:1/v1", keyFile: `${KEYS}/local.key` }, `${KEYS}/`), false);
  // a provider on the internet is never "no key", wherever its key file is
  assert.equal(at("https://api.example.com/v1", "/x/elsewhere/a.key"), false);
  assert.equal(at("https://127.0.0.1.example.com/v1", "/x/elsewhere/a.key"), false);
  assert.equal(at("", "/x/elsewhere/a.key"), false);
});

test("the Key providers page gives such a row its words and none of a key's actions", () => {
  assert.equal(NO_KEY_HERE, "on this Mac, no key");
  const read = (f: string) => readFileSync(path.resolve(import.meta.dirname, "..", f), "utf8");
  const overview = read("lib/key-overview.ts");
  assert.match(overview, /file: hasKey && !local \?/, "no key file is named, so it is not counted as a key");
  assert.match(overview, /testable: hasKey && !local,/);
  const view = read("app/settings/providers/key-overview-view.tsx");
  // each place offers a key's actions or only Add key, and both are behind r.local
  assert.equal(view.match(/<KeyRowActions/g)?.length, 4);
  assert.equal(view.match(/\{r\.local \? null : r\.file/g)?.length, 2);
  assert.match(view, /if \(r\.local \|\| /, "no line that says how to fix a key");
  assert.match(view, /r\.local \? ` · \$\{NO_KEY_HERE\}`/);
});
