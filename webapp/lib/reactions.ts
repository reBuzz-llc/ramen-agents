// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { DEFAULT, FACTS } from "./reaction-data.ts";

export type Material = "wood" | "leaves" | "electric" | "fire" | "water" | "cloth" | "stone" | "alive" | "ground";
export type Element = "fire" | "ice" | "water" | "lightning" | "wind" | "blast" | "magic" | "shadow" | "nature";
export const MATERIALS: Material[] = ["wood", "leaves", "electric", "fire", "water", "cloth", "stone", "alive", "ground"];
export const ELEMENTS: Element[] = ["fire", "ice", "water", "lightning", "wind", "blast", "magic", "shadow", "nature"];
export type Kind = keyof typeof FACTS;
export const KINDS = Object.keys(FACTS) as Kind[];
export type Table = Record<Element, Record<Material, Kind | null>>;
export const DEFAULT_TABLE = DEFAULT as unknown as Table;

/** "fire×wood": how a pair is written in the files. */
export const pairKey = (e: Element, m: Material) => `${e}×${m}`;

export type Proposal = { id: string; element: Element; material: Material; outcome: Kind; reason: string; at: string };
export type Answers = Record<string, { use: boolean; at: string }>;

const isKind = (k: unknown): k is Kind => typeof k === "string" && k in FACTS;
export const drawable = (kind: Kind, m: Material) => (FACTS[kind].on as readonly string[]).includes(m);

/** The outcomes allowed for a pair: drawable there and caused by that element, plus the owner-accepted proposals. */
export function allowedFor(e: Element, m: Material, accepted: Proposal[] = []): Kind[] {
  const own = KINDS.filter((k) => drawable(k, m) && (FACTS[k].by as readonly string[]).includes(e));
  const more = accepted.filter((p) => p.element === e && p.material === m && drawable(p.outcome, m)).map((p) => p.outcome);
  return [...new Set([...own, ...more])];
}

/** Proposals still open (no answer, under 14 days old) and the ones the owner accepted; a malformed or undrawable one is
 *  neither. At most 3 a week count: the newest 3 of each 7 days. */
export function sortProposals(list: unknown, answers: Answers, now: number): { open: Proposal[]; accepted: Proposal[] } {
  const ok = (Array.isArray(list) ? list : []).filter(
    (p): p is Proposal => !!p && typeof p.id === "string" && ELEMENTS.includes(p.element) && MATERIALS.includes(p.material) && isKind(p.outcome) && drawable(p.outcome, p.material) && typeof p.reason === "string" && Number.isFinite(Date.parse(p.at)),
  );
  const week = (p: Proposal) => Math.floor(Date.parse(p.at) / (7 * 86400e3));
  const capped = [...ok].sort((a, b) => b.at.localeCompare(a.at)).filter((p, _i, all) => all.filter((q) => week(q) === week(p) && q.at >= p.at).length <= 3);
  return {
    open: capped.filter((p) => !answers[p.id] && now - Date.parse(p.at) <= 14 * 86400e3),
    accepted: capped.filter((p) => answers[p.id]?.use === true),
  };
}

/** The day's table: each pair's pick when it is allowed, else the default when that is allowed, else nothing. `fixes` says
 *  what was refused. */
export function resolveReactions(picks: Record<string, unknown> | null | undefined, accepted: Proposal[] = []): { table: Table; fixes: string[] } {
  const table = {} as Table;
  const fixes: string[] = [];
  for (const e of ELEMENTS) {
    table[e] = {} as Record<Material, Kind | null>;
    for (const m of MATERIALS) {
      const allowed = allowedFor(e, m, accepted);
      const key = pairKey(e, m);
      const pick = picks?.[key];
      const def = DEFAULT_TABLE[e][m];
      if (pick === null) table[e][m] = null; // the model may choose no reaction
      else if (isKind(pick) && allowed.includes(pick)) table[e][m] = pick;
      else {
        if (pick !== undefined) fixes.push(`${key}: ${String(pick)} is not allowed there`);
        table[e][m] = def && allowed.includes(def) ? def : null;
      }
    }
  }
  return { table, fixes };
}
