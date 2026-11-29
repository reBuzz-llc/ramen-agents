
/** The bar shows only when the page takes longer than this, so a fast page does not flicker. */
export const NAV_SHOW_MS = 150;
/** After this the bar becomes one plain line with a retry: never a silent hang. */
export const NAV_SLOW_MS = 10_000;

/** The address a click on a link goes to when it changes the page inside this app, else "". A new tab, a download, another
 *  site, an API or build file, or the same page (a #fragment, or the page already shown) is not a page change. */
export function navTarget(href: string, target: string, download: boolean, current: string): string {
  if (download || (target && target !== "_self")) return "";
  let u: URL, c: URL;
  try {
    c = new URL(current);
    u = new URL(href, c);
  } catch {
    return "";
  }
  if (u.origin !== c.origin || !/^https?:$/.test(u.protocol)) return "";
  if (/^\/(api|_next)\//.test(u.pathname)) return "";
  if (u.pathname.replace(/\/$/, "") === c.pathname.replace(/\/$/, "") && u.search === c.search) return "";
  return u.href;
}

export function pageLabel(text: string, pathname: string): string {
  const t = text.split(":")[0].replace(/\s+/g, " ").trim();
  if (t && t.length <= 40) return t;
  const seg = pathname.split("/").filter(Boolean).pop() ?? "";
  return seg ? seg[0].toUpperCase() + seg.slice(1).replace(/-/g, " ") : "Home";
}

export const slowLine = (label: string) => `Still loading ${label}…`;
