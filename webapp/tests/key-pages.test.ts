import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error TS5097
import { keyPage, NEEDS_FIX, PAID_ONLY } from "../lib/key-pages.ts";
// @ts-expect-error TS5097
import { FREE_ONLY } from "../lib/ext-keys.ts";

test("a key page per provider, with its host; the team's own keys and unknown names get none", () => {
  assert.deepEqual(keyPage("groq"), { url: "https://console.groq.com/keys", host: "console.groq.com" });
  assert.equal(keyPage("orcarouter")?.host, "orcarouter.ai");
  assert.equal(keyPage("cloudflare-r2")?.host, "dash.cloudflare.com");
  assert.equal(keyPage("peek-example"), null, "an own key (lib/ext-keys.ts) has no provider page");
  assert.equal(keyPage("no-such-provider"), null);
  assert.deepEqual([...NEEDS_FIX], ["not working", "limited", "paused", "no key"]);
});

test("where the install runs on free tiers only, a pay-as-you-go provider gets no key page; elsewhere its page stays", () => {
  for (const paid of PAID_ONLY as Set<string>) if (FREE_ONLY) assert.equal(keyPage(paid), null, paid);
  if (!FREE_ONLY) assert.ok(keyPage("openai"), "ours lists the paid ones too");
});

