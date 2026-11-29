// Run: npm test. Every page a link names is in this tree: the static href="/..." links in app/ and this install's
// own nav items (lib/ext-nav.ts). In the public starter the same test runs on its own tree, so no link points at a page
// that did not ship.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it
import { BOX_LINKS, EXTRA_NAV, EXTRA_SETTINGS } from "../lib/ext-nav.ts";
// @ts-expect-error TS5097 -- as above
import { TAB_PATH } from "../lib/work-plan-rows.ts";

const APP = path.join(import.meta.dirname, "..", "app");
const files = (dir: string): string[] => readdirSync(dir).flatMap((f) => (statSync(path.join(dir, f)).isDirectory() ? files(path.join(dir, f)) : [path.join(dir, f)]));
/** A path has a page when app/<path>/page.tsx is there, or a dynamic folder ([x]) takes its part, or a route answers it. */
function served(href: string): boolean {
  const parts = href.split(/[?#]/)[0].replace(/\/$/, "").split("/").filter(Boolean);
  const walk = (dir: string, i: number): boolean => {
    if (i === parts.length) return ["page.tsx", "route.ts"].some((f) => existsSync(path.join(dir, f)));
    if (!existsSync(dir)) return false;
    const kids = readdirSync(dir).filter((d) => statSync(path.join(dir, d)).isDirectory());
    const groups = kids.filter((d) => /^\(.+\)$/.test(d)).some((g) => walk(path.join(dir, g), i));
    return groups || kids.filter((d) => d === parts[i] || /^\[.+\]$/.test(d)).some((d) => walk(path.join(dir, d), i + 1));
  };
  return walk(APP, 0);
}

test("every internal link in app/ and lib/, and every extra nav item, settings page and box link, names a page in this tree", () => {
  const hrefs = new Set<string>([...EXTRA_NAV, ...EXTRA_SETTINGS, ...BOX_LINKS].map((n: { href: string }) => n.href));
  // every internal address in app/ and lib/: an href attribute, an href: field, a Link, a router push, a fetch of a page
  for (const f of [...files(APP), ...files(path.join(APP, "..", "lib"))].filter((x) => /\.(ts|tsx)$/.test(x))) {
    const text = readFileSync(f, "utf8");
    for (const m of text.matchAll(/(?:href\s*[=:]\s*\{?\s*|push\(\s*|replace\(\s*)["'`](\/[a-z0-9/_#?=&.-]*)/gi)) hrefs.add(m[1]);
  }
  const missing = [...hrefs].filter((h) => !h.startsWith("/api/") && !served(h));
  assert.deepEqual(missing, []);
  assert.ok(hrefs.size > 10, "the scan found the links");
});

test("an own nav entry that replaces a main tab names a tab that exists, and one only on the wide top bar is in the menu", () => {
  for (const n of EXTRA_NAV as { href: string; wide?: true; menu?: string; replaces?: string }[]) {
    if (n.replaces) assert.ok((Object.values(TAB_PATH) as string[]).includes(n.replaces), `${n.href} replaces a main tab`);
    if (n.wide) assert.ok(n.menu, `${n.href} is also in the profile menu, so a phone reaches it`);
  }
});

