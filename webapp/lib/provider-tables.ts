
export type LimitSource = "stated" | "measured" | "ours";
export type LimitFact = { value: number | null; source: LimitSource | ""; resets?: string };
export type ProviderFacts = { kinds: string[]; limits: Record<string, LimitFact> };
export type ProviderTables = { tables: Record<string, Record<string, string>>; facts: Record<string, ProviderFacts> };

/** A line without its comment: a "#" inside a quoted value is kept. */
export function withoutComment(raw: string): string {
  let quoted = false;
  for (let i = 0; i < raw.length; i++) {
    const c = raw[i];
    if (c === "\\" && quoted) i++;
    else if (c === '"') quoted = !quoted;
    else if (c === "#" && !quoted) return raw.slice(0, i).trim();
  }
  return raw.trim();
}

const unquote = (v: string) => v.replace(/^"(.*)"$/, "$1");
const SOURCES = new Set(["stated", "measured", "ours"]);

export function readTables(text: string, prefix: "providers" | "model.providers"): ProviderTables {
  const out: ProviderTables = { tables: {}, facts: {} };
  const head = `${prefix}.`;
  let name = "";
  let part: "own" | "facts" | "limits" | "" = "";
  for (const raw of text.split("\n")) {
    const line = withoutComment(raw);
    if (!line) continue;
    const t = /^\[([^\]]+)\]$/.exec(line);
    if (t) {
      const table = t[1].trim();
      name = "";
      part = "";
      if (!table.startsWith(head)) continue;
      const rest = table.slice(head.length);
      const m = /^([A-Za-z0-9_-]+)(\.facts(\.limits)?)?$/.exec(rest);
      if (!m) continue;
      name = m[1];
      part = m[3] ? "limits" : m[2] ? "facts" : "own";
      if (part === "own") out.tables[name] ??= {};
      else out.facts[name] ??= { kinds: [], limits: {} };
      continue;
    }
    if (!name) continue;
    const kv = /^([A-Za-z0-9_-]+)\s*=\s*(.+)$/.exec(line);
    if (!kv) continue;
    const [, key, value] = kv;
    if (part === "own") out.tables[name][key] = unquote(value);
    else if (part === "facts" && key === "kinds") out.facts[name].kinds = [...value.matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    else if (part === "limits") {
      const n = Number((/\bvalue\s*=\s*([0-9][0-9_]*)/.exec(value)?.[1] ?? "").replace(/_/g, ""));
      const source = /\bsource\s*=\s*"([^"]+)"/.exec(value)?.[1] ?? "";
      const resets = /\bresets\s*=\s*"([^"]+)"/.exec(value)?.[1];
      out.facts[name].limits[key] = { value: Number.isFinite(n) && n > 0 ? n : null, source: SOURCES.has(source) ? (source as LimitSource) : "", ...(resets ? { resets } : {}) };
    }
  }
  return out;
}

/** The tables in force: the providers file's, with a table of the same name still in web-bots.toml laid over it key by
 *  key (and a provider only web-bots.toml knows kept). `over` is that file's tables, already read. */
export function overlaid(base: ProviderTables, over: Record<string, Record<string, string>>): ProviderTables {
  const tables: Record<string, Record<string, string>> = {};
  for (const [n, t] of Object.entries(base.tables)) tables[n] = { ...t };
  for (const [n, t] of Object.entries(over)) tables[n] = { ...(tables[n] ?? {}), ...t };
  return { tables, facts: base.facts };
}

/** Both files' texts to the tables in force. */
export const providerTables = (providersToml: string, webBotsToml: string): ProviderTables =>
  overlaid(readTables(providersToml, "providers"), readTables(webBotsToml, "model.providers").tables);

/** The mark for a number in force: the fact's source, only when the fact is about that same number (a table in
 *  web-bots.toml may have changed it since, and a mark on another number would mislead). */
export function markOf(facts: ProviderFacts | undefined, key: string, inForce: number | null): LimitSource | null {
  const f = facts?.limits[key];
  return f && f.source && inForce !== null && f.value === inForce ? f.source : null;
}

/** The mark in a few words, and in full for the hover text. */
export const MARK_WORDS: Record<LimitSource, { word: string; full: string }> = {
  stated: { word: "stated", full: "Stated by the provider" },
  measured: { word: "measured", full: "Measured by us: where the provider stopped answering" },
  ours: { word: "our stop", full: "Our own stop against a runaway, not the provider's limit: the provider may allow more" },
};
