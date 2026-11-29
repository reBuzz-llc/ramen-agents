import { rename, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { BOTS_DIR, listBots } from "@/lib/bots";
import { KEY_CHECKS } from "@/lib/key-checks";
import { mayChat } from "@/lib/key-no-bill";
import { cleanKey, findProvider, KEYS_DIR, providerCatalog, readSavedKey, testKey, type ProviderInfo } from "@/lib/keys";
import { sameOrigin } from "@/lib/same-origin";

const lastTest = new Map<string, number>();
const TESTS = () => path.join(/*turbopackIgnore: true*/ BOTS_DIR, "common-data", "shared-state", "key-tests.json");

/** The last test per key, so All keys can say a key answers now although the bots' last call failed (never the key). */
async function remember(name: string, r: { ok: boolean; level: string; message: string }) {
  const d = new Date();
  const at = new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19);
  let all: Record<string, unknown> = {};
  try {
    all = JSON.parse(await readFile(/*turbopackIgnore: true*/ TESTS(), "utf8"));
  } catch {
    /* first test */
  }
  all[name] = { at, ok: r.ok, level: r.level, message: r.message.slice(0, 300) };
  const tmp = `${TESTS()}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(/*turbopackIgnore: true*/ tmp, JSON.stringify(all, null, 1), "utf8");
  await rename(/*turbopackIgnore: true*/ tmp, TESTS());
}

export async function POST(req: Request) {
  if (!(await sameOrigin(req))) return Response.json({ error: "forbidden" }, { status: 403 });
  const b = (await req.json().catch(() => null)) as { name?: unknown } | null;
  const name = typeof b?.name === "string" ? b.name : "";
  if (!/^[a-z0-9-]{2,40}$/.test(name)) return Response.json({ error: "no such provider" }, { status: 400 });
  if (Date.now() - (lastTest.get(name) ?? 0) < 5000) return Response.json({ error: "one test every few seconds" }, { status: 429 });
  lastTest.set(name, Date.now());
  let entry: ProviderInfo | null = null;
  let inChain = false;
  for (const bot of await listBots()) {
    const cat = await providerCatalog(bot).catch(() => null);
    if (!cat) continue;
    const live = cat.chain.find((p) => p.name === name);
    if (live) {
      entry = live;
      inChain = true;
      break;
    }
    entry ??= findProvider(cat, name);
  }
  if (entry) {
    const key = await readSavedKey(entry);
    if (!key) return Response.json({ ok: false, level: "error", message: `No key saved for ${name}: add one with Add key on its row, or under Finds.` });
    const result = await testKey(entry, key, { mayChat: mayChat(entry, inChain) });
    if (result.level !== "untested") await remember(name, result).catch(() => {});
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  }
  // a key the bots do not call as a chain model: its own small check, when there is one (lib/key-checks.ts)
  const check = KEY_CHECKS[name];
  if (check) {
    const key = cleanKey(await readFile(/*turbopackIgnore: true*/ path.join(KEYS_DIR, `${name}.key`), "utf8").catch(() => ""));
    if (!key) return Response.json({ ok: false, level: "error", message: `No key saved for ${name}: paste one first.` });
    const result = await check(key).catch((e: unknown) => ({ ok: false, level: "error" as const, message: `Could not reach ${name}: ${e instanceof Error ? e.name : "network error"}` }));
    if (result.level !== "untested") await remember(name, result).catch(() => {});
    return Response.json(result, { headers: { "cache-control": "no-store" } });
  }
  return Response.json({ ok: false, level: "error", message: `${name} has no free check here.` });
}
