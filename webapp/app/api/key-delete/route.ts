import { mkdir, readdir, rename } from "node:fs/promises";
import path from "node:path";
import { homedir } from "node:os";
import { BOTS_DIR, CODE_ROOT, listBots } from "@/lib/bots";
import { inUseRefusal, keyUsers } from "@/lib/key-users";
import { KEYS_DIR } from "@/lib/keys";
import { keyOverview } from "@/lib/key-overview";
import { sameOrigin } from "@/lib/same-origin";

export async function POST(req: Request) {
  if (!(await sameOrigin(req))) return Response.json({ error: "forbidden" }, { status: 403 });
  const b = (await req.json().catch(() => null)) as { name?: unknown; confirm?: unknown } | null;
  const name = typeof b?.name === "string" ? b.name : "";
  if (!/^[a-z0-9][a-z0-9._-]{0,60}$/.test(name)) return Response.json({ error: "no such key" }, { status: 400 });
  if (b?.confirm !== name) return Response.json({ error: `type ${name} exactly to delete it` }, { status: 400 });
  const file = (await readdir(/*turbopackIgnore: true*/ KEYS_DIR).catch(() => [] as string[])).find((f) => f === `${name}.key` || f === `${name}.json`);
  if (!file) return Response.json({ error: `no ${name} key on this Mac` }, { status: 404 });
  const users = (await keyUsers([name], BOTS_DIR, CODE_ROOT, homedir())).get(name) ?? [];
  const refusal = inUseRefusal(name, users);
  if (refusal) return Response.json({ error: refusal }, { status: 409 });
  const row = (await keyOverview(await listBots())).rows.find((r) => r.name === name);
  if (row && row.kind === "AI model" && row.usedBy.length)
    return Response.json({ error: `${name} is in the chain of ${row.usedBy.length} running bot${row.usedBy.length === 1 ? "" : "s"} (${row.usedBy.join(", ")}): take it out of the chain first, then delete` }, { status: 409 });
  const bin = path.join(KEYS_DIR, "deleted");
  await mkdir(/*turbopackIgnore: true*/ bin, { recursive: true, mode: 0o700 });
  const d = new Date();
  const stamp = new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 19).replace(/[-:T]/g, "");
  await rename(/*turbopackIgnore: true*/ path.join(KEYS_DIR, file), path.join(bin, `${file}.${stamp}`));
  return Response.json({ ok: true, moved: `common-data/keys/deleted/${file}.${stamp}` }, { headers: { "cache-control": "no-store" } });
}
