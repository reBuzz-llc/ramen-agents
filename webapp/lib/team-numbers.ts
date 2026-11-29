export const TEAM_NUMBERS_MAX_MS = 2 * 86_400_000;

/** Whether the file's `at` (its writer's local time, or with a zone) is under two days before `now`; false when missing. */
export function teamNumbersFresh(at: unknown, now = Date.now()): boolean {
  const t = typeof at === "string" ? Date.parse(at) : NaN;
  return Number.isFinite(t) && now - t < TEAM_NUMBERS_MAX_MS;
}

export function staleLine(at: unknown): string {
  const when = typeof at === "string" && /^\d{4}-\d\d-\d\dT\d\d:\d\d/.test(at) ? ` (written ${at.slice(5, 16).replace("T", " ")})` : "";
  return `Not shown: over 2 days old${when}.`;
}
