// Run: npm test. An install's own market values on top of the tracked target.toml (lib/target-layer.ts), and, where the
// install keeps them (lib/ext-target.ts), that they are read through it.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
// @ts-expect-error TS5097
import { layered, ownTarget } from "../lib/target-layer.ts";

const TRACKED = { market: "Springfield, IL", market_short: "Springfield", segment: "small shops", trades: "cafes", areas: "Downtown" };

test("an own value wins; an empty or missing one leaves the tracked value; an own market gives the short name", () => {
  assert.deepEqual(layered(TRACKED, {}), TRACKED);
  assert.deepEqual(layered(TRACKED, { trades: " bakeries ", areas: "" }), { ...TRACKED, trades: "bakeries" });
  assert.deepEqual(layered(TRACKED, { market: "Shelbyville, IL" }), { ...TRACKED, market: "Shelbyville, IL", market_short: "Shelbyville" });
  assert.deepEqual(layered(TRACKED, { market: "Shelbyville, IL", market_short: "Shelby" }).market_short, "Shelby");
  assert.deepEqual(layered(TRACKED, { market: 3 }), TRACKED, "only text counts");
});

test("saving keeps the other own values and leaves an emptied one out", () => {
  assert.deepEqual(ownTarget({ trades: "cafes", note: "x" }, { market: "Springfield, IL", trades: "", areas: "Downtown" }), { note: "x", market: "Springfield, IL", areas: "Downtown" });
});

test("readTarget and writeTarget go through the install's own store when it has one", () => {
  const src = readFileSync(path.join(import.meta.dirname, "..", "lib", "target.ts"), "utf8");
  assert.match(src, /return TARGET_OWN \? layered\(out, await TARGET_OWN\.read\(\)\) : out;/);
  assert.match(src, /if \(TARGET_OWN\) \{\n {4}await TARGET_OWN\.save\(next\);\n {4}return readTarget\(\);/);
});
