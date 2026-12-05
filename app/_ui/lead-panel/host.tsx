"use client";
// One lead panel for every page: a lead opens over the page the person is on, in the address as ?lead=<id> on that page
// (a reload or a shared link reopens it there; Back closes it), and closing it leaves them where they were, scroll, filters
// and anything they were typing kept: opening and closing change the address with the history API, never a navigation.
// The state passed is null: Next keeps its own state on each entry, and a call that passes that state back is skipped by
// its router, so the page would not see the lead in the address.
// The panel loads only when a lead opens. The panel's reads are the lead routes' own, checked on the server as everywhere.
import dynamic from "next/dynamic";
import { useSearchParams } from "next/navigation";
import { createContext, Suspense, useCallback, useContext, useEffect, useMemo, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { panel } from "@/lib/ui-classes";
import type { ViewPrefs } from "@/lib/view-prefs";
import type { Choices, Me } from "./lead-panel";
import { LEAD_UUID as UUID, leadInLink } from "@/lib/lead-link";

export { leadInLink };

const LeadPanel = dynamic(() => import("./lead-panel").then((m) => m.LeadPanel), {
  ssr: false,
  loading: () => <p role="status" className={`fixed inset-x-4 top-20 z-40 mx-auto max-w-xs ${panel} px-4 py-3 text-center text-sm shadow-lg`}>Opening the lead…</p>,
});

/** The address of a lead on the Leads page: a link's href, for a new tab, a copy, or a page without the host. */
export const leadAddress = (id: string) => `/leads?lead=${id}`;

type OpenOpts = { order?: string[] };
/** What a page tells the panel while it is shown: its suggestions for the fields, its order of leads for the arrows, and
 *  which leads it opens at all (a person's Taken page: their own). */
export type PagePanel = { choices?: Choices; order?: string[] | null; allow?: (id: string) => boolean };
type Ctx = { open: (id: string, opts?: OpenOpts) => void; setPage: (p: PagePanel | null) => void };
const HostCtx = createContext<Ctx | null>(null);

/** For a page: its panel settings while it is shown (memoize `p`: a new object re-renders the panel). */
export function useLeadPanelPage(p: PagePanel) {
  const c = useContext(HostCtx);
  const set = c?.setPage;
  useEffect(() => {
    set?.(p);
    return () => set?.(null);
  }, [set, p]);
}

/** The lead open over this page now, or null. */
export function useOpenLeadId(): string | null {
  const id = useSearchParams().get("lead");
  return id && UUID.test(id) ? id : null;
}

/** Open a lead over this page (the host in the layout), or on the Leads page where there is no host. */
export function useOpenLead(): (id: string, opts?: OpenOpts) => void {
  const c = useContext(HostCtx);
  return c?.open ?? ((id: string) => window.location.assign(leadAddress(id)));
}

/** A link to a lead that opens it over this page; a new tab, a copy or a modified click still goes to the Leads page. */
export function OpenLead({ id, order, className, children, ...rest }: { id: string; order?: string[]; className?: string; children: ReactNode } & Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, "href" | "onClick">) {
  const open = useOpenLead();
  const click = (e: MouseEvent<HTMLAnchorElement>) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    open(id, { order });
  };
  return (
    <a href={leadAddress(id)} onClick={click} className={className} data-open-lead {...rest}>
      {children}
    </a>
  );
}

function addressWith(id: string | null): string {
  const u = new URL(window.location.href);
  if (id) u.searchParams.set("lead", id);
  else u.searchParams.delete("lead");
  return `${u.pathname}${u.search}${u.hash}`;
}

/** The panel for the lead in the address, when this page leaves leads to the host. */
function PanelFromAddress({ me, order, page, pushedRef, onClosed }: { me: Me; order: string[] | null; page: PagePanel | null; pushedRef: React.MutableRefObject<boolean>; onClosed: () => void }) {
  const params = useSearchParams();
  const id = params.get("lead");
  const close = useCallback(() => {
    // opened from this page: Back returns to it as it was; opened from an address (a reload, a link): drop the lead from it
    if (pushedRef.current) {
      pushedRef.current = false;
      window.history.back();
    } else window.history.replaceState(null, "", addressWith(null));
    onClosed();
  }, [pushedRef, onClosed]);
  const step = useCallback((next: string) => window.history.replaceState(null, "", addressWith(next)), []);
  // closed by Back (or any change of address without a lead): nothing of this page's own history is left to undo
  useEffect(() => {
    if (!id) pushedRef.current = false;
  }, [id, pushedRef]);
  // the person's own view of the panel (field order, width), read once when a lead first opens
  const [view, setView] = useState<ViewPrefs | null | undefined>(undefined);
  const wanted = !!id && UUID.test(id);
  useEffect(() => {
    if (!wanted || view !== undefined) return;
    let live = true;
    fetch("/api/view-prefs")
      .then((r) => (r.ok ? r.json() : null))
      .then((b: { view?: ViewPrefs } | null) => live && setView(b?.view ?? null))
      .catch(() => live && setView(null));
    return () => {
      live = false;
    };
  }, [wanted, view]);
  if (!wanted || !id) return null;
  // a page that opens only some leads (a person's Taken page) leaves the others to the Leads page
  if (page?.allow && !page.allow(id)) return null;
  if (view === undefined) return null;
  const arrows = order ?? page?.order ?? null;
  return <LeadPanel key={id} id={id} me={me} view={view} onClose={close} order={arrows ?? undefined} onStep={arrows ? step : undefined} choices={page?.choices} />;
}

/** In the layout, for a signed-in person: opens leads over any page (useOpenLead, OpenLead). */
export function LeadPanelHost({ me, children }: { me: Me; children: ReactNode }) {
  const pushedRef = useRef(false);
  const [order, setOrder] = useState<string[] | null>(null);
  const open = useCallback((id: string, opts?: OpenOpts) => {
    if (!UUID.test(id)) return;
    setOrder(opts?.order ?? null);
    const already = new URL(window.location.href).searchParams.get("lead");
    if (already) window.history.replaceState(null, "", addressWith(id));
    else {
      window.history.pushState(null, "", addressWith(id));
      pushedRef.current = true;
    }
  }, []);
  const [page, setPage] = useState<PagePanel | null>(null);
  const value = useMemo(() => ({ open, setPage }), [open]);
  const closed = useCallback(() => setOrder(null), []);
  return (
    <HostCtx.Provider value={value}>
      {children}
      <Suspense fallback={null}>
        <PanelFromAddress me={me} order={order} page={page} pushedRef={pushedRef} onClosed={closed} />
      </Suspense>
    </HostCtx.Provider>
  );
}
