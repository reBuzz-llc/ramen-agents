import { originOf } from "@/lib/google-signin";
import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getFile } from "@/lib/files";
import { guard } from "@/lib/guard";
import { NOT_SET_UP, storage, storeName } from "@/lib/storage";

// GET ?inline=1 for a preview: a short presigned link to the file (the team only, its own company's files).
// a plain page in the preview (and on Download) instead of a broken one
const pending = (name: string, why: string) =>
  new NextResponse(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Copy pending</title><body style="font:16px/1.5 system-ui;max-width:32rem;margin:3rem auto;padding:0 1rem"><h1 style="font-size:1.25rem">${name.replace(/[<&>"]/g, "")}: copy pending</h1><p>${why}</p><p><a href="/files" target="_top">Back to Files</a></p></body>`,
    { status: 409, headers: { "content-type": "text/html; charset=utf-8" } },
  );

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  const g = await guard("queue.work");
  if ("res" in g) return g.res;
  const st = await storage();
  if (!st) return NextResponse.json({ ok: false, error: NOT_SET_UP }, { status: 503 });
  const f = await getFile(await db(), g.who.tenantId, (await ctx.params).id);
  if (!f || f.status !== "ready") return NextResponse.json({ ok: false, error: "No such file." }, { status: 404 });
  // stored in the old store and not copied yet: say so, rather than a link that breaks
  if (f.store !== storeName()) return pending(f.name, `This file is stored on ${f.store === "neon" ? "Neon" : f.store}, and its copy to the new storage has not run yet. It opens here once copied.`);
  // kept on this computer while the bucket refuses, and this one's bytes are still only in the bucket
  if (st.kind === "local" && (await st.size(f.key)) === null)
    return pending(f.name, "This file is still in the online file storage, which refuses reads until its monthly allowance resets, and its copy to this computer has not run yet. It opens here once copied. To use it now, upload it again on the Files page.");
  const url = await st.downloadUrl(f.key, f.name, f.contentType, new URL(req.url).searchParams.get("inline") === "1", f.id);
  return NextResponse.redirect(new URL(url, originOf(req)), 302);
}
