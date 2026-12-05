// Settings as a section: the pages per role, /settings's redirect, where a form comes back to, the
// API keys page's mint and revoke, and Appearance's attributes on <html>.
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { GET as settingsGet } from "@/app/settings/route";
import { defaultScopes, keyFor, listKeys, replaceKey, revokeKey } from "@/lib/api-keys";
import { htmlAttrs } from "@/lib/appearance";
import { memoryDb } from "@/lib/db";
import { sectionOf, SETTINGS, settingsFor, settingsTitle } from "@/lib/settings-nav";
import { createTenant } from "@/lib/tenants";

const src = (f: string) => readFileSync(path.join(process.cwd(), f), "utf8");

describe("the Settings section", () => {
  it("one page per kind, in nav order; API keys only for the owner; Notion is no page of its own", () => {
    expect(SETTINGS.map((p) => p.slug)).toEqual(["company", "people", "rates", "keys", "my-view", "appearance", "notice", "treasure-hunt"]); // Notice: the owner's only. Treasure Hunt: the owner's, where the build turns it on
    expect(settingsFor("owner").map((p) => p.slug)).toEqual(["company", "people", "rates", "keys", "my-view", "appearance", "notice"]);
    expect(settingsFor("manager").map((p) => p.slug)).toEqual(["company", "people", "rates", "my-view", "appearance"]);
    expect(settingsFor("member").map((p) => p.slug)).toEqual(["company", "people", "rates", "my-view", "appearance"]);
  });
  it("every page exists, has the section head and its own tab title", () => {
    for (const p of SETTINGS) {
      const f = `app/settings/${p.slug}/page.tsx`;
      // Treasure Hunt is the owner's own page: a copy without it (the public starter's) has no file and no menu entry
      if (p.slug === "treasure-hunt" && !existsSync(f)) continue;
      expect(existsSync(f), f).toBe(true);
      expect(src(f)).toContain(`settingsTitle("${p.slug}")`);
      expect(src(f)).toContain(`<SectionHead slug="${p.slug}"`);
      expect(src(f)).toContain(`pageMe("/settings/${p.slug}")`);
    }
    expect(settingsTitle("keys")).toBe("API keys · Settings · Productive Peek");
  });
  it("the owner-only pages refuse other roles", () => {
    expect(src("app/settings/keys/page.tsx")).toMatch(/if \(!can\(who\.role, "keys\.manage"\)\) notFound\(\)/);
  });
  it("/settings redirects to the first page with a real redirect, keeping a message", () => {
    const r = settingsGet(new Request("http://peek.test/settings"));
    expect(r.status).toBe(307);
    expect(r.headers.get("location")).toBe("http://peek.test/settings/company");
    const m = settingsGet(new Request("http://peek.test/settings?msg=Role%20changed."));
    expect(m.headers.get("location")).toBe("http://peek.test/settings/company?msg=Role+changed.");
    expect(existsSync("app/settings/page.tsx")).toBe(false);
  });
  it("a form comes back to the page its action lives on", () => {
    expect(["rates", "points", "personGoals", "sendGoals", "timezone", "role", "memberRate", "updates", "keyResults"].map(sectionOf)).toEqual(["rates", "rates", "rates", "company", "company", "people", "people", "company", "company"]);
    // Notion is gone, its panel, its forms and /settings/board with it
    expect(existsSync("app/settings/board/route.ts")).toBe(false);
    expect(existsSync("app/settings/notion-archive.tsx")).toBe(false);
    expect(src("app/api/settings/route.ts")).toContain("`/settings/${sectionOf(action)}`");
  });
  it("the nav marks the page you are on, and the left nav shows from 1024 px", () => {
    const nav = src("app/settings/settings-nav.tsx");
    expect(nav).toMatch(/aria-current=\{on\(p\.slug\) \? "page" : undefined\}/);
    expect(nav).toMatch(/hidden lg:block/);
    expect(nav).toMatch(/lg:hidden/);
  });
  it("Guide, Team and Privacy live under /settings, in its frame for a signed-in person; the old addresses move there", () => {
    for (const [old, now] of [["guide", "guide"], ["family", "team"], ["privacy", "privacy"]]) {
      expect(src("next.config.ts")).toContain(`{ source: "/${old}", destination: "/settings/${now}", permanent: true }`);
      expect(existsSync(`app/${old}/page.tsx`)).toBe(false);
      expect(existsSync(`app/settings/${now}/page.tsx`)).toBe(true);
      expect(existsSync(`app/${old}/layout.tsx`)).toBe(false);
    }
    const layout = src("app/settings/layout.tsx");
    expect(layout).toContain("who?.acked ? <SettingsFrame");
    expect(layout).not.toContain("pageMe("); // a visitor still opens Guide and Privacy from the sign-in page
    // (a page the public copy leaves out is not there to check)
    for (const f of ["company", "people", "rates", "keys", "my-view", "appearance", "notice", "treasure-hunt", "team"].filter((x) => existsSync(`app/settings/${x}/page.tsx`))) expect(src(`app/settings/${f}/page.tsx`)).toContain("pageMe(");
    expect(src("app/settings/settings-nav.tsx")).toMatch(/aria-current=\{here\(l\.href\) \? "page" : undefined\}/);
  });
});

describe("API keys from Settings", () => {
  it("a name starts with the scripts' scopes", () => {
    expect([defaultScopes("dashboard"), defaultScopes("validator"), defaultScopes("engine")]).toEqual([["board:read"], ["board:read", "board:write", "board:validate"], ["board:read", "board:write"]]);
  });
  it("making a key for a name revokes its earlier one; revoke works on the company's own keys only", async () => {
    const db = await memoryDb();
    const { tenant } = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "O" });
    const other = await createTenant(db, "Bravo", "bravo", { email: "o@bravo.example", name: "B" });
    const first = await replaceKey(db, tenant.id, "engine", ["board:read", "board:write"]);
    expect(first.revoked).toBe(0);
    const second = await replaceKey(db, tenant.id, "engine", ["board:read"]);
    expect(second.revoked).toBe(1);
    expect(await keyFor(db, `Bearer ${first.token}`)).toBeNull();
    expect(await keyFor(db, `Bearer ${second.token}`)).toMatchObject({ name: "engine", scopes: ["board:read"] });
    const list = await listKeys(db, tenant.id);
    expect(list.map((k) => [k.name, !!k.revokedAt])).toEqual([
      ["engine", false],
      ["engine", true],
    ]);
    expect(JSON.stringify(list)).not.toContain(second.token);
    expect(await revokeKey(db, other.tenant.id, second.id)).toBe(false);
    expect(await keyFor(db, `Bearer ${second.token}`)).not.toBeNull();
    expect(await revokeKey(db, tenant.id, second.id)).toBe(true);
    expect(await revokeKey(db, tenant.id, second.id)).toBe(false);
    expect(await keyFor(db, `Bearer ${second.token}`)).toBeNull();
  });
  it("the routes are the owner's, same-origin only", () => {
    for (const f of ["app/api/keys/route.ts", "app/api/keys/[id]/route.ts"]) {
      expect(src(f)).toContain('guard("keys.manage")');
      expect(src(f)).toContain("sameOrigin(req)");
    }
  });
});

describe("Appearance", () => {
  it("puts the chosen theme and text size on <html>, nothing for the defaults or junk", () => {
    expect(htmlAttrs(undefined, undefined)).toEqual({});
    expect(htmlAttrs("system", "standard")).toEqual({});
    expect(htmlAttrs("dark", "large")).toEqual({ "data-theme": "dark", "data-text": "large" });
    expect(htmlAttrs("light", "huge")).toEqual({ "data-theme": "light" });
    expect(htmlAttrs("<x>", undefined)).toEqual({});
  });
});
