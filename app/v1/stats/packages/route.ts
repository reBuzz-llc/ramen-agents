import { NextResponse } from "next/server";
import { fail, failed, keyed } from "@/lib/board-api";
import { listPackages } from "@/lib/assets";
import { addDay, dayStartOf, isDay } from "@/lib/periods";
import { KEPT_NAMES, NAME_MAP } from "@/lib/package-names";
import { packageStats } from "@/lib/package-stats";
import { dayIn } from "@/lib/send-goals";
import { settingsOf } from "@/lib/tenants";

// GET /v1/stats/packages?from=YYYY-MM-DD&to=YYYY-MM-DD (both days included, the company's days; the last 30 days when
// not given; a year at most), with any key that reads the board (board:read). Counts only, per package: leads sent
// (email, WhatsApp), replied, at a meeting, clients, by the lead's Package cell mapped to the kept packages. Also the
// kept packages' names on Packages now and the map from older names, so the fleet writes the kept names.
export async function GET(req: Request) {
  const k = await keyed(req, "board:read");
  if ("res" in k) return k.res;
  try {
    const settings = await settingsOf(k.d, k.key.tenantId);
    const tz = settings.timezone;
    const q = new URL(req.url).searchParams;
    const today = dayIn(new Date(), tz);
    const to = q.get("to") ?? today;
    const from = q.get("from") ?? addDay(to, -29);
    if (!isDay(from) || !isDay(to)) return fail(400, "bad_request", "from and to are days: YYYY-MM-DD");
    if (from > to) return fail(400, "bad_request", "from is after to");
    if (addDay(from, 366) <= to) return fail(400, "bad_request", "a year at most");
    const untilDay = addDay(to, 1);
    const { packages, unnamed } = await packageStats(k.d, k.key.tenantId, dayStartOf(from, tz), dayStartOf(untilDay, tz), from, untilDay);
    const kept = (await listPackages(k.d, k.key.tenantId)).map((p) => ({ name: p.name, status: p.status }));
    return NextResponse.json({ from, to, packages, unnamed: { sent: unnamed.sent, replied: unnamed.replied, meeting: unnamed.meeting, client: unnamed.client }, kept, kept_names: KEPT_NAMES, names: NAME_MAP });
  } catch (err) {
    return failed(err, "v1.stats.packages");
  }
}
