"use client";
// The Leads board, the team's working board. Board tab: a filterable table (status, borough,
// industry group, score, draft, role, Mine, Corrected by the team) with status chips; Table tab: the same filters over
// every cell as a grid (lead-table.tsx); a row in either opens the drawer, where a
// person edits any cell (saved as that person into the lead's history), takes the next step with one click, takes the
// lead, and copies a draft. Send next tab: the Validator's pick of what to send next, with take, copy and mark sent.
import { EmptyNote } from "@/app/_ui/empty-note";
import { FilterSelect } from "@/app/_ui/filter-select";
import Link from "next/link";
import PixelLoader from "@/app/pixel-loader";
import { useFollowUpCount } from "@/app/use-follow-up-count";
import FollowUpView from "./follow-up-view";
import { useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { agentName } from "@/lib/agent-names";
import { EDITED_FILTERS, editedMatches, FILTER_KEYS, industryGroup, leadsTab, NOT_TAKEN, SITE_FILTERS, siteMatches, toolOptions, toolsMatch } from "@/lib/lead-filters";
import { withSample } from "@/lib/sample-site";
import { type ViewPrefs } from "@/lib/view-prefs";
import { withAttachments } from "@/lib/attachment-line";
import { emailSteps } from "@/lib/lead-workflow";
import type { LeadsExtras } from "@/lib/own";
import type { ResearchFirst } from "@/lib/research-first";
import type { SendNext } from "@/lib/send-next";
import { control, Field } from "../ui";
import { Chip } from "./chip";
import LeadTable, { type TableRow } from "./lead-table";
import ReplyWeeksBlock from "./reply-weeks";
import type { ReplyWeeks } from "@/lib/reply-weeks";
import { useLeadPanelPage, useOpenLead, useOpenLeadId } from "@/app/_ui/lead-panel/host";
import { copyText } from "@/app/_ui/copy-text";
import { pageTitle, panel } from "@/lib/ui-classes";
import { claim, Clip, patch, type Choices, type Me } from "@/app/_ui/lead-panel/lead-panel";

export type BoardRow = {
  id: string;
  business: string;
  website: string | null;
  city: string | null;
  state: string | null;
  industry: string | null;
  contactPerson: string | null;
  contactRole: string | null;
  package: string | null;
  leadScore: number | null;
  emailStatus: string | null;
  whatsappStatus: string | null;
  result: string | null;
  sentBy: string[] | null;
  hasDraft: boolean;
  hasWhatsapp: boolean;
  takenBy: string | null;
  toolsOnSite?: string[] | null;
  mine: boolean;
  corrected: boolean;
  updatedAt: string;
};
/** manages: an owner or manager (the drawer's extras may let them record more). */

type F = { q: string; email: string; whatsapp: string; city: string; industry: string; taken: string; edited: string; tools: string; site: string; mine: boolean; corrected: boolean };
const NONE: F = { q: "", email: "", whatsapp: "", city: "", industry: "", taken: "", edited: "", tools: "", site: "", mine: false, corrected: false };
/** The text filters a link may set in the address (?whatsapp=WhatsApp%20Verified): the Guide links the board filtered. */
const NOT_SET = "(not set)";

function counts(rows: BoardRow[], key: (r: BoardRow) => string) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(key(r), (m.get(key(r)) ?? 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}

function matches(r: BoardRow, f: F, now: number) {
  if (f.q) {
    const hay = `${r.business} ${r.website ?? ""} ${r.contactPerson ?? ""} ${r.industry ?? ""} ${r.city ?? ""}`.toLowerCase();
    if (!hay.includes(f.q.toLowerCase())) return false;
  }
  if (f.email && (r.emailStatus ?? NOT_SET) !== f.email) return false;
  if (f.whatsapp && (r.whatsappStatus ?? NOT_SET) !== f.whatsapp) return false;
  if (f.city && (r.city || NOT_SET) !== f.city) return false;
  if (f.industry && industryGroup(r.industry ?? "") !== f.industry) return false;
  if (f.taken && (r.takenBy || NOT_TAKEN) !== f.taken) return false;
  if (!editedMatches(r.updatedAt, f.edited, now)) return false;
  if (!toolsMatch(r.toolsOnSite, f.tools)) return false;
  if (!siteMatches(r, f.site)) return false;
  if (f.mine && !r.mine) return false;
  if (f.corrected && !r.corrected) return false;
  return true;
}

/** The pill row under Search: with nothing typed, the board's most common boroughs and industries; while typing, the
 *  businesses, places and industries that contain it. A tap puts the pill's word in the search. */
export function searchHints(rows: BoardRow[], q: string): { kind: string; value: string; count: number }[] {
  const tally = (pick: (r: BoardRow) => string | null, kind: string) => {
    const m = new Map<string, number>();
    for (const r of rows) {
      const v = pick(r)?.trim();
      if (v) m.set(v, (m.get(v) ?? 0) + 1);
    }
    return [...m].map(([value, count]) => ({ kind, value, count }));
  };
  const places = tally((r) => r.city, "in");
  const trades = tally((r) => r.industry, "industry");
  const typed = q.trim().toLowerCase();
  if (!typed) {
    const top = (xs: typeof places) => xs.sort((a, b) => b.count - a.count || a.value.localeCompare(b.value)).slice(0, 4);
    return [...top(places), ...top(trades)];
  }
  const hit = (x: { value: string }) => x.value.toLowerCase().includes(typed) && x.value.toLowerCase() !== typed;
  const names = tally((r) => r.business, "business");
  return [...places.filter(hit), ...trades.filter(hit), ...names.filter(hit)].sort((a, b) => b.count - a.count).slice(0, 8);
}

function Toggle({ label, on, set, count }: { label: string; on: boolean; set: (v: boolean) => void; count?: number }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => set(!on)}
      className={`inline-flex min-h-11 items-center gap-1 rounded-full border px-3 text-sm ${on ? "border-accent bg-accent-tint font-semibold" : "border-line bg-panel hover:border-accent"}`}
    >
      {on ? <span aria-hidden>✓</span> : null}
      {label}
      {count !== undefined ? <span className="text-xs text-muted tabular-nums">{count}</span> : null}
    </button>
  );
}

const NO_ROWS: TableRow[] = [];

export default function LeadsView({
  rows: firstRows,
  total = firstRows.length,
  next,
  research = { generatedAt: null, bar: null, rows: [], wait: 0, long: 0 },
  me,
  tab: serverTab,
  canImport = false,
  canMarkSent = false,
  canSampleTest = false,
  openId = null,
  unavailable = false,
  filters = {},
  view = null,
  extras = null,
  replies = null,
}: {
  rows: TableRow[];
  /** Every live lead's count: the page carries the first rows, the rest come from /api/leads/rows. */
  total?: number;
  next: SendNext;
  /** Research first: the leads waiting for a person's pain point, from the Validator's list. */
  research?: ResearchFirst;
  me: Me;
  tab: "board" | "table" | "send" | "followup" | "research";
  canImport?: boolean;
  /** Mark already sent: owners and managers (a member imports). */
  canMarkSent?: boolean;
  /** Owners and managers see the sample link test's results. */
  canSampleTest?: boolean;
  openId?: string | null;
  unavailable?: boolean;
  filters?: Partial<Record<(typeof FILTER_KEYS)[number], string>>;
  view?: ViewPrefs | null;
  /** What the company's own features add to Leads (lib/own.ts): header links, lines under the title, cell chips. */
  extras?: LeadsExtras | null;
  /** Sent and replied per channel, the last 7 days and the 7 before. */
  replies?: ReplyWeeks | null;
}) {
  // The whole board: the page brings the first rows at once and the rest arrive from
  // /api/leads/rows, which answers 304 while the board is unchanged (the browser keeps its copy). After an edit the page
  // refreshes, the first rows come in fresh and the whole board is asked again; until it arrives, the fresh rows are laid
  // over the copy held, so an edit shows at once.
  // The tabs switch in the browser. The address is the source of which tab is open; a tab's rows are kept once they
  // came, and asked again each time it opens (304 while the board is unchanged). Send next and Research first are read again
  // behind what is on the screen, so a teammate's mark appears within a moment.
  const router = useRouter();
  const tab = leadsTab(useSearchParams().get("tab"));
  const [held, setHeld] = useState<Partial<Record<"board" | "table", TableRow[]>>>({});
  const heldTabs = useRef(new Set<string>());
  const base = tab === serverTab ? firstRows : NO_ROWS;
  useEffect(() => {
    if (tab === "send" || tab === "followup" || tab === "research" || (tab === serverTab && firstRows.length >= total)) return;
    let live = true;
    const load = (more: string) => fetch(`/api/leads/rows?tab=${tab}${more}`, { credentials: "same-origin" }).then((r) => (r.ok ? (r.json() as Promise<{ rows: TableRow[] }>) : null));
    const keep = (list?: TableRow[]) => {
      if (!live || !list) return;
      heldTabs.current.add(tab);
      setHeld((h) => ({ ...h, [tab]: list }));
    };
    void (async () => {
      if (tab !== serverTab && !heldTabs.current.has(tab)) keep((await load("&first=1"))?.rows);
      if (live) keep((await load(""))?.rows);
    })().catch(() => undefined);
    return () => {
      live = false;
    };
  }, [firstRows, serverTab, tab, total]);
  const full = tab === "board" || tab === "table" ? (held[tab] ?? null) : null;
  const rows = useMemo(() => {
    if (!full || base.length >= total) return base;
    const fresh = new Map(base.map((r) => [r.id, r]));
    // merged, not replaced: the Table's first rows come without their long cells, the full rows keep them
    return full.map((r) => (fresh.has(r.id) ? ({ ...r, ...fresh.get(r.id) } as TableRow) : r));
  }, [full, base, total]);
  const loading = tab !== "send" && tab !== "followup" && tab !== "research" && rows.length < total;
  // a tab with nothing to show yet
  const pendingTab: string | null = loading && rows.length === 0 ? tab : null;
  const followUps = useFollowUpCount();
  const goTab = (key: typeof tab) => (e: React.MouseEvent) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return; // a new tab or window stays a normal link
    e.preventDefault();
    if (key === tab) return;
    const u = new URL(window.location.href);
    if (key === "send") u.searchParams.delete("tab");
    else u.searchParams.set("tab", key);
    window.history.pushState(null, "", u);
    if (key === "send" || key === "research") router.refresh();
  };
  const [f, setF] = useState<F>({ ...NONE, ...filters });
  // the moment the Last edited filter measures from: held, so a redraw cannot move a row in or out
  const [filterNow] = useState(() => Date.now());
  const [gone, setGone] = useState(unavailable);
  // the older ?open=<id> address becomes the canonical ?lead=<id> (the host opens the panel from it)
  useEffect(() => {
    try {
      const u = new URL(window.location.href);
      const old = u.searchParams.get("open");
      if (old === null) return;
      u.searchParams.delete("open");
      if (!u.searchParams.get("lead")) u.searchParams.set("lead", old);
      window.history.replaceState(null, "", u);
    } catch {
      /* an address the browser will not rewrite: the lead can still be opened from its row */
    }
  }, []);
  // the filters in the address as they change, so a filtered view can be shared or reloaded
  useEffect(() => {
    try {
      const u = new URL(window.location.href);
      for (const k of FILTER_KEYS) {
        if (f[k]) u.searchParams.set(k, f[k]);
        else u.searchParams.delete(k);
      }
      if (u.href !== window.location.href) window.history.replaceState(window.history.state, "", u);
    } catch {
      /* an address the browser will not rewrite: the filters still work */
    }
  }, [f]);
  // the count beside each "No website" chip: the rows it would show under the other filters
  const siteCounts = useMemo(() => {
    const rest = rows.filter((r) => matches(r, { ...f, site: "" }, filterNow));
    return Object.fromEntries(SITE_FILTERS.map(([k]) => [k, rest.filter((r) => siteMatches(r, k)).length]));
  }, [rows, f, filterNow]);
  // a load that names a lead: its row scrolled into view, the filters as they were
  useEffect(() => {
    if (!openId) return;
    const t = setTimeout(() => document.querySelector(`[data-lead="${openId}"]`)?.scrollIntoView({ block: "center" }), 50);
    return () => clearTimeout(t);
  }, [openId]);
  const shown = useMemo(() => rows.filter((r) => matches(r, f, filterNow)), [rows, f, filterNow]);
  // The panel's arrows walk the list on screen. The list is noted when a lead is opened, so a lead that a save takes
  // out of the filter does not lose its place; a link that opens a lead uses the list as it stands.
  const [tableOrder, setTableOrder] = useState<string[]>([]);
  const [followOrder, setFollowOrder] = useState<string[]>([]);
  const order = useMemo(
    () => (tab === "table" ? tableOrder : tab === "board" ? shown.map((r) => r.id) : tab === "followup" ? followOrder : tab === "research" ? research.rows.map((r) => r.id) : next.rows.map((r) => r.id)),
    [tab, tableOrder, shown, followOrder, research.rows, next.rows],
  );
  // the host's panel walks the list noted when the lead was opened (so a save that takes it out of the filter keeps its place)
  const open = useOpenLeadId();
  const openHost = useOpenLead();
  const openLead = (id: string) => openHost(id, { order });
  // an arrow or a link that changes the lead: its row scrolled into view
  useEffect(() => {
    if (open) document.querySelector(`[data-lead="${open}"]`)?.scrollIntoView({ block: "nearest" });
  }, [open]);
  const hints = useMemo(() => searchHints(rows, f.q), [rows, f.q]);
  const on = (k: keyof F) => (v: string | boolean) => setF({ ...f, [k]: v });
  const opts = (key: (r: BoardRow) => string) => counts(rows, key).map(([v, n]) => [v, `${v} (${n})`] as [string, string]);
  // Choices for the drawer's free-text cells: what the board already holds.
  const choices = useMemo<Choices>(
    () => ({
      package: [...new Set(rows.map((r) => r.package).filter(Boolean) as string[])].sort(),
      industry: [...new Set(rows.map((r) => r.industry).filter(Boolean) as string[])].sort(),
      location: [...new Set(rows.filter((r) => r.city).map((r) => [r.city, r.state, "USA"].filter(Boolean).join(", ")))].sort(),
    }),
    [rows],
  );
  useLeadPanelPage(useMemo(() => ({ choices, order }), [choices, order]));
  // The Table tab takes the window's full width; the title, tabs and filters keep the page's width
  // so they line up with the top bar.
  const wide = tab === "table";
  const narrow = wide ? "mx-auto max-w-[61.5rem]" : "";
  return (
    <div data-wide={wide || undefined}>
      <div className={`flex flex-wrap items-center justify-between gap-3 ${narrow}`}>
        <h1 className={pageTitle}>Leads</h1>
        {canImport || canMarkSent || canSampleTest ? (
          <div className="flex flex-wrap gap-2">
            {canSampleTest ? (
              <>
                {extras?.links.map((l) => (
                  <Link key={l.href} href={l.href} className="inline-flex h-11 items-center rounded-full border border-line bg-panel px-4 text-sm font-semibold hover:border-accent">
                    {l.label}
                  </Link>
                ))}
              </>
            ) : null}
            {canSampleTest ? (
              <Link href="/leads/sample-test" className="inline-flex h-11 items-center rounded-full border border-line bg-panel px-4 text-sm font-semibold hover:border-accent">
                Sample link test
              </Link>
            ) : null}
            {/* the sends the rebuilt board lost, re-marked from a person's Sent folder */}
            {canMarkSent ? (
              <Link href="/leads/already-sent" className="inline-flex h-11 items-center gap-2 rounded-full border border-line bg-panel px-4 text-sm font-semibold hover:border-accent">
                <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M20 6 9 17l-5-5" />
                </svg>
                Mark already sent
              </Link>
            ) : null}
            {canImport ? (
              <Link href="/leads/import" className="inline-flex h-11 items-center gap-2 rounded-full border border-line bg-panel px-4 text-sm font-semibold hover:border-accent">
                <svg width={14} height={14} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
                </svg>
                Import CSV
              </Link>
            ) : null}
          </div>
        ) : null}
      </div>
      <p className={`mt-1 text-[0.9375rem] text-muted ${narrow}`}>Every business on the board, with where it stands. Open one to see its details, its history and what to do next.</p>
      {extras?.lines.map((l) => (
        <p key={l} className={`mt-1 text-sm text-muted ${narrow}`}>
          {l}
        </p>
      ))}
      {replies ? <ReplyWeeksBlock w={replies} className={narrow} /> : null}
      <nav className={`mt-4 border-b border-line text-sm ${narrow}`} aria-label="Leads views">
        <div className="-mb-px flex gap-1 overflow-x-auto [scrollbar-width:none]">
        {(
          [
            ["send", "Send next", next.rows.length],
            ["followup", "Follow up", followUps],
            ["research", "Research first", research.wait],
            ["board", "Board", Math.max(rows.length, total)],
            ["table", "Table", Math.max(rows.length, total)],
          ] as const
        ).map(([key, label, n]) => (
          <Link
            key={key}
            href={key === "send" ? "/leads" : `/leads?tab=${key}`}
            prefetch={false}
            onClick={goTab(key)}
            aria-current={tab === key ? "page" : undefined}
            className={`inline-flex min-h-11 shrink-0 items-center border-b-2 px-4 whitespace-nowrap max-[414px]:px-2.5 ${tab === key ? "border-accent font-semibold" : "border-transparent text-muted hover:text-ink"}`}
          >
            {label} <span className="ml-1 rounded-full bg-panel px-1.5 text-xs tabular-nums">{n}</span>
          </Link>
        ))}
        </div>
      </nav>
      {/* a tab on its way: the loading orb and what loads, under the tabs */}
      <div className={narrow}>
        <PixelLoader active={!!pendingTab} label={pendingTab === "table" ? "Loading every cell of every lead…" : pendingTab === "board" ? "Loading the board…" : pendingTab === "research" ? "Loading the leads to research…" : "Loading what to send next…"} />
      </div>
      {tab === "send" ? (
        <SendNextView next={next} me={me} onOpen={openLead} />
      ) : tab === "followup" ? (
        <FollowUpView onOpen={openLead} paused={!!open} onOrder={setFollowOrder} />
      ) : tab === "research" ? (
        <ResearchFirstView research={research} onOpen={openLead} />
      ) : rows.length === 0 && loading ? null : rows.length === 0 ? (
        <EmptyNote pad="p-6" border className={`mt-6 ${narrow}`}>No leads here yet. They arrive as the agents find them, or from an import (Leads → Import).</EmptyNote>
      ) : (
        <>
          <div className={`mt-4 space-y-3 rounded-2xl border border-line bg-panel/50 p-4 ${narrow}`}>
            <Field label="Search">
              <input type="search" value={f.q} onChange={(e) => on("q")(e.target.value)} placeholder="business, contact, industry, city" enterKeyHint="search" className={control} />
            </Field>
            {hints.length ? (
              <div role="group" aria-label={f.q ? "Matches" : "Try"} className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1 sm:flex-wrap sm:overflow-visible">
                {hints.map((h) => (
                  <button
                    key={`${h.kind}-${h.value}`}
                    type="button"
                    onClick={() => on("q")(h.value)}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-full border border-line bg-panel px-3 text-sm whitespace-nowrap hover:border-accent active:bg-accent-tint"
                  >
                    <span className="text-xs text-muted">{h.kind}</span>
                    {h.value}
                    <span className="text-xs text-muted tabular-nums">{h.count}</span>
                  </button>
                ))}
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
              <FilterSelect label="Email status" value={f.email} onChange={on("email")} options={opts((r) => r.emailStatus ?? NOT_SET)} />
              <FilterSelect label="WhatsApp" value={f.whatsapp} onChange={on("whatsapp")} options={opts((r) => r.whatsappStatus ?? NOT_SET)} />
              <FilterSelect label="Borough / city" value={f.city} onChange={on("city")} options={opts((r) => r.city || NOT_SET)} />
              <FilterSelect label="Industry" value={f.industry} onChange={on("industry")} options={opts((r) => industryGroup(r.industry ?? ""))} />
              <FilterSelect label="Taken by" value={f.taken} onChange={on("taken")} options={opts((r) => r.takenBy || NOT_TAKEN)} />
              <FilterSelect label="Last edited" value={f.edited} onChange={on("edited")} options={EDITED_FILTERS} />
              <FilterSelect label="Tools on site" value={f.tools} onChange={on("tools")} options={toolOptions(rows)} />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3">
              <div className="flex flex-wrap gap-2" role="group" aria-label="Quick filters">
                <Toggle label="Mine" on={f.mine} set={on("mine")} />
                <Toggle label="Corrected by the team" on={f.corrected} set={on("corrected")} />
                {SITE_FILTERS.map(([k, label]) => (
                  <Toggle key={k} label={label} count={siteCounts[k]} on={f.site === k} set={(v) => on("site")(v ? k : "")} />
                ))}
              </div>
              <div className="flex items-center gap-4 text-sm">
                {Object.values(f).some(Boolean) ? (
                  <button type="button" onClick={() => setF(NONE)} className="min-h-11 text-accent-ink hover:underline">
                    Clear filters
                  </button>
                ) : null}
                <span className="text-muted tabular-nums" aria-live="polite">
                  {shown.length} of {rows.length}
                  {loading ? (
                    <span className="ml-1">
                      <PixelLoader inline label={`the other ${total - rows.length} loading from the database…`} />
                    </span>
                  ) : null}
                </span>
              </div>
            </div>
          </div>
          {tab === "table" ? (
            <LeadTable rows={shown} onOpen={openLead} onOrder={setTableOrder} columnPrefs={view?.table_columns} chips={extras?.chips} />
          ) : (
            <div className={`mt-4 overflow-x-auto ${panel}`}>
              <table className="w-full text-sm">
                <thead className="text-left text-xs text-muted">
                  <tr className="border-b border-line">
                    <th className="px-3 py-2 font-normal">Business</th>
                    <th className="px-3 py-2 font-normal">Where</th>
                    <th className="px-3 py-2 font-normal">Contact</th>
                    <th className="px-3 py-2 text-right font-normal">Score</th>
                    <th className="px-3 py-2 font-normal">Status</th>
                    <th className="px-3 py-2 font-normal">Draft</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {shown.slice(0, 500).map((r) => (
                    <tr key={r.id} data-lead={r.id} onClick={() => openLead(r.id)} className="cursor-pointer hover:bg-accent-tint">
                      <td className="px-3 py-2">
                        <button type="button" onClick={() => openLead(r.id)} className="text-left font-medium hover:underline">
                          {r.business}
                        </button>
                        <span className="block text-xs text-muted">
                          {r.industry ?? ""}
                          {r.takenBy ? ` · taken by ${r.takenBy}` : ""}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-muted">{[r.city, r.state].filter(Boolean).join(", ")}</td>
                      <td className="px-3 py-2">
                        {r.contactPerson ?? <span className="text-muted">-</span>}
                        {r.contactRole ? <span className="block text-xs text-muted">{r.contactRole}</span> : null}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">{r.leadScore ?? <span className="text-muted">-</span>}</td>
                      <td className="px-3 py-2">
                        <span className="flex flex-wrap gap-1">
                          <Chip status={r.result && r.result !== "Emailed" ? r.result : r.emailStatus} />
                          <Chip status={r.whatsappStatus} />
                          {!r.emailStatus && !r.whatsappStatus && !r.result ? <span className="text-xs text-muted">New</span> : null}
                        </span>
                      </td>
                      <td className="px-3 py-2 text-xs">{r.hasDraft ? "yes" : <span className="text-muted">-</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {shown.length > 500 ? <p className="p-3 text-xs text-muted">Showing the first 500; narrow the filters to see the rest.</p> : null}
            </div>
          )}
        </>
      )}
      {gone ? (
        <p role="status" className={`fixed inset-x-4 top-20 z-30 mx-auto flex max-w-md items-center justify-between gap-3 ${panel} px-4 py-3 text-sm shadow-lg`}>
          That lead isn&apos;t available to you.
          <button type="button" onClick={() => setGone(false)} aria-label="Dismiss" className="min-h-8 px-1 text-muted hover:text-ink">
            ×
          </button>
        </p>
      ) : null}
    </div>
  );
}

function ResearchFirstView({ research, onOpen }: { research: ResearchFirst; onOpen: (id: string) => void }) {
  return (
    <div className="mt-4">
      <p className="text-sm font-semibold tabular-nums" data-research-head>
        {research.wait} wait{research.long ? ` · ${research.long} more than 7 days` : ""}
      </p>
      <div className={`mt-2 ${panel} p-3 text-sm`}>
        <p className="font-semibold">How to research one</p>
        <ol className="mt-1 list-decimal space-y-1 pl-5 text-muted">
          <li>Find one problem anyone can check, with its proof: a quote from their site, a page address, or the site and Google saying different things.</li>
          <li>Write it in the three lines: Pain point / They can try / We propose. Save it, and the lead leaves this list.</li>
        </ol>
      </div>
      {research.rows.length === 0 ? (
        <EmptyNote pad="p-6" border className="mt-4">
          Nothing to research right now. The {agentName("Validator")} puts the best own-site leads here{research.bar !== null ? ` (Lead score ${research.bar} and up)` : ""}.
        </EmptyNote>
      ) : (
        <ol className="mt-3 space-y-2" data-research-list>
          {research.rows.map((r, i) => (
            <li key={r.id} className={`flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 ${panel} p-3 text-sm`}>
              <button type="button" onClick={() => onOpen(r.id)} className="min-h-9 text-left font-semibold hover:underline">
                {i + 1}. {r.business}
              </button>
              <span className="inline-flex flex-wrap items-center gap-3 text-xs text-muted tabular-nums">
                {r.score !== null ? <span>Lead score {Math.round(r.score)}</span> : null}
                <span>{r.days === 0 ? "new today" : `waiting ${r.days} day${r.days === 1 ? "" : "s"}`}</span>
                {r.website ? (
                  <a href={r.website.startsWith("http") ? r.website : `https://${r.website}`} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-9 items-center font-medium text-accent-ink underline">
                    Their site ↗
                  </a>
                ) : null}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

function SendNextView({ next, me, onOpen }: { next: SendNext; me: Me; onOpen: (id: string) => void }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<Record<string, string>>({});
  const say = (id: string, text: string) => setMsg((m) => ({ ...m, [id]: text }));
  const act = async (id: string, fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    setBusy(id);
    const r = await fn();
    setBusy("");
    say(id, r.ok ? done : (r.error ?? "That failed."));
    if (r.ok) router.refresh();
  };
  if (next.source === "none") {
    return (
      <EmptyNote pad="p-6" border className="mt-4" data-no-send-list>
        Peek has no saved Send next list, so there is nothing to send here. The {agentName("Validator")} saves one when it runs.
      </EmptyNote>
    );
  }
  const from = next.source === "validator" ? `the ${agentName("Validator")}'s list` : `the ${agentName("Validator")}'s file on this computer`;
  return (
    <div className="mt-4">
      <PixelLoader inline active={!!busy} label="Saving to the database…" />
      <p className="text-sm text-muted">
        From {from}
        {next.generatedAt ? `, made ${next.generatedAt.replace("T", " ").slice(0, 16)}` : ""}. Take a lead, copy its draft into your own mailbox, send it,
        then mark it sent.
        {next.missing ? ` ${next.missing} on the list are not on this board yet.` : ""}
      </p>
      {next.rows.length === 0 ? (
        <EmptyNote pad="p-6" border className="mt-4">
          Nothing to send yet ·{" "}
          <Link href="/settings/guide#pick" className="font-medium text-accent-ink underline">
            read the guide
          </Link>
        </EmptyNote>
      ) : null}
      <ol className="mt-3 space-y-2">
        {next.rows.map((r, i) => {
          const mine = r.takenBy?.userId === me.userId;
          return (
            <li key={r.id} className={`${panel} p-3 text-sm`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <button type="button" onClick={() => onOpen(r.id)} className="text-left font-semibold hover:underline">
                  {i + 1}. {r.business}
                </button>
                <span className="inline-flex items-center gap-2 text-xs text-muted tabular-nums">
                  {r.attachments.length ? (
                    <span title={r.attachments.join(", ")} className="inline-flex items-center gap-0.5" aria-label={`${r.attachments.length} attached`}>
                      <Clip /> {r.attachments.length}
                    </span>
                  ) : null}
                  {r.score !== null ? `score ${r.score}` : "no score"}
                  {r.pkg ? ` · ${r.pkg}` : ""}
                </span>
              </div>
              <p className="mt-1 text-muted">
                {[r.contact, r.role].filter(Boolean).join(", ") || "no contact name"} · {r.email ?? "no email"}
                {r.note ? ` · ${r.note}` : ""}
              </p>
              {r.sampleHeld ? <p className="mt-1 text-xs text-muted">Sample link: send it after they reply.</p> : null}
              <div className="mt-2 flex flex-wrap items-center gap-3">
                {r.takenBy && !mine ? (
                  <span className="text-xs text-muted">taken by {r.takenBy.name}</span>
                ) : mine ? (
                  <button type="button" disabled={busy === r.id} onClick={() => act(r.id, () => claim(r.id, "release"), "Given back.")} className="inline-flex min-h-11 items-center text-sm text-muted hover:underline">
                    Give back
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={busy === r.id}
                    onClick={() => act(r.id, () => claim(r.id, "accept"), "Taken: it is yours.")}
                    className="inline-flex min-h-11 items-center rounded-full bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-hover"
                  >
                    Take it
                  </button>
                )}
                {r.draft ? (
                  <button
                    type="button"
                    onClick={async () => say(r.id, (await copyText(withAttachments(withSample(r.draft!, r.sample), r.attachments))) ? "Draft copied." : "Copy failed: open the lead and select the draft.")}
                    className="inline-flex min-h-11 items-center text-sm text-accent-ink hover:underline"
                  >
                    Copy draft
                  </button>
                ) : null}
                {mine ? (
                  <button
                    type="button"
                    disabled={busy === r.id}
                    onClick={() => act(r.id, () => patch(r.id, emailSteps({ email_status: "Ready to Send Email" })[0].fields), "Marked sent.")}
                    className="inline-flex min-h-11 items-center rounded-full border border-accent px-4 text-sm font-semibold hover:bg-accent-tint"
                  >
                    Mark sent
                  </button>
                ) : null}
                {msg[r.id] ? <span className="text-xs text-muted">{msg[r.id]}</span> : null}
              </div>
            </li>
          );
        })}
      </ol>
      {next.held.length ? (
        <details className="mt-4 text-sm">
          <summary className="cursor-pointer text-muted">Held back ({next.held.length})</summary>
          <ul className="mt-2 space-y-1">
            {next.held.map((h, i) => (
              <li key={i}>
                {h.business} <span className="text-muted">· {h.reason}</span>
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </div>
  );
}
