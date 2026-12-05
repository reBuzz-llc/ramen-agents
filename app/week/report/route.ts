import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { guard } from "@/lib/guard";
import { stampIn } from "@/lib/periods";
import { weekReport, weekReportPdf } from "@/lib/week-report";

// GET ?p=…&from=…&to=…&at=… (the same address as This week): the period's report as a PDF to download. A member's
// report holds their own row only, as their page does.
export async function GET(req: Request) {
  const g = await guard("week.own");
  if ("res" in g) return g.res;
  const sp = new URL(req.url).searchParams;
  const q = { p: sp.get("p") ?? undefined, from: sp.get("from") ?? undefined, to: sp.get("to") ?? undefined, at: sp.get("at") ?? undefined };
  const now = new Date();
  const r = await weekReport(await db(), g.who, q, now).catch(() => null);
  if (!r) return new NextResponse("The report could not be read just now. Try again in a moment.", { status: 503 });
  // dates that make no range: back to the page, which says what is wrong with them
  if (r.period.problem) return new NextResponse(null, { status: 303, headers: { location: `/week?${sp}` } });
  const pdf = weekReportPdf(r, g.who.tenantName, stampIn(now, g.who.settings.timezone));
  const name = `peek-report-${r.period.fromDay}${r.period.toDay !== r.period.fromDay ? `-to-${r.period.toDay}` : ""}.pdf`;
  return new NextResponse(Buffer.from(pdf), {
    headers: { "content-type": "application/pdf", "content-disposition": `attachment; filename="${name}"`, "cache-control": "no-store" },
  });
}
