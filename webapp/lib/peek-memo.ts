// A five-minute memory of small Peek reads made while a page renders, so Peek's database sends less. A page that re-renders every few seconds, or one row per open item, then asks Peek once in five minutes per
// address. Only an answer is kept (a failed read is asked again next time), two renders at once share one read, and a
// read that decides something (whether a note may be filed, whether a post may go) never goes through here. Pure, no
// imports, so Node's own test runner loads it.
export const PEEK_MEMO_MS = 5 * 60_000;

type Entry = { at: number; value: unknown };
const store = () => ((globalThis as { __peekMemo?: Map<string, Entry> }).__peekMemo ??= new Map());
const runs = () => ((globalThis as { __peekMemoRuns?: Map<string, Promise<unknown>> }).__peekMemoRuns ??= new Map());

/** The kept answer for `key` while younger than `ms`; else `read()`, kept when it is not null. */
export async function peekMemo<T>(key: string, read: () => Promise<T | null>, o: { now?: number; ms?: number } = {}): Promise<T | null> {
  const now = o.now ?? Date.now();
  const hit = store().get(key);
  if (hit && now - hit.at < (o.ms ?? PEEK_MEMO_MS)) return hit.value as T;
  const on = runs().get(key);
  if (on) return on as Promise<T | null>;
  const run = read()
    .then((v) => {
      if (v !== null && v !== undefined) store().set(key, { at: now, value: v });
      return v;
    })
    .finally(() => runs().delete(key));
  runs().set(key, run);
  return run;
}

/** For tests: forget every kept answer. */
export const forgetPeekMemo = () => store().clear();
