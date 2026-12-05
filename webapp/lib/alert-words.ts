// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { BOARD_WORDS } from "./ext-board-words.ts";
// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { localHhmm } from "./local-time.ts";
export function resolvedLine(r: { at: string; downMin: number | null }): string {
  const hhmm = localHhmm(r.at);
  const long = r.downMin === null ? "" : r.downMin >= 90 ? `, down about ${Math.round(r.downMin / 60)} hours` : `, down about ${r.downMin} minute${r.downMin === 1 ? "" : "s"}`;
  return `Answered again${hhmm ? ` by ${hhmm}` : ""}${long}`;
}

export function boardBack(e: Record<string, string | undefined>): { downSeconds: number | null; body: string } {
  const num = (v: string | undefined) => (v === undefined || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
  const mins = num(e.minutes);
  const secs = num(e.down_seconds) ?? (mins === null ? null : mins * 60);
  if (mins === null && !e.store) return { downSeconds: secs, body: (e.why ?? e.msg ?? "").slice(0, 160) };
  const store = e.store === "tasks" ? "The task board" : "The Leads board";
  const status = e.status ? ` (HTTP ${e.status})` : "";
  const long = mins === null ? "" : mins >= 90 ? ` after about ${Math.round(mins / 60)} hours down` : ` after about ${mins} minute${mins === 1 ? "" : "s"} down`;
  const why = e.why ? `; the last failure was ${e.why}` : "";
  return { downSeconds: secs, body: `${store} answered again${status}${long}${why}.`.slice(0, 200) };
}

type BoardAlert = { type: string; title: string; at: string; resolved?: { at: string; downMin: number | null } };
const BOARD_OK = BOARD_WORDS.okTitle;

/** Marks every open board-down alert of the last day as answered again at `okAt`. `downSeconds` from the engine's
 *  board_back when it has it; else the time since the alert, but only when a failed probe after it shows the board was
 *  still down then (`failedAfter`), otherwise the length is not known. Pure, so the tests read it. Returns how many. */
export function resolveBoard(alerts: BoardAlert[], okAt: number, o: { downSeconds?: number | null; failedAt?: number | null } = {}): number {
  let n = 0;
  for (const a of alerts) {
    if (a.type !== "board" || a.title === BOARD_OK || a.resolved) continue;
    const at = new Date(a.at).getTime();
    if (!(okAt - at < 24 * 3600e3) || okAt < at) continue;
    const ds = o.downSeconds;
    const downMin = typeof ds === "number" && ds >= 0 ? Math.max(1, Math.round(ds / 60)) : o.failedAt && o.failedAt >= at ? Math.max(1, Math.round((okAt - at) / 60_000)) : null;
    a.resolved = { at: new Date(okAt).toISOString(), downMin };
    n++;
  }
  return n;
}

export function resolveCondition(alerts: (BoardAlert & { bot: string })[], bot: string, type: string, okAt: number, seenSince: boolean): number {
  let n = 0;
  for (const a of alerts) {
    if (a.bot !== bot || a.type !== type || a.resolved) continue;
    const at = new Date(a.at).getTime();
    if (!(okAt - at < 24 * 3600e3) || okAt < at) continue;
    a.resolved = { at: new Date(okAt).toISOString(), downMin: seenSince ? Math.max(1, Math.round((okAt - at) / 60_000)) : null };
    n++;
  }
  return n;
}

/** The newest board alert of the last day while the board is still down: not resolved, and not the all-clear itself
 *  (by the install's words, lib/ext-board-words.ts). The Notifications page pins it on top. */
export function openBoardAlert<T extends BoardAlert>(alerts: T[], now: number, okTitle: string = BOARD_OK): T | undefined {
  const last = alerts.find((a) => a.type === "board");
  return last && !last.resolved && !last.title.startsWith(okTitle) && now > 0 && now - new Date(last.at).getTime() < 24 * 3600e3 ? last : undefined;
}
