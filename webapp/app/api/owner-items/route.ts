import path from "node:path";
import { BOTS_DIR } from "@/lib/bots";
import { writeSection } from "@/lib/ceo-changes";
import { sameOrigin } from "@/lib/same-origin";
import { currentIdentity } from "@/lib/identity";
import { markItemDone, ownerItems } from "@/lib/owner-items";

export async function POST(req: Request) {
  if (!(await sameOrigin(req))) return Response.json({ error: "forbidden" }, { status: 403 });
  let body: { id?: unknown; revert?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ error: "expected JSON" }, { status: 400 });
  }
  if (typeof body.id !== "string" || !body.id) return Response.json({ error: "expected {id}" }, { status: 400 });
  try {
    const item = (await ownerItems()).find((i) => i.id === body.id);
    if (body.revert === true) {
      if (!item?.persona) return Response.json({ error: "no persona section to revert on this item" }, { status: 409 });
      const { bot, section, before } = item.persona;
      const err = await writeSection(path.join(BOTS_DIR, bot, "persona.md"), section, null, before);
      if (err) return Response.json({ error: err }, { status: 409 });
    }
    const answer = item?.persona ? { answer: body.revert === true ? ("revert" as const) : ("keep" as const), by: (await currentIdentity()).name } : undefined;
    const r = await markItemDone(body.id, { answer });
    return r.ok ? Response.json({ ok: true }) : Response.json({ error: r.error }, { status: 409 });
  } catch (err) {
    return Response.json({ error: `could not save: ${err instanceof Error ? err.message : String(err)}` }, { status: 500 });
  }
}
