// A to-do notice: shown to the one person it is to, until they tick it; the tick records who and when; nobody else can
// tick it or see it; the same upload again fills in a file whose bytes are missing. Invented people and files.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtempSync } from "node:fs";
import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import TodoNotice from "@/app/todo-notice";
import { memoryDb, type Db } from "@/lib/db";
import { files, tenants, type TenantSettings } from "@/lib/db/schema";
import { finishUpload, listFiles, refillFile, startUpload } from "@/lib/files";
import { localPath, readLocal, writeLocal } from "@/lib/storage";
import { addUser, createTenant, updateSettings } from "@/lib/tenants";
import { addTodo, allTodos, clearTodo, personNamed, setTodoLead, todoFromFile, todosFor, tickTodo } from "@/lib/todo-notice";

let db: Db;
let t = "";
let ann = "";
let bo = "";
let signedIn: Record<string, unknown> = {};
vi.mock("@/lib/db", async (orig) => ({ ...(await orig<typeof import("@/lib/db")>()), db: async () => db }));
vi.mock("@/lib/guard", () => ({ guard: async () => ({ who: signedIn }) }));
vi.mock("@/lib/same-origin", () => ({ sameOrigin: () => true }));

const settings = async () => (await db.select({ s: tenants.settings }).from(tenants).where(eq(tenants.id, t)))[0].s as TenantSettings;

beforeEach(async () => {
  db = await memoryDb();
  const c = await createTenant(db, "Acme", "acme", { email: "o@acme.example", name: "Olu" });
  t = c.tenant.id;
  ann = (await addUser(db, t, "ann@acme.example", "Ann Lee")).id;
  bo = (await addUser(db, t, "bo@acme.example", "Bo Ray")).id;
});

describe("a to-do notice", () => {
  it("is on the pages of the person it is to only, until they tick it; the tick records who and when", async () => {
    const n = await addTodo(db, t, { text: "Upload the files again", toUser: ann, toName: "Ann Lee" });
    expect(todosFor(await settings(), ann)).toEqual([{ id: n.id, text: "Upload the files again", link: null, lead: null }]);
    expect(todosFor(await settings(), bo)).toEqual([]);
    expect(await tickTodo(db, t, n.id, { userId: bo, name: "Bo Ray" })).toBe(false); // not theirs
    expect(todosFor(await settings(), ann)).toHaveLength(1);
    const at = new Date("2026-12-01T09:00:00Z");
    expect(await tickTodo(db, t, n.id, { userId: ann, name: "Ann Lee" }, at)).toBe(true);
    expect(todosFor(await settings(), ann)).toEqual([]);
    expect(allTodos(await settings())[0]).toMatchObject({ doneBy: "Ann Lee", doneAt: at.toISOString() });
    expect(await tickTodo(db, t, n.id, { userId: ann, name: "Ann Lee" })).toBe(false); // ticked once
  });

  it("keeps several, is kept apart from the team notice, and is taken off by its id", async () => {
    await updateSettings(db, t, () => ({ teamNotice: { id: "x", text: "Hi all", setAt: "" } }));
    const a = await addTodo(db, t, { text: "One", toUser: ann, toName: "Ann" });
    const b = await addTodo(db, t, { text: "Two", toUser: ann, toName: "Ann" });
    expect(todosFor(await settings(), ann).map((x) => x.text)).toEqual(["One", "Two"]);
    expect(await clearTodo(db, t, a.id)).toBe(true);
    expect(await clearTodo(db, t, a.id)).toBe(false);
    expect((await settings()).teamNotice?.text).toBe("Hi all");
    expect(todosFor(await settings(), ann).map((x) => x.id)).toEqual([b.id]);
  });

  it("the check box route ticks only the signed-in person's own, and says who and when", async () => {
    const n = await addTodo(db, t, { text: "One", toUser: ann, toName: "Ann" });
    const { POST } = await import("@/app/api/todo-notice/done/route");
    const ask = (id: string) => POST(new Request("http://x/api/todo-notice/done", { method: "POST", body: JSON.stringify({ id }) }));
    signedIn = { tenantId: t, userId: bo, name: "Bo Ray", email: "bo@acme.example", settings: {} };
    expect((await ask(n.id)).status).toBe(409);
    signedIn = { tenantId: t, userId: ann, name: "Ann Lee", email: "ann@acme.example", settings: {} };
    const r = await ask(n.id);
    expect([r.status, ((await r.json()) as { by: string }).by]).toEqual([200, "Ann Lee"]);
    expect((await ask(n.id)).status).toBe(409);
  });

  it("finds the one person a file names, refuses a bad file, and shows its text as text with a check box", async () => {
    expect(await personNamed(db, t, "ann")).toMatchObject({ id: ann });
    expect(await personNamed(db, t, "BO@acme.example")).toMatchObject({ id: bo });
    expect(await personNamed(db, t, "nobody")).toBeNull();
    await addUser(db, t, "ann2@acme.example", "Ann Two");
    expect(await personNamed(db, t, "ann")).toBeNull(); // two people: say which
    expect(todoFromFile("To: Ann\nUpload <b>it</b>\n")).toEqual({ to: "Ann", text: "Upload <b>it</b>" });
    expect(todoFromFile("Upload it")).toHaveProperty("problem");
    expect(todoFromFile("To: Ann\nTo: Bo\nx")).toHaveProperty("problem");
    const html = renderToStaticMarkup(createElement(TodoNotice, { id: "i", text: "Upload <b>it</b>", link: null }));
    expect(html).toContain("Upload &lt;b&gt;it&lt;/b&gt;");
    expect(html).toContain('type="checkbox"');
    expect(html).not.toMatch(/Ticked by/);
  });
});

describe("a to-do about a lead", () => {
  const L = "0f0e0d0c-0b0a-4a0b-8c0d-0e0f0a0b0c0d";
  it("carries Open lead from a Lead: line, from a link to the lead, or set later; never from a bad id", async () => {
    expect(todoFromFile(`To: Ann\nLead: ${L.toUpperCase()}\nFill its phone`)).toEqual({ to: "Ann", text: "Fill its phone", lead: L });
    expect(todoFromFile("To: Ann\nLead: not-an-id\nx")).toHaveProperty("problem");
    expect(todoFromFile(`To: Ann\nLead: ${L}\nLead: ${L}\nx`)).toHaveProperty("problem");
    const a = await addTodo(db, t, { text: "Fill its phone", lead: L, toUser: ann, toName: "Ann" });
    const b = await addTodo(db, t, { text: "See this one", link: `https://peek.example/leads?lead=${L}`, toUser: ann, toName: "Ann" });
    const c = await addTodo(db, t, { text: "And this", link: `https://peek.example/leads/${L}`, toUser: ann, toName: "Ann" });
    const d = await addTodo(db, t, { text: "No lead here", link: "https://peek.example/samples", toUser: ann, toName: "Ann" });
    const mine = () => settings().then((s) => Object.fromEntries(todosFor(s, ann).map((x) => [x.id, x.lead])));
    expect(await mine()).toEqual({ [a.id]: L, [b.id]: L, [c.id]: L, [d.id]: null });
    expect(await setTodoLead(db, t, d.id, "junk")).toBe(false);
    expect(await setTodoLead(db, t, "no-such-id", L)).toBe(false);
    expect(await setTodoLead(db, t, d.id, L)).toBe(true);
    expect((await mine())[d.id]).toBe(L);
    expect(await setTodoLead(db, t, d.id, "")).toBe(true);
    expect((await mine())[d.id]).toBeNull();
    await tickTodo(db, t, a.id, { userId: ann, name: "Ann" });
    expect(await setTodoLead(db, t, a.id, L)).toBe(false); // ticked: left as it was
  });
  it("shows Open lead as a link to that lead, and not the raw address of the same lead beside it", () => {
    const html = renderToStaticMarkup(createElement(TodoNotice, { id: "i", text: "Fill its phone", link: `https://peek.example/leads?lead=${L}`, lead: L }));
    expect(html).toContain("data-open-lead");
    expect(html).toContain(`href="/leads?lead=${L}"`);
    expect(html).toContain(">Open lead<");
    expect(html).not.toContain("peek.example");
    const other = renderToStaticMarkup(createElement(TodoNotice, { id: "i", text: "x", link: "https://peek.example/files", lead: L }));
    expect(other).toContain("peek.example/files");
    expect(renderToStaticMarkup(createElement(TodoNotice, { id: "i", text: "x", link: null }))).not.toContain("Open lead");
  });
});

describe("the same file uploaded again", () => {
  const who = { userId: "", name: "Ann", role: "member" as const };
  const put = async (name: string, body: string) => {
    const s = await startUpload(db, t, who, { name, size: body.length, type: "application/pdf" });
    if (!s.ok) throw new Error(s.error);
    await writeLocal(s.file.key, new TextEncoder().encode(body));
    return s.file;
  };
  const bytes = { read: (k: string) => readLocal(k).then((b) => new Uint8Array(b), () => null), write: writeLocal, remove: (k: string) => rm(localPath(k), { force: true }) };
  const done = async (id: string, len: number) => (await refillFile(db, t, id, who, bytes)) ?? (await finishUpload(db, t, id, who, len));
  const names = async () => (await listFiles(db, t)).map((f) => f.id);
  beforeEach(() => {
    process.env.FILES_DIR = mkdtempSync(path.join(tmpdir(), "peek-todo-"));
    who.userId = ann;
  });

  it("fills in the older file whose bytes are missing, which stays the one its leads hold", async () => {
    const first = await put("Brochure.pdf", "%PDF-1 aaaa");
    await finishUpload(db, t, first.id, who, 11);
    await rm(localPath(first.key)); // only in the bucket, as after the move
    who.userId = bo; // someone else uploads it again
    const again = await put("brochure.PDF", "%PDF-1 aaaa");
    const r = await done(again.id, 11);
    expect(r).toMatchObject({ id: first.id });
    expect(await names()).toEqual([first.id]);
    expect(new TextDecoder().decode(await readLocal(first.key))).toBe("%PDF-1 aaaa");
    await expect(readLocal(again.key)).rejects.toThrow();
    expect(await db.select().from(files).where(eq(files.id, again.id))).toEqual([]);
  });

  it("is dropped when the same bytes are already here, so the copy from the bucket and the upload make one file", async () => {
    const first = await put("Brochure.pdf", "%PDF-1 aaaa");
    await finishUpload(db, t, first.id, who, 11);
    const again = await put("Brochure.pdf", "%PDF-1 aaaa");
    await done(again.id, 11);
    expect(await names()).toEqual([first.id]);
  });

  it("stays a file of its own when the name or the bytes differ, even at the same size", async () => {
    const first = await put("Brochure.pdf", "%PDF-1 aaaa");
    await finishUpload(db, t, first.id, who, 11);
    const other = await put("Brochure.pdf", "%PDF-1 bbbb");
    expect((await done(other.id, 11)) as { ok?: boolean }).toHaveProperty("ok", true);
    const renamed = await put("Brochure 2.pdf", "%PDF-1 aaaa");
    await done(renamed.id, 11);
    expect((await names()).length).toBe(3);
  });
});
