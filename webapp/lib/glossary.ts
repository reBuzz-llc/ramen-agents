
export type GlossaryItem = { term: string; what: string; since: string };
export type GlossarySection = { title: string; items: GlossaryItem[] };
export type Glossary = { updated: string; sections: GlossarySection[] };

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

/** The file's sections, with anything malformed left out; empty when there is no file. */
export function parseGlossary(raw: unknown): Glossary {
  const o = (raw && typeof raw === "object" ? raw : {}) as { updated?: unknown; sections?: unknown };
  const sections = (Array.isArray(o.sections) ? o.sections : [])
    .map((s): GlossarySection => {
      const x = (s ?? {}) as { title?: unknown; items?: unknown };
      return {
        title: str(x.title),
        items: (Array.isArray(x.items) ? x.items : [])
          .map((i) => {
            const y = (i ?? {}) as { term?: unknown; what?: unknown; since?: unknown };
            return { term: str(y.term), what: str(y.what), since: str(y.since) };
          })
          .filter((i) => i.term),
      };
    })
    .filter((s) => s.title && s.items.length);
  return { updated: str(o.updated), sections };
}

const fold = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
/** The sections with only the items whose term or meaning holds every word of the query; empty sections dropped. */
export function filterGlossary(sections: GlossarySection[], query: string): GlossarySection[] {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return sections;
  return sections
    .map((s) => ({ ...s, items: s.items.filter((i) => { const t = fold(`${i.term} ${i.what} ${s.title}`); return words.every((w) => t.includes(w)); }) }))
    .filter((s) => s.items.length);
}

export function splitOpen(sections: GlossarySection[]): { entries: GlossarySection[]; open: GlossaryItem[] } {
  return {
    entries: sections.map((s) => ({ ...s, items: s.items.filter((i) => i.since) })).filter((s) => s.items.length),
    open: sections.flatMap((s) => s.items.filter((i) => !i.since)),
  };
}

export const STALE_DAYS = 7;
/** Whole days since the file's `updated` date (local), or null when it has none. */
export function daysSince(updated: string, now = Date.now()): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(updated)) return null;
  const [y, m, d] = updated.split("-").map(Number);
  const t = new Date(now);
  return Math.round((new Date(t.getFullYear(), t.getMonth(), t.getDate()).getTime() - new Date(y, m - 1, d).getTime()) / 86400e3);
}
