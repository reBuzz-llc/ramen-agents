// A person's notices under the bell: one per thing, updated rather than doubled, unread again when the words change; each
// person sees and marks only their own; inactive people and other companies get none. Invented people.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import Bell from "@/app/bell";
import { memoryDb, type Db } from "@/lib/db";
import { notifications, users } from "@/lib/db/schema";
import { markNoticesRead, noticesOf, notify, SHOWN, takeBack, unreadCount } from "@/lib/notifications";
import { addUser, createTenant } from "@/lib/tenants";
import { addTodo, tickTodo } from "@/lib/todo-notice";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: () => {} }), usePathname: () => "/" }));
let db: Db;
let t = "";
let owner = "";
let ann = "";
let bo = "";
let signedIn: Record<string, unknown> = {};
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => db }));
vi.mock("@/lib/guard", () => ({ guard: async () => ({ who: signedIn }) }));
vi.mock("@/lib/same-origin", () => ({ sameOrigin: () => true }));
const one = (userId: string, over: Record<string, unknown> = {}) => ({ userId, kind: "feedback" as const, title: "Feedback on your email to Shop", text: "Shorter", link: "/leads?lead=x", key: "k1", ...over });

beforeEach(async () => {
  db = await memoryDb();
  const c = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
  t = c.tenant.id;
  owner = c.owner.id;
  ann = (await addUser(db, t, "ann@acme.example", "Ann")).id;
  bo = (await addUser(db, t, "bo@acme.example", "Bo")).id;
});

describe("notices", () => {
  it("are one per key, updated when their words change and unread again, left alone when nothing changed", async () => {
    await notify(db, t, [one(ann)]);
    const first = (await noticesOf(db, t, ann)).items[0];
    await markNoticesRead(db, t, ann, [first.id]);
    await notify(db, t, [one(ann)]);
    expect(await unreadCount(db, t, ann)).toBe(0);
    await notify(db, t, [one(ann, { text: "Shorter, please" })]);
    const got = await noticesOf(db, t, ann);
    expect([got.items.length, got.unread, got.items[0].text, got.items[0].read]).toEqual([1, 1, "Shorter, please", false]);
  });

  it("are the person's own: another sees none and cannot mark them, and an inactive person gets none", async () => {
    await notify(db, t, [one(ann)]);
    expect((await noticesOf(db, t, bo)).items).toEqual([]);
    const id = (await noticesOf(db, t, ann)).items[0].id;
    await markNoticesRead(db, t, bo, [id, "not-an-id"]);
    expect(await unreadCount(db, t, ann)).toBe(1);
    await db.update(users).set({ active: false }).where(eq(users.id, bo));
    expect(await notify(db, t, [one(bo)])).toBe(0);
    const other = await createTenant(db, "Other", "other", { email: "x@other.example", name: "Oz" });
    expect(await notify(db, t, [one(other.owner.id)])).toBe(0);
  });

  it("show the newest twenty, keep an own address only as a link, and go after ninety days", async () => {
    for (let i = 0; i < SHOWN + 3; i++) await notify(db, t, [one(ann, { key: `k${i}`, title: `T${i}` })], new Date(Date.now() - (SHOWN + 3 - i) * 1000));
    const got = await noticesOf(db, t, ann);
    expect(got.items).toHaveLength(SHOWN);
    expect(got.items[0].title).toBe(`T${SHOWN + 2}`);
    expect(got.unread).toBe(SHOWN + 3);
    await notify(db, t, [one(bo, { link: "https://evil.example/" }), one(bo, { key: "k2", link: "//evil.example" })]);
    expect((await noticesOf(db, t, bo)).items.map((i) => i.link)).toEqual([null, null]);
    await db.update(notifications).set({ createdAt: new Date(Date.now() - 91 * 86_400_000) });
    await notify(db, t, [one(owner)]);
    expect((await db.select().from(notifications)).length).toBe(1);
  });

  it("are taken back while unread, by key or by a prefix, and stay once read", async () => {
    await notify(db, t, [one(ann, { key: "a:1" }), one(bo, { key: "a:2" }), one(ann, { key: "b" })]);
    await markNoticesRead(db, t, bo, [(await noticesOf(db, t, bo)).items[0].id]);
    expect(await takeBack(db, t, ["a:*"])).toBe(1);
    expect((await noticesOf(db, t, ann)).items.map((i) => i.title)).toHaveLength(1);
    expect((await noticesOf(db, t, bo)).items).toHaveLength(1);
    expect(await takeBack(db, t, ["%"])).toBe(0);
  });

  it("a to-do tells its person, and the owner when it is ticked", async () => {
    const n = await addTodo(db, t, { text: "Upload the files again", toUser: ann, toName: "Ann" });
    expect((await noticesOf(db, t, ann)).items[0]).toMatchObject({ kind: "todo", title: "A to-do for you", text: "Upload the files again" });
    expect(await unreadCount(db, t, owner)).toBe(0);
    await tickTodo(db, t, n.id, { userId: ann, name: "Ann" });
    expect((await noticesOf(db, t, owner)).items[0]).toMatchObject({ kind: "todo_done", title: "Ann ticked a to-do", link: "/settings/notice" });
    expect(await unreadCount(db, t, bo)).toBe(0);
  });

  it("the route reads and marks the signed-in person's own", async () => {
    await notify(db, t, [one(ann), one(bo)]);
    const { GET, POST } = await import("@/app/api/notifications/route");
    signedIn = { tenantId: t, userId: ann };
    const got = (await (await GET()).json()) as { items: { id: string }[]; unread: number };
    expect([got.items.length, got.unread]).toEqual([1, 1]);
    const post = (ids: unknown) => POST(new Request("http://x/api/notifications", { method: "POST", body: JSON.stringify({ ids }) }));
    expect((await post("x")).status).toBe(400);
    expect((await post(got.items.map((i) => i.id))).status).toBe(200);
    expect([await unreadCount(db, t, ann), await unreadCount(db, t, bo)]).toEqual([0, 1]);
  });

  it("the bell says how many are unread, and 99+ for many", () => {
    const html = (n: number) => renderToStaticMarkup(createElement(Bell, { unread: n }));
    expect(html(0)).toContain('aria-label="Notifications"');
    expect(html(0)).not.toContain("data-bell-count");
    expect(html(2)).toContain('aria-label="Notifications, 2 unread"');
    expect(html(120)).toContain("99+");
  });
});
