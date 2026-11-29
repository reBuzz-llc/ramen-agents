// The starter's version of lib/blog-held.ts: a blog that holds its weekly
// post when a check fails and the dashboard says so; the starter has no blog, so there is never a held post to report.
export const BLOG_ALERT_BOT = { slug: "blog", name: "Blog" };

export type BlogHeld = { at: string };

export function parseHeld(_raw: unknown): BlogHeld | null {
  return null;
}

export const heldKey = (_h: BlogHeld) => "";

export function heldAlert(_h: BlogHeld): { title: string; body: string } {
  return { title: "", body: "" };
}

export function heldClearedLine(_r: { at: string; downMin: number | null }): string {
  return "";
}

export const heldToTell = (_h: BlogHeld, _told: Record<string, number>): string | null => null;

export function clearHeld(_alerts: { type: string; at: string; resolved?: { at: string; downMin: number | null } }[], _told: Record<string, number>, _okAt: number): number {
  return 0;
}

/** The alert kind: never listed, since the starter has no blog. */
export const BLOG_ALERT_TYPE = { label: "", detail: "", notify: false, tile: "bg-sys-red", icon: "stop" } as const;
export const BLOG_ALERTS = false;
