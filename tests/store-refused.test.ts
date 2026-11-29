// When the file store answers but refuses (a full monthly allowance, a refused key, an outage), a photo read says so
// in a plain 503 instead of "no such photo", the agents' upload gets 503 store_refused, and the store's status is
// logged; a file truly missing is still 404. FILES_LOCAL=1 keeps files on this computer even where a bucket is set up.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { mintKey } from "@/lib/api-keys";
import { memoryDb, type Db } from "@/lib/db";
import { samples, leads } from "@/lib/db/schema";
import { refusalOf, StoreRefused } from "@/lib/storage";
import { createTenant } from "@/lib/tenants";

describe("a refusal", () => {
  it("is any answer but the file or 404, from the store's client or its own fetch", () => {
    expect(refusalOf({ $metadata: { httpStatusCode: 402 } })?.message).toMatch(/402.*monthly transfer allowance/);
    expect(refusalOf({ $metadata: { httpStatusCode: 403 } })?.storeStatus).toBe(403);
    expect(refusalOf(new StoreRefused(503))?.storeStatus).toBe(503);
    expect([refusalOf({ $metadata: { httpStatusCode: 404 } }), refusalOf(new Error("x")), refusalOf(null)]).toEqual([null, null, null]);
  });

  it("FILES_LOCAL=1 keeps files on this computer even with a bucket set up", async () => {
    vi.stubEnv("AWS_ACCESS_KEY_ID", "id");
    vi.stubEnv("AWS_SECRET_ACCESS_KEY", "secret");
    vi.stubEnv("AWS_ENDPOINT_URL_S3", "https://store.test");
    vi.stubEnv("AWS_REGION", "x");
    vi.stubEnv("FILES_LOCAL", "1");
    vi.resetModules();
    const { storage } = await import("@/lib/storage");
    expect((await storage())?.kind).toBe("local");
    vi.unstubAllEnvs();
  });
});

describe("a photo not in the Mac's folder", () => {
  it("is 404, not a server error", async () => {
    vi.resetModules();
    const d = await memoryDb();
    const t = await createTenant(d, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    const [lead] = await d.insert(leads).values({ tenantId: t.tenant.id, business: "Delta Deli" }).returning();
    const [s] = await d.insert(samples).values({ tenantId: t.tenant.id, leadId: lead.id, slug: "delta-deli", template: "t", photos: [{ name: "gone.webp", key: "samples/none/gone.webp", type: "image/webp", bytes: 10 }] as never }).returning();
    vi.stubEnv("FILES_LOCAL", "1");
    vi.stubEnv("FILES_DIR", "/tmp/peek-no-such-folder-for-this-test");
    const { samplePhotoBytes } = await import("@/lib/samples");
    expect(await samplePhotoBytes(d, t.tenant.id, s.id, "gone.webp")).toBeNull();
    vi.unstubAllEnvs();
  });
});

describe("a photo read and an upload while the store refuses", () => {
  let d: Db;
  let id = "";
  let token = "";
  let status = 402;
  beforeEach(async () => {
    vi.resetModules();
    d = await memoryDb();
    const t = await createTenant(d, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    const [lead] = await d.insert(leads).values({ tenantId: t.tenant.id, business: "Delta Deli" }).returning();
    const [s] = await d.insert(samples).values({ tenantId: t.tenant.id, leadId: lead.id, slug: "delta-deli", template: "t", photos: [{ name: "front.webp", key: "samples/x/front.webp", type: "image/webp", size: 10 }] as never }).returning();
    id = s.id;
    token = (await mintKey(d, t.tenant.id, "engine", ["board:read", "board:write"])).token;
    vi.doMock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => d }));
    vi.doMock("@/lib/guard", async () => ({ guard: async () => ({ who: { userId: t.owner.id, tenantId: t.tenant.id, role: "owner", acked: true, name: "Olu", email: "o@acme.example" } }) }));
    vi.doMock("@/lib/storage", async (orig) => {
      const real = await orig<typeof import("@/lib/storage")>();
      return { ...real, storage: async () => ({ kind: "s3", downloadUrl: async () => "https://store.test/front.webp", put: async () => { throw Object.assign(new Error("XML parse error"), { $metadata: { httpStatusCode: status } }); } }) };
    });
    vi.stubGlobal("fetch", async () => new Response(status === 404 ? "" : '{"message":"restricted"}', { status }));
  });
  afterEach(() => {
    vi.doUnmock("@/lib/db");
    vi.doUnmock("@/lib/guard");
    vi.doUnmock("@/lib/storage");
    vi.unstubAllGlobals();
  });

  it("the team's photo route answers 503 with the reason, and logs the store's status; a missing file stays 404", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const { GET } = await import("@/app/api/samples/[id]/photos/[name]/route");
    const ask = () => GET(new Request(`http://peek.test/api/samples/${id}/photos/front.webp`), { params: Promise.resolve({ id, name: "front.webp" }) });
    status = 402;
    const r = await ask();
    expect(r.status).toBe(503);
    expect(await r.text()).toMatch(/File storage refused \(status 402\)/);
    expect(log.mock.calls.flat().join(" ")).toMatch(/file store answered 402/);
    status = 404;
    expect((await ask()).status).toBe(404);
    log.mockRestore();
  });

  it("the agents' GET and PUT answer 503 store_refused with the reason", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    status = 402;
    const route = await import("@/app/v1/samples/[id]/photos/[name]/route");
    const auth = { authorization: `Bearer ${token}` };
    const get = await route.GET(new Request(`http://peek.test/v1/samples/${id}/photos/front.webp`, { headers: auth }), { params: Promise.resolve({ id, name: "front.webp" }) });
    expect(get.status).toBe(503);
    expect((await get.json()).error).toMatchObject({ code: "store_refused", message: expect.stringMatching(/402/) });
    const webp = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x10, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x20, 0, 0, 0, 0]);
    const put = await route.PUT(new Request(`http://peek.test/v1/samples/${id}/photos/back.webp`, { method: "PUT", headers: { ...auth, "content-type": "image/webp" }, body: webp }), { params: Promise.resolve({ id, name: "back.webp" }) });
    expect([put.status, (await put.json()).error?.code]).toEqual([503, "store_refused"]);
    log.mockRestore();
  });
});
