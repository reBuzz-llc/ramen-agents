// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { isNotice } from "./ext-notice-kinds.ts";
type Row = { id: string; kind: string; sample: unknown };

/** `asks`: what the box shows and counts. `notices`: the items that only inform (lib/ext-notice-kinds.ts) and are still true
 *  (`past` holds the ones that cleared themselves), for the Work plan page's list. */
export function splitOpen<T extends Row>(open: T[], past: Set<string>): { asks: T[]; notices: T[] } {
  return {
    asks: open.filter((d) => !isNotice(d)),
    notices: open.filter((d) => isNotice(d) && !past.has(d.id)),
  };
}

export const toAnswer = <T extends Row>(open: T[]): T[] => splitOpen(open, new Set()).asks;
