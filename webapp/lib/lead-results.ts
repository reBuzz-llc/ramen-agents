import { readFile } from "node:fs/promises";
import path from "node:path";
import { BOTS_DIR, readConfig } from "./bots";
import { nameKey, offeredSources } from "./candidates";
import { fromPeek, summarise, type DraftCounts, type LeadRow, type Pipeline, type ResultGroup } from "./lead-rows";
import { leadsSource, peekLeads } from "./ext-leads";
import { SEND_TEAM } from "./ext-send-team";
import { staleWhile, type CacheNote } from "./stale-cache";

const STAGES = ["Not contacted", "Emailed", "Replied", "Meeting", "Client", "Not interested", "Bounced"] as const;
export type { DraftCounts, Pipeline, ResultGroup };
export type LeadResults = { ready: boolean; reason: string; total: number; stages: readonly string[]; pipeline: Pipeline; bySource: ResultGroup[]; byIndustry: ResultGroup[]; drafts: DraftCounts | null;
  whatsapp: number | null;
  whatsappDrafts: number | null;
  mapLinks: number | null;
  whatsappVerified: number;
  whatsappFalse: number;
  // Businesses Lead Gen noted with an email but never listed (engine writes shared-state/lead-gen-noted.json each cycle).
  noted: NotedLeads | null;
  sending: { sent: number; repliesWeek: number; team?: string[] };
  freshness?: CacheNote };
export type NotedLeads = { waiting: number; oldest: string; titles: string[] };

async function notedLeads(): Promise<NotedLeads | null> {
  try {
    const raw = await readFile(/*turbopackIgnore: true*/ path.join(BOTS_DIR, "common-data", "shared-state", "lead-gen-noted.json"), "utf8");
    const items = ((JSON.parse(raw) as { items?: { title?: string; noted_at?: string }[] }).items ?? []).filter((i) => i && typeof i === "object");
    const dates = items.map((i) => String(i.noted_at ?? "")).filter(Boolean).sort();
    return { waiting: items.length, oldest: dates[0] ?? "", titles: items.slice(0, 5).map((i) => String(i.title ?? "")) };
  } catch {
    return null;
  }
}

async function falseNumbers(): Promise<number> {
  try {
    const raw = await readFile(/*turbopackIgnore: true*/ path.join(BOTS_DIR, "common-data", "shared-state", "whatsapp-false-numbers.json"), "utf8");
    return Object.keys(JSON.parse(raw) as Record<string, unknown>).length;
  } catch {
    return 0;
  }
}

const empty = (reason: string): LeadResults => ({ ready: false, reason, total: 0, stages: STAGES, pipeline: { leads: 0, drafted: 0, sent: 0, replied: 0, meeting: 0, client: 0 }, bySource: [], byIndustry: [], drafts: null, whatsapp: null, whatsappDrafts: null, mapLinks: null, whatsappVerified: 0, whatsappFalse: 0, noted: null, sending: { sent: 0, repliesWeek: 0 } });

/** One read of the board. It throws when there is nothing to report, so a good copy is never replaced by an empty one. */
async function readResults(): Promise<LeadResults> {
  const src = await leadsSource();
  const rows: LeadRow[] = (await peekLeads(src.url)).map(fromPeek);
  if (!rows.length) throw new Error("The Leads board is empty.");
  if (!rows.some((r) => r.has.result)) throw new Error("The Leads board has no Result column yet: the team fills it in.");

  const sources = await offeredSources();
  const host = (u: string) => {
    try {
      return new URL(u).hostname.toLowerCase().replace(/^www\./, "");
    } catch {
      return "";
    }
  };
  // the drafts' column is the Outreach Writer's own setting ([leads] draft_queue_column), "Draft email" unless it says
  const column = await readConfig(path.join(BOTS_DIR, "outreach-writer", "config.toml"))
    .then((cfg) => String(cfg.get("leads.draft_queue_column") ?? "").trim())
    .catch(() => "");
  const sum = summarise(rows, (r) => sources.get(host(r.website)) ?? sources.get(nameKey(r.business)) ?? "Web search or added by hand", column || "Draft email");
  return {
    ready: true,
    reason: "",
    total: sum.total,
    stages: STAGES,
    pipeline: sum.pipeline,
    bySource: sum.bySource,
    byIndustry: sum.byIndustry,
    drafts: sum.drafts,
    whatsapp: sum.whatsapp,
    whatsappDrafts: sum.whatsappDrafts,
    mapLinks: sum.mapLinks,
    whatsappVerified: sum.whatsappVerified,
    whatsappFalse: await falseNumbers(),
    noted: await notedLeads(),
    sending: { sent: sum.sent, repliesWeek: sum.repliesWeek, ...(SEND_TEAM ? { team: await SEND_TEAM() } : {}) },
  };
}

export async function leadResults(): Promise<LeadResults> {
  const { data, note } = await staleWhile("lead-results", readResults, { ttlMs: 10 * 60 * 1000 });
  return data ? { ...data, freshness: note } : empty(note.failed || "The Leads board could not be read.");
}
