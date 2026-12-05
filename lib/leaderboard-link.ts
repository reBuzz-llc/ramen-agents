/** Where an old /leaderboard address goes: the same period on /week, the person it had open with their points open. */
export function leaderboardHref(sp: Record<string, string | string[] | undefined>): string {
  const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
  const q = new URLSearchParams();
  for (const k of ["p", "from", "to", "at"]) if (one(sp[k])) q.set(k, one(sp[k])!);
  if (one(sp.who)) q.set("points", one(sp.who)!);
  const t = q.toString();
  return `/week${t ? `?${t}` : ""}`;
}
