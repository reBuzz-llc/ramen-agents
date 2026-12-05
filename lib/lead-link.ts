// A link from somewhere else that names a lead on the Leads page. Plain code, so server and client files both import it.
export const LEAD_UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The lead a link names, whatever host it is on: /leads?lead=<id> or /leads/<id>. Only the id is taken from it, and the
 *  panel's own read decides whether this person may see that lead. */
export function leadInAnyLink(link: string | null | undefined): string | null {
  if (!link) return null;
  try {
    const u = new URL(link, "http://peek.local");
    const id = u.pathname === "/leads" ? u.searchParams.get("lead") : (/^\/leads\/([^/]+)\/?$/.exec(u.pathname)?.[1] ?? null);
    return id && LEAD_UUID.test(id) ? id.toLowerCase() : null;
  } catch {
    return null;
  }
}

/** A link from somewhere else (a notice's link) that names a lead on the Leads page: the lead's id, else null. */
export function leadInLink(link: string | null | undefined): string | null {
  if (!link) return null;
  try {
    const u = new URL(link, "http://peek.local");
    if (u.origin !== "http://peek.local" || u.pathname !== "/leads") return null;
    const id = u.searchParams.get("lead");
    return id && LEAD_UUID.test(id) ? id : null;
  } catch {
    return null;
  }
}
