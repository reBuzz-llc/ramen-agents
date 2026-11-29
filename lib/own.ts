// The seam between shared pages and features this copy of Peek does not have: each answers nothing.
import type { Db } from "./db";
import type { leadCells } from "./db/schema";

/** A short label beside a cell on Leads' Table. */
export type Chip = { label: string; tone: "good" | "bad" | "none" };
/** What Leads shows from such features: header links, lines under the title, and chips per lead and column. */
export type LeadsExtras = { links: { href: string; label: string }[]; lines: string[]; chips: Record<string, Record<string, Chip[]>> };

export async function leadsExtras(_db: Db, _tenantId: string, _manages: boolean): Promise<LeadsExtras> {
  return { links: [], lines: [], chips: {} };
}

export async function onLeadWrite(
  _tx: Db,
  _w: { tenantId: string; leadId: string; written: string[]; person: boolean; importing: boolean; who: Omit<typeof leadCells.$inferInsert, "tenantId" | "leadId" | "column"> },
): Promise<void> {}

export async function settingsAction(_db: Db, _action: string, _form: FormData): Promise<{ message: string } | { res: Response } | null> {
  return null;
}

export const ownActivity = { valueColumns: [] as string[], settingsWords: {} as Record<string, string>, words: (_columns: { column: string; value: unknown }[]): string[] => [] };
