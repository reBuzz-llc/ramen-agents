import { test } from "node:test";
import assert from "node:assert/strict";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { kindOf, reasonLabel } from "../lib/checks.ts";

const CASES: [string, string][] = [
  ["rejected: Validator rules: MG07: you asked Lead Enricher this on 2026-11-17 and it answered at 2026-11-17 16:58; read that answer in your inbox (done) and use it instead of asking again.", "Asked a colleague something it had already answered"],
  ["rejected: Validator rules: OW11: the last line does not sign off as 'Rosa, Acme Sites'", "Ended a draft without the team's sign-off"],
  ["rejected: Validator rules: RF01: 'Corner Deli' is on the research-first list: a person researches its pain point first. Leave its Pain point and drafts alone and take the next row", "Wrote on a lead a person is researching first"],
  ["rejected: Validator rules: LD29: an own-site pain point names one problem anyone can check, with its proof: a quote from the business's own page with that page's address", "Named a website problem without its proof"],
  ["rejected: Validator rules: OW19: a client result nothing on 'What we have' backs: 'boost orders by 30%': leave it out, even when the package email has it", "Claimed a client result nothing we have backs"],
  ["rejected: Validator rules: OW07: the Outreach Writer only fills the Draft email cell (update_lead with draft_email); not message", "Wrote a cell that is not its own"],
  ["rejected: Validator rules: EN01: the Lead Enricher only fills empty Founder / CEO, Location, Company size, Industry, Pain point, Whatsapp and map cells (update_lead); not facebook_url", "Wrote a cell that is not its own"],
];

for (const [verdict, label] of CASES) {
  const code = /rules: (\w+):/.exec(verdict)![1];
  test(`${code} reads "${label}", and is still counted as a refusal`, () => {
    assert.equal(reasonLabel(verdict), label);
    assert.equal(kindOf(verdict), "refused", "the day's totals are unchanged");
  });
}

test("a rule under 20 a week keeps the generic label; a fence rule stays a fence", () => {
  assert.equal(reasonLabel("rejected: Validator rules: MG06: no concrete ask -- a message to a colleague asks one question"), "Broke the Validator's rule MG06");
  assert.equal(kindOf("rejected: Validator rules: MG03: Cited page text does not state the size field."), "fence");
  assert.equal(reasonLabel("rejected: Validator rules: MG070: something else"), "Broke the Validator's rule MG070", "the code as a whole word only");
});
