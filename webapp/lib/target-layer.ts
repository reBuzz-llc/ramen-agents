// The market's values when an install keeps its own on top of the tracked target.toml (lib/ext-target.ts): each own
// value that is not empty wins, and an own market without a short name of its own gives the short name from the market,
// as the engine does. Saving keeps the other own values and leaves an emptied one out, so the tracked default applies.
// Pure, no imports, so Node's own test runner loads it.

export function layered<T extends Record<string, string>>(tracked: T, own: Record<string, unknown>): T {
  const mine = (k: string) => (typeof own[k] === "string" ? (own[k] as string).trim() : "");
  const out = { ...tracked };
  for (const k of Object.keys(out)) if (mine(k)) (out as Record<string, string>)[k] = mine(k);
  if (mine("market") && !mine("market_short") && "market_short" in out) (out as Record<string, string>).market_short = mine("market").split(",")[0].trim();
  return out;
}

export function ownTarget<V>(prev: Record<string, V>, next: Record<string, string>): Record<string, V | string> {
  const t: Record<string, V | string> = { ...prev };
  for (const [k, v] of Object.entries(next)) {
    if (v) t[k] = v;
    else delete t[k];
  }
  return t;
}
