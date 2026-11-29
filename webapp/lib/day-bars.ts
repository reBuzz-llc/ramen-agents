
/** A day's bar is 20 px wide with 6 px between bars (w-5, gap-1.5). */
export const BAR_W = 20;
export const BAR_GAP = 6;
/** Never fewer than a week. */
export const MIN_BARS = 7;

/** The bars that fit in `width` px at their own size, at least MIN_BARS (a phone's narrow row) and at most the days the
 *  data holds. */
export function barsThatFit(width: number, held: number, o: { bar?: number; gap?: number; min?: number } = {}): number {
  const bar = o.bar ?? BAR_W, gap = o.gap ?? BAR_GAP, min = o.min ?? MIN_BARS;
  const fit = Math.floor((Math.max(0, width) + gap) / (bar + gap));
  return Math.max(Math.min(min, held), Math.min(held, fit));
}

export const weekStarts = (day: string) => new Date(`${day}T12:00:00`).getDay() === 1;

export const shortDate = (day: string) => `${day.slice(5, 7)}/${day.slice(8, 10)}`;
