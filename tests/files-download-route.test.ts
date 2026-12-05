// The Files preview and Download when files are kept on this computer: a file whose bytes are not here yet answers a
// plain "copy pending" page (not a crash in the preview), and opens once the bytes are here. Invented files.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { memoryDb, type Db } from "@/lib/db";
import { finishUpload, startUpload } from "@/lib/files";
import { writeLocal } from "@/lib/storage";
import { createTenant } from "@/lib/tenants";

let current: Db;
let who = { tenantId: "", userId: "", name: "", role: "owner" as const };
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => current }));
vi.mock("@/lib/guard", () => ({ guard: async () => ({ who }) }));

describe("a file not on this computer yet", () => {
  beforeEach(async () => {
    process.env.FILES_DIR = mkdtempSync(path.join(tmpdir(), "peek-files-"));
    current = await memoryDb();
    const { tenant, owner } = await createTenant(current, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
    who = { tenantId: tenant.id, userId: owner.id, name: owner.name, role: "owner" };
  });

  it("previews as a plain copy-pending page, then opens once its bytes are here", async () => {
    const s = await startUpload(current, who.tenantId, who, { name: "Care Retainer.pdf", size: 9, type: "application/pdf", tag: "" });
    if (!s.ok) throw new Error(s.error);
    await writeLocal(s.file.key, new TextEncoder().encode("%PDF-1.4\n"));
    const f = await finishUpload(current, who.tenantId, s.file.id, who, 9);
    if (!f.ok) throw new Error(f.error);
    const { rm } = await import("node:fs/promises");
    await rm(path.join(process.env.FILES_DIR!, s.file.key));
    const { GET } = await import("@/app/api/files/[id]/download/route");
    const { GET: LOCAL } = await import("@/app/api/files/local/[id]/route");
    const ask = () => GET(new Request(`http://peek.test/api/files/${f.file.id}/download?inline=1`), { params: Promise.resolve({ id: f.file.id }) });
    const r = await ask();
    expect(r.status).toBe(409);
    const html = await r.text();
    expect(html).toContain("Care Retainer.pdf: copy pending");
    expect(html).toContain("upload it again");
    expect((await LOCAL(new Request(`http://peek.test/api/files/local/${f.file.id}?inline=1`), { params: Promise.resolve({ id: f.file.id }) })).status).toBe(404);
    await writeLocal(s.file.key, new TextEncoder().encode("%PDF-1.4\n"));
    const ok = await ask();
    expect(ok.status).toBe(302);
    expect(ok.headers.get("location")).toContain(`/api/files/local/${f.file.id}?inline=1`);
    const body = await LOCAL(new Request(`http://peek.test/api/files/local/${f.file.id}?inline=1`), { params: Promise.resolve({ id: f.file.id }) });
    expect(body.status).toBe(200);
    expect(body.headers.get("content-type")).toBe("application/pdf");
  });
});
