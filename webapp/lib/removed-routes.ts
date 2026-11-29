export const REMOVED_ROUTES = ["/bots/:path*", "/chatroom", "/requests", "/send-today", "/family-review"] as const;

/** Whether a path is one of the removed pages (what the redirects above match). */
export function isRemoved(pathname: string): boolean {
  const p = pathname.replace(/\/+$/, "") || "/";
  return p === "/bots" || p.startsWith("/bots/") || ["/chatroom", "/requests", "/send-today", "/family-review"].includes(p);
}
