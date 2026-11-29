import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error TS5097
import { usersIn } from "../lib/key-users.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { OFF_MAC } from "../lib/ext-keys.ts";

test("a key's users: files naming its .key or .json, the engine's key_file(\"name\"), and its off-Mac users", () => {
  const files = [
    { label: "the dashboard (lib/example-reader.ts)", text: 'const KEY = path.join(dir, "example-dashboard.key");' },
    { label: "the engine (src/ramen/search.py)", text: 'langsearch_api_key=load_key("LANGSEARCH_API_KEY", key_file("langsearch"))' },
    { label: "the shared config web-bots.toml", text: 'api_key_file = "/x/keys/groq.key"' },
    { label: "something else", text: "my-example-dashboard.key and groqx.key and example-dashboard.keys" },
  ];
  assert.deepEqual(usersIn("example-dashboard", files), ["the dashboard (lib/example-reader.ts)"]);
  assert.deepEqual(usersIn("langsearch", files), ["the engine (src/ramen/search.py)"]);
  assert.deepEqual(usersIn("groq", files), ["the shared config web-bots.toml"]);
  for (const [key, users] of Object.entries(OFF_MAC)) assert.deepEqual(usersIn(key, files), users, "a key a service off this Mac reads (lib/ext-keys.ts)");
  assert.deepEqual(usersIn("apify", files), []);
});
