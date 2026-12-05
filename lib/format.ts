// Small formatters used by more than one page. Pure: no "use client", no server-only imports, so server and client
// code can both import it. Each prints exactly what the page copies it replaced printed.

/** A byte count as "KB" (at least 1 KB, rounded) below 1 MB, else "MB" with one decimal. 0 -> "1 KB", 1572864 -> "1.5 MB". */
export const fileSize = (bytes: number): string =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1048576).toFixed(1)} MB`;

/** A date as day, short month and year in the viewer's locale and time zone ("Mar 4, 2026" in en-US). */
export const formatDay = (iso: string): string =>
  new Date(iso).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

/** Short month, day, hour and minute in the viewer's locale and time zone ("Mar 4, 9:05 AM" in en-US). */
export const formatWhen = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });

/** Day, short month, two-digit hour and minute in the viewer's locale and time zone ("Mar 4, 09:05 AM" in en-US). */
export const formatDayTime = (iso: string): string =>
  new Date(iso).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Two-digit hour and minute in the viewer's locale and time zone ("09:05 AM" in en-US). Takes a Date or an ISO string. */
export const formatTime = (at: Date | string): string =>
  new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** Always English (en-US): short month, day, hour and minute in the given time zone ("Mar 4, 9:05 AM"). With no zone,
 *  or a zone name the runtime does not know, the runtime's own clock is used. */
export const formatWhenIn = (at: Date | string, tz?: string | null): string => {
  const d = new Date(at);
  const o = { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" } as const;
  try {
    return d.toLocaleString("en-US", { ...o, timeZone: tz || undefined });
  } catch {
    return d.toLocaleString("en-US", o);
  }
};
