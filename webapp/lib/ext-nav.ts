// The starter's version of lib/ext-nav.ts: its local board's Boards page (Leads, Tasks and Packages) takes the Leads
// tab's place, as the starter's nav always had it; the leads' results stay on the Work plan's Leads page.
/** One page of this install's own in the nav. `wide`: only on the top bar (md and up); `lg`: only from lg up; `menu`: also
 *  in the profile menu, hidden where the top bar shows it; `replaces`: takes that main tab's place (same spot, every width);
 *  `prefix`: also current on the pages under it. */
export type ExtraNav = { href: string; label: string; icon: "flag" | "note" | "person-2"; wide?: true; lg?: boolean; menu?: "md:hidden" | "lg:hidden"; titleInNav?: true; replaces?: string; prefix?: true };

export const EXTRA_NAV: ExtraNav[] = [{ href: "/boards", label: "Boards", icon: "person-2", replaces: "/work-plan/leads", prefix: true }];

/** Links under the Decisions box to this install's own lists: none. */
export const BOX_LINKS: { href: string; label: string }[] = [];

/** Settings pages only one install has: none. */
export const EXTRA_SETTINGS: { href: string; label: string; detail: string; icon: "sparkles"; tile: string }[] = [];
