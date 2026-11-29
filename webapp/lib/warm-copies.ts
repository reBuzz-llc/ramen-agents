export const WARM_DELAY_MS = 15_000;
const g = globalThis as { __warmStarted?: boolean };

export function startWarm(o: { env?: string; delayMs?: number; reads?: (() => Promise<unknown>)[] } = {}): boolean {
  if ((o.env ?? process.env.NODE_ENV) !== "production" || g.__warmStarted) return false; // a dev server on a scratch copy reads nothing
  g.__warmStarted = true;
  const reads = o.reads ?? [async () => (await import("./lead-results")).leadResults(), async () => (await import("./ceo-measure")).ceoMeasure()];
  const timer = setTimeout(() => void Promise.allSettled(reads.map((r) => r())), o.delayMs ?? WARM_DELAY_MS);
  timer.unref?.();
  return true;
}
