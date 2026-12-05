// The publish list names a page's own photos by their keyed address on this site, which answers wherever the files are
// kept (here: this computer's folder); a page that is down lists none, and neither keeps the other from being read.
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryDb, type Db } from "@/lib/db";
import { samples } from "@/lib/db/schema";
import { writeLead } from "@/lib/leads";
import { ALL_CHECKS } from "@/lib/sample-photo-checks";
import { publishQueue, putSamplePhoto, reportPublish, reviewSample, sampleFooter, saveDraft, setPhotoChecks } from "@/lib/samples";
import { localPath, storage } from "@/lib/storage";
import { createTenant } from "@/lib/tenants";

let db: Db;
let t = "";
let olu: { name: string; userId: string };
let photo: Buffer;
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => db }));
vi.mock("@/lib/board-api", async (orig) => ({
  ...(await orig<typeof import("@/lib/board-api")>()),
  // the key's own check has its tests; here: no key, 401
  keyed: async (req: Request, scope: string) => (req.headers.get("authorization") === "Bearer k" && scope === "board:write" ? { d: db, key: { tenantId: t, id: "k", name: "engine" } } : { res: new Response(null, { status: 401 }) }),
}));

async function live(business: string) {
  const made = await writeLead(db, t, {}, { business, industry: "Restaurant", location: "Astoria, NY", whatsapp: "https://wa.me/17185550100", package: "Starter Website" }, { kind: "person", ...olu }, { create: true });
  if (!made.ok) throw new Error(made.message);
  const lead = String(made.lead.id);
  const page = (b: string) => `<!doctype html><html lang="en"><head><title>G</title></head><body><h1>${business}</h1>${b}${sampleFooter(business, "")}</body></html>`;
  const first = await saveDraft(db, t, lead, "eat", undefined, "Site Builder", async () => "", { html: page("<p>v1</p>") });
  const st = await storage();
  for (const n of ["a.webp", "b.webp", "spare.webp"]) await putSamplePhoto(db, t, first.id, n, photo, { guest: true, dish: "Galbi", by: "engine" }, st);
  const s = await saveDraft(db, t, lead, "eat", undefined, "Site Builder", async () => "", { html: page(`<img src="photos/a.webp" alt="a"><img src="photos/b.webp" alt="b">`) });
  for (const n of ["a", "b"]) await setPhotoChecks(db, t, s.id, n, ALL_CHECKS);
  await reviewSample(db, t, s.id, "approve", olu, "", null);
  await db.update(samples).set({ status: "live", url: "https://x.pages.dev/gamma/", publishedAt: new Date() }).where(eq(samples.id, s.id));
  return s.id;
}
const item = async (id: string) => (await publishQueue(db, t)).find((i) => i.id === id);
/** What the publisher does with a link: this site's address and the key. */
async function read(url: string, key = "k") {
  const m = /^\/v1\/samples\/([0-9a-f-]{36})\/photos\/([a-z0-9._-]+)$/.exec(url);
  if (!m) throw new Error(`not a photo address: ${url}`);
  const { GET } = await import("@/app/v1/samples/[id]/photos/[name]/route");
  return GET(new Request(`http://x${url}`, { headers: { authorization: `Bearer ${key}` } }), { params: Promise.resolve({ id: m[1], name: m[2] }) });
}

describe("the publish list's photos", () => {
  beforeEach(async () => {
    process.env.FILES_DIR = mkdtempSync(path.join(tmpdir(), "peek-links-"));
    photo = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#a53" } }).webp().toBuffer();
    db = await memoryDb();
    const c = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    t = c.tenant.id;
    olu = { name: "Olu", userId: c.owner.id };
  });

  it("are the used ones, each at its keyed address, and the page points at the same files", async () => {
    const id = await live("Gamma Grill");
    const i = (await item(id))!;
    expect(i.assets).toEqual([{ path: "assets/1.webp", url: `/v1/samples/${id}/photos/a.webp` }, { path: "assets/2.webp", url: `/v1/samples/${id}/photos/b.webp` }]);
    expect(i.html).toContain("assets/1.webp");
    expect(i.html).not.toContain("photos/a.webp");
    for (const a of i.assets) {
      const r = await read(a.url);
      expect([r.status, r.headers.get("content-type")]).toEqual([200, "image/webp"]);
      expect(Buffer.from(await r.arrayBuffer()).equals(photo)).toBe(true);
    }
    expect((await read(i.assets[0].url, "wrong")).status).toBe(401);
  });

  it("answer 404 while a photo's file is not here, so the publisher holds the page rather than putting it up without", async () => {
    const id = await live("Gamma Grill");
    await rm(localPath(`samples/${id}/photos/b.webp`));
    const i = (await item(id))!;
    expect(i.assets).toHaveLength(2);
    expect([(await read(i.assets[0].url)).status, (await read(i.assets[1].url)).status]).toEqual([200, 404]);
  });

  it("an Approve makes no copies: every picture of the approved page is on the list with a link that reads", async () => {
    const id = await live("Gamma Grill");
    await db.update(samples).set({ status: "approved", url: "", publishedAt: null }).where(eq(samples.id, id)); // as Approve left it
    const [row] = await db.select().from(samples).where(eq(samples.id, id));
    expect([row.approvedVersion, row.assets]).toEqual([row.version, []]);
    const i = (await item(id))!;
    expect(i.status).toBe("approved");
    const shown = [...i.html.matchAll(/<img[^>]+src="([^"]+)"/g)].map((m) => m[1]);
    expect(shown.sort()).toEqual(i.assets.map((a) => a.path).sort());
    for (const a of i.assets) expect((await read(a.url)).status).toBe(200);
  });

  it("an Approve refuses a page with an outside picture, the only kind that was ever copied", async () => {
    const id = await live("Gamma Grill");
    const [row] = await db.select().from(samples).where(eq(samples.id, id));
    await db.update(samples).set({ status: "draft", html: row.html.replace("photos/a.webp", "https://lh3.googleusercontent.com/p/abc") }).where(eq(samples.id, id));
    await expect(reviewSample(db, t, id, "approve", olu, "", null)).rejects.toThrow(/not uploaded through Peek/);
  });

  it("a take-down: listed with its address, no page and no photos to read, even with its files gone; a live page beside it keeps its own; off the list once reported", async () => {
    const down = await live("Gamma Grill");
    const up = await live("Delta Deli");
    await reviewSample(db, t, down, "takedown", olu, "closed", null);
    for (const n of ["a", "b"]) await rm(localPath(`samples/${down}/photos/${n}.webp`));
    expect(await item(down)).toMatchObject({ status: "taken_down", url: "https://x.pages.dev/gamma/", html: "", pages: [], assets: [] });
    expect((await item(up))!.assets.map((a) => a.url)).toEqual([`/v1/samples/${up}/photos/a.webp`, `/v1/samples/${up}/photos/b.webp`]);
    await reportPublish(db, t, down, "unpublished", "");
    expect(await item(down)).toBeUndefined();
  });
});
