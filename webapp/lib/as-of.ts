import type { CacheNote } from "./stale-cache";

const age = (ms: number) => {
  const min = Math.floor(ms / 60_000);
  if (min < 1) return "just now";
  return min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ago`;
};

/** The line for a page built from these copies: the oldest one's age, whether a refresh is running, and a failed refresh. */
export function asOfLine(notes: (CacheNote | undefined | null)[], now: number): string {
  const ok = notes.filter((n): n is CacheNote => !!n && n.at > 0);
  if (!ok.length || !now) return "";
  const line = `As of ${age(Math.max(0, now - Math.min(...ok.map((n) => n.at))))}`;
  const failed = ok.find((n) => n.failed)?.failed;
  if (failed) return `${line}. The last refresh failed, so this is the last good copy: ${failed.slice(0, 120)}`;
  return ok.some((n) => n.refreshing) ? `${line}, refreshing now` : line;
}
