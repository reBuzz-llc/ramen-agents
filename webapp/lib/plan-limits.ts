
export const MAX_GOAL = 200;
export const MAX_RULE = 160;
export const MAX_RULES = 8;

/** One line, spaces collapsed: what is stored and what is counted. Never shortened. */
export const oneLine = (v: unknown): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

export function overBy(text: string, max: number): string {
  const n = oneLine(text).length;
  return n > max ? `${n} characters; at most ${max}` : "";
}

/** Why a goal and its rules cannot be saved as they are, or "" when they can. */
export function planProblem(goal: unknown, rules: { id?: string; text: string }[]): string {
  const g = overBy(oneLine(goal), MAX_GOAL);
  if (g) return `The goal is ${g}.`;
  const kept = rules.filter((r) => oneLine(r.text));
  for (const [i, r] of kept.entries()) {
    const o = overBy(r.text, MAX_RULE);
    if (o) return `Rule ${i + 1}${r.id ? ` (${r.id})` : ""} is ${o}.`;
  }
  if (kept.length > MAX_RULES) return `${kept.length} rules; at most ${MAX_RULES}.`;
  return "";
}
