
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { pctText } from "./format.ts";

export type ModelLine = {
  model: string; lane: "quality" | "bulk" | string; provider: string; members: Record<string, number>;
  written: number; refused: number; refusedShare: number | null; judgeYes: number | null; judgeNo: number | null;
  disagree: number | null; redoRate: number | null;
};
export type ModelsQuality = { at: string; days: number; since: string; dataFrom: string; models: ModelLine[] };

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);
const str = (v: unknown) => (typeof v === "string" ? v : "");

const ROUTER_NOTE = /\s*\(urgency.*\)$/;
/** The model's name without the router's "(urgency ...)" note. */
export const realModel = (name: string) => name.replace(ROUTER_NOTE, "") || name;
const total = (vals: (number | null)[]) => (vals.some((v) => v !== null) ? vals.reduce<number>((a, v) => a + (v ?? 0), 0) : null);

function mergeRows(rows: ModelLine[]): ModelLine {
  const members: Record<string, number> = {};
  for (const r of rows) for (const [k, n] of Object.entries(r.members)) members[k] = (members[k] ?? 0) + n;
  const written = rows.reduce((a, r) => a + r.written, 0);
  const refused = rows.reduce((a, r) => a + r.refused, 0);
  const rated = rows.filter((r) => r.redoRate !== null);
  const weight = rated.reduce((a, r) => a + r.written, 0);
  return {
    model: rows[0].model, lane: rows[0].lane, provider: rows.find((r) => r.provider)?.provider ?? "", members, written, refused,
    // the writer's own sum: of what was checked, the share refused, to three places
    refusedShare: written + refused ? Math.round((refused / (written + refused)) * 1000) / 1000 : null,
    judgeYes: total(rows.map((r) => r.judgeYes)), judgeNo: total(rows.map((r) => r.judgeNo)), disagree: total(rows.map((r) => r.disagree)),
    redoRate: weight ? rated.reduce((a, r) => a + (r.redoRate as number) * r.written, 0) / weight : null,
  };
}

/** One row per (real model, lane), in the writer's order: lane, then most written. */
export function mergeModels(lines: ModelLine[]): ModelLine[] {
  const groups = new Map<string, ModelLine[]>();
  let noted = false;
  for (const m of lines) {
    const model = realModel(m.model);
    noted ||= model !== m.model;
    const key = JSON.stringify([model, m.lane]);
    const group = groups.get(key);
    if (group) group.push({ ...m, model });
    else groups.set(key, [{ ...m, model }]);
  }
  if (!noted && groups.size === lines.length) return lines;
  return [...groups.values()]
    .map((g) => (g.length === 1 ? g[0] : mergeRows(g)))
    .sort((a, b) => (a.lane === b.lane ? b.written - a.written : a.lane < b.lane ? -1 : 1));
}

export function parseModelsQuality(raw: unknown): ModelsQuality | null {
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const models = (Array.isArray(o.models) ? o.models : [])
    .filter((m): m is Record<string, unknown> => !!m && typeof m === "object" && typeof (m as { model?: unknown }).model === "string")
    .map((m) => ({
      model: str(m.model), lane: str(m.lane) || "bulk", provider: str(m.provider),
      members: Object.fromEntries(Object.entries((m.members && typeof m.members === "object" ? m.members : {}) as Record<string, unknown>).filter(([, n]) => typeof n === "number")) as Record<string, number>,
      written: num(m.written) ?? 0, refused: num(m.refused) ?? 0, refusedShare: num(m.refused_share), judgeYes: num(m.judge_yes), judgeNo: num(m.judge_no),
      disagree: num(m.second_opinion_disagree), redoRate: num(m.redo_rate),
    }));
  return { at: str(o.at), days: num(o.days) ?? 7, since: str(o.since), dataFrom: str(o.data_from), models: mergeModels(models) };
}

/** Today's lanes from the ledger: [{lane, model, calls}], most calls first within each lane, quality first. */
export function lanesToday(raw: unknown): { lane: string; model: string; calls: number }[] {
  const lanes = (raw && typeof raw === "object" ? (raw as { lanes?: unknown }).lanes : null) as Record<string, Record<string, unknown>> | null;
  if (!lanes || typeof lanes !== "object") return [];
  const out: { lane: string; model: string; calls: number }[] = [];
  for (const lane of ["quality", "bulk", ...Object.keys(lanes).filter((k) => k !== "quality" && k !== "bulk")]) {
    const m = lanes[lane];
    if (!m || typeof m !== "object") continue;
    for (const [model, n] of Object.entries(m)) if (typeof n === "number" && n > 0) out.push({ lane, model, calls: n });
  }
  return out.sort((a, b) => (a.lane === b.lane ? b.calls - a.calls : a.lane === "quality" ? -1 : b.lane === "quality" ? 1 : a.lane.localeCompare(b.lane)));
}

export const pct = pctText;
export const judgeText = (m: ModelLine) =>
  m.judgeYes === null && m.judgeNo === null ? "–" : `${m.judgeYes ?? 0} / ${m.judgeNo ?? 0}${(m.judgeYes ?? 0) + (m.judgeNo ?? 0) ? ` (${Math.round(((m.judgeYes ?? 0) / ((m.judgeYes ?? 0) + (m.judgeNo ?? 0))) * 100)}% yes)` : ""}`;
