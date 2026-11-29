type Full = { cards: { slug: string; state: { word: string }; last?: { words?: string | null } | null }[]; stopped: { slug: string; retired?: boolean }[] };
export type BoardNow = { cards: { slug: string; state: { word: string }; last: { words: string | null } | null }[]; stopped: { slug: string; retired: boolean }[] };
export type NowLine = { state: string | null; last: string | null; retired: boolean };

export const boardNow = (b: Full): BoardNow => ({
  cards: b.cards.map((c) => ({ slug: c.slug, state: { word: c.state.word }, last: c.last ? { words: c.last.words ?? null } : null })),
  stopped: b.stopped.map((s) => ({ slug: s.slug, retired: s.retired === true })),
});

/** What each card's header says, from the small answer or the full board alike. */
export function nowLines(b: Full | BoardNow | null | undefined): Map<string, NowLine> {
  const m = new Map<string, NowLine>();
  for (const c of b?.cards ?? []) m.set(c.slug, { state: c.state.word, last: c.last?.words ?? null, retired: false });
  for (const st of b?.stopped ?? []) m.set(st.slug, { state: null, last: null, retired: st.retired === true });
  return m;
}
