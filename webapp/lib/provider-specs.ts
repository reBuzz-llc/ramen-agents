
export type SpecFields = {
  context_window?: number | null;
  max_output?: number | null;
  thinking?: boolean | null;
  json_mode?: boolean | null;
  tool_calls?: boolean | null;
  may_train_on_prompts?: boolean | null;
  data_policy_url?: string | null;
  budget_usd_month?: number | null;
};
export type SpecTerms = { model?: string; verified?: boolean; specs?: SpecFields | null; models?: Record<string, { specs?: SpecFields | null } & Record<string, unknown>> };
export type ArenaOurs = { slug: string; model: string; textRank: number | null };
export type Outcome = { ok: number; fail: number; empty: number; refused: number; lat: number[] };
export type Specs = {
  plan: string;
  planVerified: boolean;
  model: string;
  context: string;
  arena: string;
  lane: string;
  fit: string;
  ours7: string;
  ours7Span: string;
  training: { mayTrain: boolean; url: string } | null;
};

const DASH = "—";
const k = (v: number) => (v >= 1e6 ? `${Math.round(v / 1e5) / 10}M` : v >= 1e3 ? `${Math.round(v / 1e3)}k` : String(v));
const yes = (v: boolean | null | undefined, word: string) => (v === true ? word : v === false ? `no ${word}` : `${word} ${DASH}`);
const bare = (m: string) => m.replace(/ \(.*$/, "").trim();

export function laneOf(lanes: Record<string, Record<string, number>>, host: string, model: string): string {
  const key = `${host}/${model}`;
  const hits = Object.entries(lanes).filter(([, m]) => Object.keys(m ?? {}).some((x) => x === key || (!model && x.startsWith(`${host}/`))));
  return hits.map(([l]) => l).join(", ");
}

/** The median of the samples (ms), or null. */
export function median(xs: number[]): number | null {
  const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
  if (!s.length) return null;
  const m = Math.floor(s.length / 2);
  return Math.round(s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2);
}

export function specsOf(o: {
  terms: SpecTerms | null | undefined; planLines: string[]; model: string; host: string; slug: string;
  arena: ArenaOurs[]; lanes: Record<string, Record<string, number>>; ours7?: Outcome | null; ours7Hours?: number | null;
}): Specs {
  const t = o.terms ?? {};
  const model = bare(t.model || o.model || "");
  // the model's own specs where they differ, else the host's
  const sp: SpecFields = { ...(t.specs ?? {}), ...((model && t.models?.[model]?.specs) || {}) };
  const budget = typeof sp.budget_usd_month === "number" ? `$${sp.budget_usd_month} a month` : "";
  const plan = [...o.planLines, budget].filter(Boolean).join(" · ");
  const ctx = typeof sp.context_window === "number" ? `${k(sp.context_window)} context` : "";
  const out = typeof sp.max_output === "number" ? `${k(sp.max_output)} out` : "";
  const ar = o.arena.find((a) => a.slug === o.slug && a.model === model) ?? o.arena.find((a) => a.slug === o.slug);
  const lane = laneOf(o.lanes, o.host, model);
  const thinking = sp.thinking === true ? "thinking model: needs a larger max_tokens" : sp.thinking === false ? "not a thinking model" : `thinking ${DASH}`;
  const s = o.ours7;
  const calls = s ? s.ok + s.fail + s.empty + s.refused : 0;
  const med = s ? median(s.lat) : null;
  const ours7 = s && calls
    ? [`${Math.round((s.ok / calls) * 100)}% answered`, med !== null ? `median ${med >= 1000 ? `${(med / 1000).toFixed(1)} s` : `${med} ms`}` : "", `${s.empty + s.refused} empty or refused`, `of ${calls.toLocaleString("en-US")} calls`].filter(Boolean).join(" · ")
    : DASH;
  return {
    plan: plan || DASH,
    planVerified: !!t.verified && !!plan,
    model: model || DASH,
    context: [ctx, out].filter(Boolean).join(" · ") || DASH,
    arena: ar?.textRank ? `Arena #${ar.textRank} text` : `Arena ${DASH}`,
    lane: lane ? (lane.includes(", ") ? `${lane.replace(", ", " and ")} lanes` : `${lane} lane`) : "",
    fit: [yes(sp.json_mode, "JSON mode"), yes(sp.tool_calls, "tool calls"), thinking].join(" · "),
    ours7,
    ours7Span: typeof o.ours7Hours === "number" ? `${o.ours7Hours} h` : "7 days",
    training: typeof sp.may_train_on_prompts === "boolean" ? { mayTrain: sp.may_train_on_prompts, url: sp.data_policy_url ?? "" } : null,
  };
}
