// @ts-expect-error TS5097 -- the extension lets Node's own test runner load it; the bundlers resolve it the same
import { newFinds, norm, parseFinds, withDeclined } from "./provider-finds.ts";
// @ts-expect-error TS5097 -- the same
import { SET_ON_DASHBOARD } from "./provider-models.ts";
import type { Find, FindRow, HandFind, RemovedKey, Verdict, VerdictFile } from "./provider-finds";

const SLUG = /^[a-z0-9][a-z0-9._-]{0,60}$/;
export const slugOfName = (name: string) => name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 60);

/** The providers added by hand, as finds. */
export function handFinds(file: VerdictFile): Find[] {
  return (file.by_hand ?? []).map((h: HandFind) => ({
    name: h.name, slug: h.slug, found: h.added_at.slice(0, 10), endpoint: h.endpoint, free: "", models: [], why: "Added by hand on the dashboard; the Scout did not find it.", sources: [],
    kind: h.kind, byHand: true,
  }));
}
/** The Scout's finds and the ones added by hand (the Scout's wins when it later finds the same one). */
export function allFinds(md: string, file: VerdictFile): Find[] {
  const scout: Find[] = parseFinds(md);
  const have = new Set(scout.map((f) => f.slug));
  return [...scout, ...handFinds(file).filter((h) => !have.has(h.slug))];
}

export type DeletedKey = { name: string; stored: string; at: string };
/** The deleted keys in common-data/keys/deleted/, as Delete names them ("<name>.key.<YYYYMMDDHHMMSS>", local time), newest
 *  first. A file named any other way was put there by hand and is left alone. */
export function deletedKeys(names: string[]): DeletedKey[] {
  const out: DeletedKey[] = [];
  for (const stored of names) {
    const m = /^([a-z0-9][a-z0-9._-]{0,60})\.key\.(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(stored);
    if (m) out.push({ name: m[1], stored, at: `${m[2]}-${m[3]}-${m[4]} ${m[5]}:${m[6]}` });
  }
  return out.sort((a, b) => b.stored.slice(-14).localeCompare(a.stored.slice(-14)));
}

export function keyNamesFor(f: { name: string; slug: string }, names: Iterable<string>): string[] {
  const all = [...names];
  const mine = [norm(f.name), norm(f.slug)];
  const exact = all.filter((k) => k === f.slug);
  const same = all.filter((k) => k !== f.slug && mine.includes(norm(k)));
  const starts = all.filter((k) => k !== f.slug && !mine.includes(norm(k)) && norm(k).length >= 6 && mine.some((m) => m.startsWith(norm(k))));
  return [...exact, ...same, ...starts];
}

/** A find's deleted key: none on file, and a deleted one that is its own. The note is the mark's that records the removal
 *  (a mark by the deleted key's name that is not "usable"), so the row says why it went. */
export function removedOf(f: FindRow, deleted: DeletedKey[], marks: Verdict[]): RemovedKey | null {
  if (f.onFile || f.declined) return null;
  const names = keyNamesFor(f, new Set(deleted.map((d) => d.name)));
  if (!names.length) return null;
  const d = deleted.find((x) => x.name === names[0]) as DeletedKey;
  const mark = names.map((n) => marks.find((v) => v.verdict !== "usable" && (norm(v.slug) === norm(n) || norm(v.name) === norm(n)))).find(Boolean);
  return { file: `${d.name}.key`, at: d.at, note: mark?.note ?? "" };
}

/** Every unmarked find as the Finds tab shows it: the Scout's and the ones added by hand, with the key on file, the decline
 *  from the Scout's list, the address entered on the dashboard, and the deleted key. */
export function findRows(input: { md: string; file: VerdictFile; keys: Set<string>; chain: { name: string; host: string; file: string }[]; deleted: string[] }): FindRow[] {
  const rows: FindRow[] = withDeclined(newFinds(allFinds(input.md, input.file), input.file, input.keys, input.chain), input.md);
  const del = deletedKeys(input.deleted);
  return rows.map((r) => ({ ...r, correction: input.file.corrections?.[r.slug] ?? null, removed: removedOf(r, del, input.file.providers) }));
}
/** New finds are the ones with no key on file, not declined in the Scout's list, and not removed by the owner. */
export const isNewFind = (f: FindRow) => !f.onFile && !f.declined && !f.removed;

/** Whether a find may be asked as a model provider: the Scout says so (or says nothing), it was added by hand as one, or
 *  the Scout found no API and an address was entered on the dashboard. A tool never is. */
export function asksAsModel(f: { kind?: string } | null | undefined, corrected: boolean): boolean {
  if (!f) return false;
  return !f.kind || f.kind === "model" || (f.kind === "none" && corrected);
}

export function withCorrection(file: VerdictFile, finds: Find[], slug: string, endpoint: string, now = new Date()): VerdictFile | string {
  const f = finds.find((x) => x.slug === slug);
  if (!f) return "no such find";
  if (f.kind !== "none") return "only a find the Scout recorded as \"no API found\" takes an address here: the others have their Endpoint field";
  return { ...file, corrections: { ...(file.corrections ?? {}), [slug]: { endpoint, at: now.toISOString().slice(0, 19), by: SET_ON_DASHBOARD } } };
}
export function withoutCorrection(file: VerdictFile, slug: string): VerdictFile | string {
  if (!file.corrections?.[slug]) return "no address was entered for it";
  return { ...file, corrections: Object.fromEntries(Object.entries(file.corrections).filter(([k]) => k !== slug)) };
}

/** The marks file with a provider or tool added by hand. Refused when the name is already a find, a mark or a key on file,
 *  so nothing is overwritten and no card is doubled. `endpoint`: a checked public https address, or "" (a tool may have none). */
export function withHandFind(file: VerdictFile, finds: Find[], keys: Set<string>, e: { name: string; kind: string; endpoint: string }, now = new Date()): VerdictFile | string {
  const name = e.name.replace(/\s+/g, " ").trim().slice(0, 80);
  if (name.length < 2) return "give it a name";
  const slug = slugOfName(name);
  if (!SLUG.test(slug)) return "that name gives no key file name: use letters or digits";
  if (e.kind !== "model" && e.kind !== "tool") return "say whether it is a model provider or a tool";
  if (e.kind === "model" && !e.endpoint) return "a model provider needs its API address (an OpenAI client's base_url)";
  if (finds.some((f) => f.slug === slug || norm(f.name) === norm(name))) return `${name} is already on the list: use its card`;
  if (file.providers.some((v) => norm(v.slug) === norm(slug) || norm(v.name) === norm(name))) return `${name} already has a mark (Your marks or Marked unusable): change it there`;
  if (keys.has(slug)) return `a key named ${slug}.key is already on file: attach it to a find, or use another name`;
  const entry: HandFind = { name, slug, kind: e.kind, endpoint: e.endpoint, added_at: now.toISOString().slice(0, 19), by: SET_ON_DASHBOARD };
  return { ...file, by_hand: [...(file.by_hand ?? []), entry] };
}
export function withoutHandFind(file: VerdictFile, slug: string): VerdictFile | string {
  if (!(file.by_hand ?? []).some((h) => h.slug === slug)) return "it was not added by hand";
  const corrections = Object.fromEntries(Object.entries(file.corrections ?? {}).filter(([k]) => k !== slug));
  return { ...file, by_hand: (file.by_hand ?? []).filter((h) => h.slug !== slug), corrections };
}

export type HandKey = { name: string; file: string; /**/ mode: string | null; /** the find it most likely belongs to */ suggest: string | null };
/** Keys saved by hand: a .key file that nothing names. `claimed`: the key names a provider the bots know, a service or
 *  code on this Mac uses (the key overview's rows that are not "Other", and any with a live user). A find's, a hand-added
 *  provider's or a mark's own key name is known too. */
export function handSavedKeys(input: { files: { name: string; mode: number }[]; claimed: Set<string>; finds: Find[]; marks: Verdict[] }): HandKey[] {
  const cards = new Set([...input.finds.map((f) => f.slug), ...input.marks.map((v) => v.slug)]);
  return input.files
    .filter((k) => SLUG.test(k.name) && !input.claimed.has(k.name) && !cards.has(k.name))
    .map((k) => {
      const perm = k.mode & 0o777;
      const suggest = input.finds.find((f) => keyNamesFor(f, [k.name]).length > 0)?.slug ?? null;
      return { name: k.name, file: `${k.name}.key`, mode: perm === 0o600 ? null : perm.toString(8).padStart(3, "0"), suggest };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Why a hand-saved key cannot be tied to a find, or null when it may: only a key from that list, only to a find on the
 *  list, never over a key already on file, and never a key something uses under its present name. */
export function attachRefusal(input: { key: string; slug: string; hand: HandKey[]; finds: Find[]; keys: Set<string>; users: string[] }): string | null {
  if (!input.hand.some((h) => h.name === input.key)) return `${input.key}.key is not among the keys saved by hand: reload the page`;
  if (!input.finds.some((f) => f.slug === input.slug)) return "no such find";
  if (input.key === input.slug) return "it already has that name";
  if (input.keys.has(input.slug)) return `${input.slug}.key is already on file: nothing is overwritten`;
  if (input.users.length) return `${input.key}.key is in use under this name (${input.users.join("; ")}): renaming it would stop them`;
  return null;
}
