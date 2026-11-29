import { readFile } from "node:fs/promises";
import path from "node:path";
import { weekIndex } from "./checks";
import { boardKeyNeeded, proposalWeeks, type ProposalWeek } from "./ceo-weeks";
import { fromPeek, type LeadRow } from "./lead-rows";
import { BOTS_DIR } from "./bots";
import { leadsSource, PEEK_KEY, peekLeads } from "./ext-leads";
import { staleWhile, type CacheNote } from "./stale-cache";

const ANSWERED = new Set(["Replied", "Meeting", "Client"]);
export const PROPOSALS_FILE = path.join(BOTS_DIR, "common-data", "shared-state", "ceo-proposals.json");

/** A week of leads that answered, newest first (as before). */
export type CeoWeek = { from: string; leadsAnswered: number };
export type CeoMeasure = {
  /** Whether the leads could be read from Peek; the proposals do not need it. */
  ok: boolean;
  reason: string;
  weeks: CeoWeek[];
  /** Oldest first: what the CEO filed that reached the box, per week, and how it stands. */
  proposals: ProposalWeek[];
  freshness?: CacheNote;
};

/** One read of Peek's leads. It throws when it cannot, so a good copy is never replaced by an error. */
async function readMeasure(): Promise<Pick<CeoMeasure, "ok" | "reason" | "weeks">> {
  // Weeks end today: [today-6, today], the one before, and so on.
  const day = 86400e3;
  const now = Date.now();
  const weeks: CeoWeek[] = [0, 1, 2, 3].map((i) => ({ from: new Date(now - (7 * i + 6) * day).toISOString().slice(0, 10), leadsAnswered: 0 }));
  const src = await leadsSource();
  const peekKey = (await readFile(/*turbopackIgnore: true*/ PEEK_KEY, "utf8").catch(() => "")).trim();
  if (!peekKey && boardKeyNeeded(src.store)) throw new Error(`source not connected: no board key for the dashboard (common-data/keys/${path.basename(PEEK_KEY)})`);
  const leads: LeadRow[] = (await peekLeads(src.url)).map(fromPeek);
  for (const l of leads) {
    if (!ANSWERED.has(l.result)) continue;
    const w = weekIndex(l.resultDate || l.edited, now);
    if (w >= 0) weeks[w].leadsAnswered++;
  }
  return { ok: true, reason: "", weeks };
}

/** The proposals, read fresh: a file on this Mac, no network. */
export async function readProposalWeeks(file = PROPOSALS_FILE, now = Date.now()): Promise<ProposalWeek[]> {
  const list = await readFile(/*turbopackIgnore: true*/ file, "utf8")
    .then((t) => (JSON.parse(t) as { proposals?: { ts?: unknown; status?: unknown; change?: { kind?: string } | null }[] }).proposals ?? [], () => [])
    .catch(() => []);
  return proposalWeeks(list.map((p) => ({ ts: String(p.ts ?? ""), status: String(p.status ?? ""), change: p.change ?? null })), now);
}

export async function ceoMeasure(): Promise<CeoMeasure> {
  const [{ data, note }, proposals] = await Promise.all([staleWhile("ceo-measure", readMeasure, { ttlMs: 10 * 60 * 1000 }), readProposalWeeks()]);
  return data ? { ...data, proposals, freshness: note } : { ok: false, reason: note.failed || "Productive Peek could not be read.", weeks: [], proposals };
}
