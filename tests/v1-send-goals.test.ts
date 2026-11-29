// GET /v1/settings/send-goals: the owner's daily send goals for the agents (Peek is the one place they are kept), and how
// many people send, as a count. Any key with board:read; no key, or a key without it, is refused.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { mintKey } from "@/lib/api-keys";
import { memoryDb, type Db } from "@/lib/db";
import { addUser, createTenant, updateSettings } from "@/lib/tenants";

let current: Db;
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => current }));

const get = async (token?: string) => {
  const { GET } = await import("@/app/v1/settings/send-goals/route");
  return GET(new Request("http://peek.test/v1/settings/send-goals", { headers: token ? { authorization: `Bearer ${token}` } : {} }));
};

describe("GET /v1/settings/send-goals", () => {
  let tenantId = "";
  let token = "";
  beforeEach(async () => {
    current = await memoryDb();
    tenantId = (await createTenant(current, "Acme", "acme", { email: "o@acme.example", name: "Olu" })).tenant.id;
    token = (await mintKey(current, tenantId, "engine", ["board:read", "board:write"])).token;
  });

  it("the defaults before the owner sets anything; then the owner's numbers, when, and the people who send (not the owner, not the switched off)", async () => {
    expect(await (await get(token)).json()).toEqual({ email: 5, whatsapp: 3, changedAt: null, senders: 0 });
    await addUser(current, tenantId, "a@acme.example", "Ana");
    await addUser(current, tenantId, "b@acme.example", "Ben");
    const off = await addUser(current, tenantId, "c@acme.example", "Cy", "manager");
    await updateSettings(current, tenantId, () => ({ sendGoals: { email: 4, whatsapp: 3, changedAt: "2026-11-25T13:36:22.822Z" }, offTeamBoard: [off.id] }));
    const r = await get(token);
    expect(r.status).toBe(200);
    const body = await r.json();
    expect(body).toEqual({ email: 4, whatsapp: 3, changedAt: "2026-11-25T13:36:22.822Z", senders: 2 });
    expect(JSON.stringify(body)).not.toMatch(/Ana|Ben|acme\.example/);
  });

  it("no key, an unknown key or a key without board:read is refused", async () => {
    expect((await get()).status).toBe(401);
    expect((await get("peek_not-a-key")).status).toBe(401);
    const assets = (await mintKey(current, tenantId, "assets", ["assets:write"])).token;
    expect((await get(assets)).status).toBe(403);
  });
});
