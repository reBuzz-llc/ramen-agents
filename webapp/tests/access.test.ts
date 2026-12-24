// Run: npm test. Who may open the dashboard. Made-up names; Tailscale is never asked here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { checkAccess, namesAllowed } from "../lib/access.ts";

const FROM_MAC = { "x-forwarded-for": "127.0.0.1" }; // what Next adds to a request that names no one else
const FROM_PHONE = { "x-forwarded-for": "100.64.0.7", "tailscale-user-login": "Owner@example.com" };
const PORT = "127.0.0.1:3000", TAIL = "mac.tail.example", OTHER = "other.example:3000";
const ask = async () => ({ hosts: [TAIL, "mac"], owner: "owner@example.com" });
const may = async (h: Record<string, string>) => {
  const r = await checkAccess(new Headers(h), ask);
  return r.ok ? r.via : r.reason;
};
const NOT_OURS = "This dashboard does not answer to other.example.";

test("every name a request carries is checked", async () => {
  assert.equal(await may({ host: PORT, "x-forwarded-host": PORT, ...FROM_MAC }), "local");
  assert.equal(await may({ host: "localhost:3000", ...FROM_MAC }), "local");
  assert.equal(await may({ host: OTHER, "x-forwarded-host": OTHER, ...FROM_MAC }), NOT_OURS);
  assert.equal(await may({ host: OTHER, "x-forwarded-host": PORT, ...FROM_MAC }), NOT_OURS);
  assert.equal(await may({ host: OTHER, "x-forwarded-host": TAIL, ...FROM_PHONE }), NOT_OURS);
  assert.equal(await may({ host: PORT, "x-forwarded-host": OTHER, ...FROM_MAC }), NOT_OURS);
  assert.match(await may({ "x-forwarded-host": "", host: "" }), /an unnamed host/);
});

test("the owner's phone still comes in, whichever way the proxy passes the name on; nobody else does", async () => {
  assert.equal(await may({ host: TAIL, "x-forwarded-host": TAIL, ...FROM_PHONE }), "tailscale");
  assert.equal(await may({ host: PORT, "x-forwarded-host": TAIL, ...FROM_PHONE }), "tailscale", "a proxy that asks in this Mac's name");
  assert.equal(await may({ host: "mac", "x-forwarded-host": "mac", ...FROM_PHONE }), "tailscale", "the short name");
  assert.match(await may({ host: TAIL, "x-forwarded-host": TAIL, "x-forwarded-for": "100.64.0.7" }), /^Open the dashboard from this Mac/);
  assert.match(await may({ host: TAIL, ...FROM_PHONE, "tailscale-user-login": "someone@example.com" }), /^someone@example\.com is not allowed/);
  process.env.DASHBOARD_HOSTS = "office.example";
  process.env.DASHBOARD_ALLOWED_USERS = "someone@example.com";
  try {
    assert.equal(await may({ host: "office.example", ...FROM_PHONE, "tailscale-user-login": "someone@example.com" }), "tailscale", "an install's own list");
    assert.match(await may({ host: TAIL, ...FROM_PHONE }), /^owner@example\.com is not allowed/, "which replaces the Mac's own login");
  } finally {
    delete process.env.DASHBOARD_HOSTS;
    delete process.env.DASHBOARD_ALLOWED_USERS;
  }
});

test("a write asks the same of both names", async () => {
  const ok = (h: Record<string, string>) => namesAllowed(new Headers(h), ask);
  assert.equal(await ok({ host: PORT, "x-forwarded-host": PORT }), true);
  assert.equal(await ok({ host: TAIL, "x-forwarded-host": TAIL }), true);
  assert.equal(await ok({ host: OTHER, "x-forwarded-host": PORT }), false);
  assert.equal(await ok({ host: PORT, "x-forwarded-host": OTHER }), false);
});

test("every answer says that only the dashboard itself may show it in a frame", () => {
  const config = readFileSync(new URL("../next.config.ts", import.meta.url), "utf8");
  assert.match(config, /async headers\(\) \{\s*return \[\{ source: "\/:path\*", headers: \[\{ key: "Content-Security-Policy", value: "frame-ancestors 'self'" \}\] \}\];/);
});
