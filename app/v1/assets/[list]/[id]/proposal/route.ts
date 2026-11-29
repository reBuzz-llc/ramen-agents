import { NextResponse } from "next/server";
import { checkProposal, packageJson, propose } from "@/lib/assets";
import { body, fail, failed, keyed } from "@/lib/board-api";

// POST /v1/assets/packages/<id>/proposal {fields: {name?, price?, offer?, buyer?, deliverables?, email?, why?, solves?,
// competitors?}, evidence, note?, by?} (board:write): an agent proposes a change to a package. Evidence is required (what
// it rests on: sends and replies from /v1/stats/packages, a competitor's page and the month read). It waits on the
// package's card for the owner's or a manager's Apply or Dismiss; nothing on the package changes until Apply. One waits
// at a time: the same agent's newer one replaces it, another agent's is refused (409). A set-aside package: 404.
export async function POST(req: Request, ctx: { params: Promise<{ list: string; id: string }> }) {
  const { list, id } = await ctx.params;
  if (list !== "packages") return fail(404, "not_found", "proposals are for packages: /v1/assets/packages/<id>/proposal");
  const k = await keyed(req, "board:write");
  if ("res" in k) return k.res;
  const c = checkProposal(await body(req), k.key.name);
  if (!c.ok) return fail(400, "bad_request", c.message);
  try {
    const r = await propose(k.d, k.key.tenantId, id, c.proposal, k.key.name);
    if (!r.ok) return fail(r.status, r.status === 409 ? "conflict" : r.status === 404 ? "not_found" : "bad_request", r.message);
    return NextResponse.json({ ok: true, package: packageJson(r.package) }, { status: 201 });
  } catch (err) {
    return failed(err, "v1.assets.proposal");
  }
}
