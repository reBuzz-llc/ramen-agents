import { sameOrigin } from "@/lib/same-origin";
import { decide, findDecision, type Answer } from "@/lib/owner-decisions";
import { sendFocusReply } from "@/lib/ext-site-focus";

export async function POST(req: Request) {
  if (!(await sameOrigin(req))) return Response.json({ error: "forbidden" }, { status: 403 });
  let body: { id?: unknown; action?: unknown; choice?: unknown; note?: unknown; again?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ error: "expected JSON" }, { status: 400 });
  }
  const answer: Answer | null =
    body.action === "choose" && typeof body.choice === "string" ? { kind: "choose", choice: body.choice } : body.action === "done" ? { kind: "done" } : body.action === "later" ? { kind: "later" } : body.action === "reject" ? { kind: "reject" } : body.action === "note" ? { kind: "note" } : body.action === "reply" ? { kind: "reply" } : null;
  if (typeof body.id !== "string" || !answer) return Response.json({ error: "expected {id, action: choose (with choice) | done | later | reply | reject | note}" }, { status: 400 });
  try {
    if (body.again === true && answer.kind === "reply") return Response.json({ error: "this answer cannot be changed here" }, { status: 409 });
    if (answer.kind === "reply") {
      const note = typeof body.note === "string" ? body.note.replace(/\s+/g, " ").trim() : "";
      const refused = await sendFocusReply(await findDecision(body.id), note); // the note goes to Peek first (lib/ext-site-focus.ts)
      if (refused) return Response.json({ error: refused.error }, { status: refused.status });
    }
    const r = await decide(body.id, answer, typeof body.note === "string" ? body.note : "", { again: body.again === true });
    return r.ok ? Response.json({ item: r.item }) : Response.json({ error: r.error }, { status: 409 });
  } catch (err) {
    return Response.json({ error: `could not save: ${err instanceof Error ? err.message : String(err)}` }, { status: 500 });
  }
}
