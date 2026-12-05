
const p = (n: number) => String(n).padStart(2, "0");

/** A moment as local "YYYY-MM-DDTHH:MM:SS" (no zone, no milliseconds). */
export function localIso(ms: number = Date.now()): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

/** A moment's local date, "YYYY-MM-DD" (a Date or milliseconds; now when none). */
export function localDay(at: Date | number = Date.now()): string {
  const d = typeof at === "number" ? new Date(at) : at;
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function hhmmOf(iso: string): string {
  return iso.slice(11, 16);
}

export function localHhmm(at: string): string {
  const d = new Date(at);
  return Number.isNaN(d.getTime()) ? "" : `${p(d.getHours())}:${p(d.getMinutes())}`;
}
