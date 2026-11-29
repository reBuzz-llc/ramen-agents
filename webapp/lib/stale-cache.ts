export type CacheNote = { at: number; refreshing: boolean; failed: string };
type Slot = { at: number; data: unknown; run: Promise<void> | null; failed: string; failedAt: number };
export type Slots = Map<string, Slot>;

const g = globalThis as { __staleSlots?: Slots };
const RETRY_MS = 60_000;

export async function staleWhile<T>(key: string, load: () => Promise<T>, o: { ttlMs: number; retryMs?: number; now?: () => number; slots?: Slots; background?: boolean }): Promise<{ data: T | null; note: CacheNote }> {
  const slots = o.slots ?? (g.__staleSlots ??= new Map());
  const now = o.now ?? Date.now;
  const retry = o.retryMs ?? RETRY_MS;
  let s = slots.get(key);
  if (!s) slots.set(key, (s = { at: 0, data: null, run: null, failed: "", failedAt: 0 }));
  const slot = s;
  const start = () =>
    (slot.run ??= (async () => {
      try {
        const data = await load();
        Object.assign(slot, { data, at: now(), failed: "", failedAt: 0 });
      } catch (err) {
        Object.assign(slot, { failed: (err instanceof Error ? err.message : String(err)).slice(0, 300), failedAt: now() });
      } finally {
        slot.run = null;
      }
    })());
  // with no copy a read always tries (one at a time), so a failed read at server start leaves the first open as it always was;
  // the minute's pause is only for refreshing a copy the page can already show
  const pausedAfterFailure = slot.failedAt > 0 && now() - slot.failedAt < retry;
  if (slot.data === null && !o.background) await start();
  else if (slot.data === null ? !pausedAfterFailure : now() - slot.at >= o.ttlMs && !pausedAfterFailure) void start();
  return { data: slot.data as T | null, note: { at: slot.at, refreshing: slot.run !== null, failed: slot.failed } };
}
