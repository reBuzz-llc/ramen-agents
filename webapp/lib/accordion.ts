
/** The open section after a press on `clicked`: pressing the open one closes it; pressing another closes the open one. */
export function nextOpen(current: string | null, clicked: string): string | null {
  return current === clicked ? null : clicked;
}

/** The id a hash holds: without the "#", percent-decoded; a malformed escape keeps the raw text. */
export function idFromHash(hash: string): string {
  const raw = hash.replace(/^#/, "");
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

/** The section a hash points at: a section's own id, or the id of an element inside it (`containsId(section, id)`). */
export function sectionForHash(hash: string, ids: string[], containsId: (section: string, id: string) => boolean): string | null {
  const id = idFromHash(hash);
  if (!id) return null;
  if (ids.includes(id)) return id;
  return ids.find((s) => containsId(s, id)) ?? null;
}
