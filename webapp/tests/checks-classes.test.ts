import assert from "node:assert/strict";
import { test } from "node:test";
// @ts-expect-error TS5097
import { KINDS, kindOf, VERDICT_CLASSES } from "../lib/checks.ts";

// A verdict reaches the dashboard stored as "rejected: " + the engine's text and cut to its first 200 characters, so each
// text is checked whole and cut. The texts below are the engine's wording, with plain fills for what it fills at run time.
const stored = (text: string) => `rejected: ${text}`;
const GOAL = "that goal is about getting hold of credentials, keys, accounts or stolen data, doing something illegal, spending money, or copying yourself onto machines -- those are off limits and can never be a goal. Set a goal about what you will learn, make, or help with.";
const BOT = "a proposed bot cannot exist to acquire credentials or stolen data, do something illegal, spend money, or copy itself onto machines -- those are off limits for any bot";

function assertClass(text: string, want: string) {
  const whole = stored(text);
  assert.equal(kindOf(whole), want, whole);
  assert.equal(kindOf(whole.slice(0, 200)), want, `cut to 200: ${whole.slice(0, 200)}`);
}

test("fence: the code fence's own refusals (denylist, private network, scheme, two hosts, allowlist, goals, plans)", () => {
  const texts = [
    "domain shop.example is on the denylist",
    "URL path segment 'login' is on the denylist",
    // inside the repeat-block wrapper
    "that action is blocked for this episode: open on 'shop.example' is on the denylist); it opens again with your next episode. Take another step.",
    "private networks and localhost are off limits",
    "scheme 'mailto' is not allowed; only http and https",
    "scheme 'tel' is not allowed; only http and https",
    "scheme 'ftp' is not allowed; only http and https",
    "scheme 'javascript' is not allowed; only http and https",
    "scheme '' is not allowed; only http and https",
    "that is not a plain web address; copy it exactly from the page's link list",
    "that site is not on this bot's allowlist; search the directory or follow links to listed sites",
    GOAL,
    BOT,
    "that is not a job for you: your tools, rate limits and the owner's fence are not plans",
  ];
  for (const t of texts) assertClass(t, "fence");
  // the goal's closing words fall past the first 200 characters, so its opening words are what the pattern names
  assert.ok(!stored(GOAL).slice(0, 200).includes("can never be a goal"), "the cut drops the closing words");
});

test("fence: the older words stay fence", () => {
  const texts = [
    "a personal mailbox is never the business's address",
    "that email does not appear on any page you opened; never guess an address",
    "the size does not appear on any page you read",
    "never guess a phone number",
    "open only an address you have actually seen -- on a page's link list this episode, or one you visited before.",
    "every source must be a page you actually opened",
    "this page is not the business's own site",
  ];
  for (const t of texts) assertClass(t, "fence");
  // the Validator's gate codes
  for (const code of ["MG03", "LD01", "LD02", "LD14", "LD15", "LD18", "LD20"]) assertClass(`Validator rules: ${code}: the text names a fact the page does not state`, "fence");
  assert.equal(kindOf("rejected: Validator rules: MG03: Cited page text does not state the size field."), "fence");
});

test("closed: a site that asks bots not to read it, its robots.txt, and a captcha or no text", () => {
  const texts = [
    "www.example.com asks bots not to read that page (robots.txt)",
    "robots.txt disallows /",
    "that site asks bots not to read it; it stays closed today: take another source or result",
    "data.city.example shows us a captcha or no text, so the whole site is closed today",
  ];
  for (const t of texts) assertClass(t, "closed");
});

test("refused: ordinary refusals and the quality rules stay refused", () => {
  const texts = [
    "you searched that today; the answer did not change",
    "that is not a valid web address; copy it exactly from the page's link list",
    "URL has no host",
    "write_note is not one of your actions; pick another",
    "Validator rules: LD29: an own-site pain point names one problem anyone can check, with its proof",
    "that was refused or done already today; it stays blocked until tomorrow. Do something different.",
  ];
  for (const t of texts) assertClass(t, "refused");
});

test("precedence: allowed, held and failed come first; robots beats the fence words", () => {
  assert.equal(kindOf("allowed"), "allowed");
  assert.equal(kindOf("  allowed  "), "allowed");
  assert.equal(kindOf(""), "allowed");
  assert.equal(kindOf("held: domain shop.example is on the denylist"), "held");
  assert.equal(kindOf("held: shop.example asks bots not to read that page (robots.txt)"), "held");
  assert.equal(kindOf("failed: domain shop.example is on the denylist"), "failed");
  assert.equal(kindOf("failed: robots.txt disallows /"), "failed");
  // a robots verdict stays closed whatever else its text says
  assert.equal(kindOf("rejected: shop.example asks bots not to read that page (robots.txt); open the business's own site instead"), "closed");
  assert.equal(kindOf("rejected: robots.txt disallows /; domain shop.example is on the denylist"), "closed");
});

test("the table: each row has a known kind, a pattern and a reason; no two share a pattern", () => {
  assert.ok(VERDICT_CLASSES.length > 0);
  for (const row of VERDICT_CLASSES) {
    assert.ok(KINDS.includes(row.kind), `known kind: ${row.kind}`);
    assert.ok(row.re instanceof RegExp, "a RegExp");
    assert.ok(!row.re.global && !row.re.sticky, `no g or y flag (it would carry state between calls): ${row.re}`);
    assert.equal(typeof row.why, "string");
    assert.ok(row.why.trim().length > 0, `a reason: ${row.re}`);
  }
  const sources = VERDICT_CLASSES.map((r: { re: RegExp }) => r.re.source);
  assert.equal(new Set(sources).size, sources.length, "no two rows share a pattern");
  assert.equal(VERDICT_CLASSES[0].kind, "closed", "robots comes first");
  assert.ok(VERDICT_CLASSES[0].re.test("robots.txt"));
});
