// The starter's version of lib/ext-leads.ts: where shared code reads the Leads board.
// The starter's board layer decides (lib/portal.ts): Peek on this Mac or a hosted portal at [leads] portal_url, or the
// dashboard's own board for a family that has not moved yet.
import { boardLeads, leadsSource as portalSource, portalKey, portalLocal } from "./portal";

export const PEEK_KEY = portalKey();

export async function leadsSource(): Promise<{ store: string; url: string }> {
  return portalSource();
}

/** Every lead on the family's board, whichever board that is. */
export function peekLeads(_url?: string): Promise<Record<string, unknown>[]> {
  return boardLeads();
}

export const peekLocal = portalLocal;
