import { etagResponse, jsonResponse } from "@/lib/json-response";
import { BOTS_DIR, findBot, listBots } from "@/lib/bots";
import { sameOrigin } from "@/lib/same-origin";
import type { NextRequest } from "next/server";
import { attentionSince, pastJobs, refusalSpans, refusalStats, PlanLimitError, workCards, writeOwnerPlan } from "@/lib/work-plan";
import { candidateFunnel } from "@/lib/candidates";
import { readMarkers } from "@/lib/changes";
import { readTick } from "@/lib/tick-read";
import { leadResults } from "@/lib/lead-results";
import { testRuns } from "@/lib/test-runs";
import { ceoMeasure } from "@/lib/ceo-measure";
import { pastBoard } from "@/lib/past-board";
import { pastPage, pickers, queryOf } from "@/lib/past-page";
import { liveBoard } from "@/lib/board-read";
import { dayLanes, dayOf } from "@/lib/past-day";

const NO_STORE = { "cache-control": "no-store" };

// Every agent's checklist, the owner's goal and rules for it, and today's score; or, with ?since=<iso>, only what
// moved on the checklists since then (the header shortcut's red dot).
export async function GET(req: NextRequest) {
  const since = req.nextUrl.searchParams.get("since");
  if (since !== null) {
    const ok = /^\d{4}-\d{2}-\d{2}T[\d:.]+$/.test(since) ? since : "0000";
    return Response.json(await attentionSince(await listBots(), ok), { headers: NO_STORE });
  }
  try {
    const bots = await listBots();
    const part = req.nextUrl.searchParams.get("part");
    if (part === "plan") return jsonResponse(req, await workCards(bots));
    if (part === "past") return etagResponse(req, { past: await pastJobs(bots) });
    if (part === "past-page") {
      const p = req.nextUrl.searchParams;
      const [jobs, board] = await Promise.all([pastJobs(bots), liveBoard().catch(() => null)]);
      const family = board ? [...board.cards.map((c) => c.slug), ...board.stopped.map((x) => x.slug)] : [];
      return etagResponse(req, { ...pastPage(jobs, queryOf(p), Number(p.get("offset") ?? 0), Date.now()), family }); // a 304 while nothing changed
    }
    if (part === "past-day") return jsonResponse(req, dayLanes(await pastJobs(bots), dayOf(req.nextUrl.searchParams.get("day"), Date.now())));
    if (part === "past-board") {
      const [jobs, board] = await Promise.all([pastJobs(bots), liveBoard().catch(() => null)]);
      const family = board ? [...board.cards.map((c) => c.slug), ...board.stopped.map((x) => x.slug)] : [];
      return jsonResponse(req, { ...pastBoard(jobs, Date.now()), ...pickers(jobs), family });
    }
    if (part === "leads") {
      const [candidates, results, tests] = await Promise.all([candidateFunnel(bots.find((b) => b.slug === "lead-gen")), leadResults(), testRuns()]);
      return jsonResponse(req, { candidates, results, tests });
    }
    if (part === "checks") {
      const [refusals, changes, ceo, tick, results] = await Promise.all([refusalStats(bots), readMarkers(14), ceoMeasure(), readTick(BOTS_DIR).catch(() => null), leadResults().catch(() => null)]);
      return jsonResponse(req, { refusals, changes, ceo, tick, at: new Date().toISOString(), leadsFreshness: results?.freshness, emailed: results?.ready ? results.sending.sent : null });
    }
    const span = /^checks-(hour|week|month)$/.exec(part ?? "")?.[1] as "hour" | "week" | "month" | undefined;
    if (span) return jsonResponse(req, { by: span, spans: await refusalSpans(bots, span), at: new Date().toISOString() });
    return Response.json({ error: "say which part: ?part=plan, past, past-board, past-page, past-day, leads, checks, checks-hour, checks-week or checks-month, or ?since=<time>" }, { status: 400, headers: NO_STORE });
  } catch (err) {
    return Response.json({ error: `could not read the work plan: ${err instanceof Error ? err.message : String(err)}` }, { status: 500 });
  }
}

// Save one agent's goal and rules: PUT {bot, goal, rules}. Only this app's own page may call it.
export async function PUT(req: Request) {
  if (!(await sameOrigin(req))) return Response.json({ error: "forbidden" }, { status: 403 });
  let body: { bot?: unknown; goal?: unknown; rules?: unknown };
  try {
    body = (await req.json()) as typeof body;
  } catch {
    return Response.json({ error: "expected JSON" }, { status: 400 });
  }
  const bot = typeof body.bot === "string" ? await findBot(body.bot) : null;
  if (!bot) return Response.json({ error: "not found" }, { status: 404 });
  try {
    const owner = await writeOwnerPlan(bot.slug, { goal: body.goal, rules: body.rules });
    return Response.json({ owner }, { headers: NO_STORE });
  } catch (err) {
    if (err instanceof PlanLimitError) return Response.json({ error: err.message }, { status: 400 });
    return Response.json({ error: `could not save: ${err instanceof Error ? err.message : String(err)}` }, { status: 500 });
  }
}
