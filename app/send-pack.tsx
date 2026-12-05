"use client";

import { StatusNote } from "@/app/_ui/status-note";
import { EmptyNote } from "@/app/_ui/empty-note";
import { copyAndSay } from "@/app/_ui/copy-text";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { FilterSelect } from "@/app/_ui/filter-select";
import { withAttachments } from "@/lib/attachment-line";
import { withSample } from "@/lib/sample-site";
import DraftBox from "./draft-box";
import type { PackFilter, PackLead } from "@/lib/send-pack";
import type { HeldLead } from "@/lib/held-drafts";
import type { WaitingOther } from "@/lib/cross-channel";
import CheckNote from "./check-note";
import WaitingOtherList from "./waiting-other";
import { doneLine, type Budget } from "@/lib/send-goals";
import { btnPrimary, btnText, panel } from "@/lib/ui-classes";
import { OpenLead } from "@/app/_ui/lead-panel/host";

type Others = { userId: string; name: string; leads: { id: string; business: string }[] }[] | null;

async function post(body: Record<string, unknown>): Promise<{ ok: boolean; error?: string; added?: number; back?: number }> {
  try {
    const r = await fetch("/api/send-pack", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    return await r.json();
  } catch {
    return { ok: false, error: "No answer from the server; check the connection and try again." };
  }
}

export type PackChoice = { group: string; city: string; pkg: string; sample: "" | "yes" | "no" };
type Choices = { groups: [string, number][]; cities: [string, number][]; pkgs: [string, number][]; sample: { yes: number; no: number }; leads: { group: string; city: string; pkg: string; sample: boolean }[] };
const NO_CHOICE: PackChoice = { group: "", city: "", pkg: "", sample: "" };
const FILTER_KEY = "peek:pack-filter";

/** How many leads fit a choice (empty means any). */
export function matchCount(leads: Choices["leads"], c: PackChoice): number {
  return leads.filter((l) => (!c.group || l.group === c.group) && (!c.city || l.city === c.city) && (!c.pkg || l.pkg === c.pkg) && (!c.sample || l.sample === (c.sample === "yes"))).length;
}

/** The request's filter: only the keys that were chosen. */
export function filterOf(c: PackChoice): PackFilter {
  const f: PackFilter = {};
  if (c.group) f.group = c.group;
  if (c.city) f.city = c.city;
  if (c.pkg) f.pkg = c.pkg;
  if (c.sample) f.sample = c.sample;
  return f;
}

/** The remembered choice, keeping only values that still exist among the choices. */
export function rememberedChoice(raw: unknown, ch: Pick<Choices, "groups" | "cities" | "pkgs">): PackChoice {
  const o = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const keep = (v: unknown, list: [string, number][]) => (typeof v === "string" && list.some(([n]) => n === v) ? v : "");
  return { group: keep(o.group, ch.groups), city: keep(o.city, ch.cities), pkg: keep(o.pkg, ch.pkgs), sample: o.sample === "yes" || o.sample === "no" ? o.sample : "" };
}
const readChoice = (): unknown => {
  try {
    return JSON.parse(localStorage.getItem(FILTER_KEY) ?? "null");
  } catch {
    return null;
  }
};
const saveChoice = (c: PackChoice) => {
  try {
    localStorage.setItem(FILTER_KEY, JSON.stringify(c));
  } catch {
    /* storage may be blocked */
  }
};

/** Your send pack: ten leads taken for you, each draft with Copy and Mark sent in
 *  place; the owner also sees everyone's. Refreshed from the server after every action. */
export default function SendPack({ pack: taken, held = [], waiting = [], size: most, me, others, today }: { pack: PackLead[]; held?: HeldLead[]; waiting?: WaitingOther[]; size: number; me: string; others: Others; today: Budget }) {
  // the person's send limit: once reached the pack shows no draft to copy and does not fill, until the next day
  const size = most;
  const pack = taken;
  const done = today.left <= 0;
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<Record<string, string>>({});
  // undefined: nothing chosen yet, so the first lead is open (also when the pack fills after the page loaded); null: all closed
  const [open, setOpen] = useState<string | null | undefined>(undefined);
  const shown = open === undefined ? (pack[0]?.id ?? null) : open;
  const say = (id: string, text: string) => setMsg((m) => ({ ...m, [id]: text }));
  // drafts saved here: Copy uses them at once, before the page refreshes
  const [edited, setEdited] = useState<Record<string, string>>({});
  const draftOf = (l: PackLead) => edited[l.id] ?? l.draft;

  // the chooser under the header: undefined while closed, null while loading, a string if the choices failed to load
  const [chooser, setChooser] = useState(false);
  const [choices, setChoices] = useState<Choices | null>(null);
  const [loadError, setLoadError] = useState("");
  const [pick, setPick] = useState<PackChoice>(NO_CHOICE);
  const openChooser = async () => {
    setChooser(true);
    if (choices) return;
    setLoadError("");
    try {
      const r = await fetch("/api/send-pack");
      const j = (await r.json()) as Choices & { ok: boolean; error?: string };
      if (!j.ok) throw new Error(j.error);
      setChoices(j);
      setPick(rememberedChoice(readChoice(), j));
    } catch {
      setLoadError("The choices did not load. You can still fill with any lead.");
    }
  };
  const fill = async (c: PackChoice = NO_CHOICE) => {
    setBusy("fill");
    saveChoice(c);
    const r = await post({ action: "fill", filter: filterOf(c) });
    setBusy("");
    setChooser(false);
    say("fill", r.ok ? (r.added ? `${r.added} lead${r.added === 1 ? "" : "s"} taken for you.` : "Send next has nothing more to take right now.") : (r.error ?? "That failed."));
    router.refresh();
  };
  // give leads back to Send next: one from its row, or the whole pack (also once the limit is reached and the list is hidden)
  const giveBack = async (l: PackLead | null) => {
    if (!l && !confirm(`Give all ${pack.length} leads back to Send next?`)) return;
    setBusy(l ? `back:${l.id}` : "back");
    const r = await post(l ? { action: "back", id: l.id } : { action: "back", all: true });
    setBusy("");
    say(l ? l.id : "fill", r.ok ? (l ? `${l.business}: given back.` : `${r.back ?? 0} lead${r.back === 1 ? "" : "s"} given back.`) : (r.error ?? "That failed."));
    router.refresh();
  };
  const sent = async (l: PackLead) => {
    setBusy(l.id);
    const r = await post({ action: "sent", id: l.id });
    setBusy("");
    say("fill", r.ok ? `${l.business}: marked sent.${r.added ? " Your pack is topped up." : ""}` : `${l.business}: ${r.error ?? "That failed."}`);
    router.refresh();
  };
  const copy = async (l: PackLead) => {
    await copyAndSay(withAttachments(withSample(draftOf(l) ?? "", l.sample), l.attachments), (m) => say(l.id, m), "Draft copied.", "Copy failed: open the lead and select the draft.");
  };

  return (
    <section aria-labelledby="send-pack" className="mt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <h2 id="send-pack" className="text-lg font-semibold">
          Your send pack{" "}
          <span data-sent-today className="text-sm font-normal text-muted tabular-nums">
            · {today.sent} of {today.goal} sent today (your limit)
          </span>
        </h2>
        <div className="flex flex-wrap items-center gap-2">
        {pack.length ? (
          <button type="button" disabled={busy === "back"} onClick={() => void giveBack(null)} className="inline-flex min-h-11 items-center rounded-full border border-line px-4 text-sm font-semibold hover:border-accent disabled:opacity-50" data-pack-back-all>
            {busy === "back" ? "Giving back…" : `Give all back (${pack.length})`}
          </button>
        ) : null}
        {pack.length < size && !done ? (
          <button type="button" disabled={busy === "fill"} aria-expanded={chooser} onClick={() => (chooser ? setChooser(false) : void openChooser())} className="inline-flex min-h-11 items-center rounded-full bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50">
            {busy === "fill" ? "Taking…" : pack.length ? `Top up to ${size}` : `Fill my pack (${size})`}
          </button>
        ) : null}
        </div>
      </div>
      <p className="mt-1 text-sm text-muted">
        Leads taken for you ({me}), so nobody else sends them. Read the draft, copy it into your own mailbox, send it, then Mark sent: the next lead
        comes in. A wrong draft: open the lead and fix it first. Your limit: {today.goal} emails a day{today.week ? `, ${today.week.goal} a week` : ""}.
      </p>
      {done ? (
        <p data-goal-done className="mt-2 rounded-lg bg-good/10 px-3 py-2 text-sm font-semibold">
          {today.week && today.week.sent >= today.week.goal && today.sent < today.goal ? `This week's limit of ${today.week.goal} is reached. Send no more this week: your pack waits.` : doneLine(today.goal)}
        </p>
      ) : null}
      {chooser ? (
        <div data-pack-chooser className={`${panel} mt-2 p-4`}>
          {loadError ? (
            <>
              <StatusNote tone="bad">{loadError}</StatusNote>
              <div className="mt-3 flex flex-wrap items-center gap-3">
                <button type="button" disabled={busy === "fill"} onClick={() => void fill()} className={btnPrimary}>
                  Fill with any lead
                </button>
                <button type="button" onClick={() => setChooser(false)} className={btnText}>
                  Cancel
                </button>
              </div>
            </>
          ) : !choices ? (
            <StatusNote tone="muted">Loading the choices…</StatusNote>
          ) : (
            <Chooser choices={choices} pick={pick} setPick={setPick} room={size - pack.length} busy={busy === "fill"} onFill={() => void fill(pick)} onCancel={() => setChooser(false)} />
          )}
        </div>
      ) : null}
      {msg.fill ? (
        <StatusNote className="mt-2">
          {msg.fill}
        </StatusNote>
      ) : null}

      {done ? null : pack.length === 0 ? (
        <EmptyNote pad="p-5" border className="mt-4">Your pack is empty. Fill it from Send next, or take leads there yourself.</EmptyNote>
      ) : (
        <ol className="mt-4 space-y-2">
          {pack.map((l, i) => {
            const expanded = shown === l.id;
            return (
              <li key={l.id} className={`${panel} text-sm`}>
                <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : l.id)} className="flex w-full flex-wrap items-baseline justify-between gap-2 p-3 text-left">
                  <span className="font-semibold">
                    {i + 1}. {l.business}
                  </span>
                  <span className="text-xs text-muted">
                    {l.email ?? "no email"}
                  </span>
                </button>
                {expanded ? (
                  <div className="border-t border-line p-3">
                    <p className="text-muted">
                      {[l.contact, l.role].filter(Boolean).join(", ") || "no contact name"}
                      {l.pkg ? ` · ${l.pkg}` : ""}
                      {l.attachments.length ? ` · attach: ${l.attachments.join(", ")}` : ""}
                    </p>
                    {l.sample ? <SampleLine url={l.sample} /> : l.sampleHeld ? <SampleHeld /> : null}
                    <CheckNote words={edited[l.id] === undefined ? l.checks : []} />
                    {draftOf(l) ? (
                      <DraftBox
                        leadId={l.id}
                        field="draft_email"
                        text={draftOf(l)!}
                        onSaved={(t) => {
                          setEdited((e) => ({ ...e, [l.id]: t }));
                          say(l.id, "Draft saved as yours.");
                          router.refresh();
                        }}
                      />
                    ) : (
                      <p className="mt-2 text-sm text-muted">No draft yet.</p>
                    )}
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      {draftOf(l) ? (
                        <button type="button" onClick={() => copy(l)} className="inline-flex min-h-11 items-center rounded-full border border-line px-4 text-sm font-semibold hover:border-accent">
                          Copy draft
                        </button>
                      ) : null}
                      <button
                        type="button"
                        disabled={busy === l.id}
                        onClick={() => sent(l)}
                        className="inline-flex min-h-11 items-center rounded-full bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50"
                      >
                        {busy === l.id ? "Marking…" : "Mark sent"}
                      </button>
                      <OpenLead id={l.id} className="inline-flex min-h-11 items-center text-sm text-accent-ink hover:underline">
                        Open the lead
                      </OpenLead>
                      <button type="button" disabled={busy === `back:${l.id}`} onClick={() => void giveBack(l)} className="inline-flex min-h-11 items-center text-sm text-muted hover:text-ink hover:underline disabled:opacity-50" data-pack-back>
                        {busy === `back:${l.id}` ? "Giving back…" : "Give back"}
                      </button>
                      {msg[l.id] ? <span className="text-xs text-muted">{msg[l.id]}</span> : null}
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}

      {held.length ? (
        <ul className="mt-3 space-y-2" aria-label="Held drafts" data-held-drafts>
          {held.map((l) => (
            <li key={l.id} className={`${panel} p-3 text-sm`}>
              <OpenLead id={l.id} className="font-semibold hover:underline">
                {l.business}
              </OpenLead>
              <p className="mt-1 text-muted">{l.reason}</p>
            </li>
          ))}
        </ul>
      ) : null}
      <WaitingOtherList rows={waiting} channel="email" />

      {others ? (
        <div className="mt-6">
          <h3 className="text-sm font-semibold">Everyone&apos;s packs</h3>
          {others.length ? (
            <ul className="mt-2 divide-y divide-line rounded-xl border border-line text-sm">
              {others.map((p) => (
                <li key={p.userId} className="px-3 py-2">
                  <span className="font-medium">{p.name}</span> <span className="text-muted tabular-nums">· {p.leads.length} to send</span>
                  <span className="block truncate text-xs text-muted">{p.leads.map((l) => l.business).join(" · ")}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-sm text-muted">Nobody holds a lead to send right now.</p>
          )}
        </div>
      ) : null}
    </section>
  );
}

/** The lead's sample site on its card: the link to open and check it before sending. */
/** Why a lead with a sample shows no link in this first message. */
export function SampleHeld() {
  return <p className="mt-1 text-sm text-muted">Sample link: send it after they reply.</p>;
}

export function SampleLine({ url }: { url: string }) {
  return (
    <p className="mt-1 text-sm">
      <span className="text-muted">Sample site: </span>
      <a href={url} target="_blank" rel="noopener" className="font-semibold text-accent-ink underline">
        Open
      </a>
      <span className="ml-2 text-xs break-all text-muted">{url}</span>
    </p>
  );
}

function Chooser({ choices, pick, setPick, room, busy, onFill, onCancel }: { choices: Choices; pick: PackChoice; setPick: (c: PackChoice) => void; room: number; busy: boolean; onFill: () => void; onCancel: () => void }) {
  const n = matchCount(choices.leads, pick);
  const take = Math.min(n, room);
  const set = (k: keyof PackChoice) => (v: string) => setPick({ ...pick, [k]: v } as PackChoice);
  const withCount = ([name, c]: [string, number]): [string, string] => [name, `${name} (${c})`];
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FilterSelect label="Kind of business" value={pick.group} onChange={set("group")} options={choices.groups.map(withCount)} />
        <FilterSelect label="City" value={pick.city} onChange={set("city")} options={choices.cities.map(withCount)} />
        <FilterSelect label="Package" value={pick.pkg} onChange={set("pkg")} options={choices.pkgs.map(withCount)} />
        <FilterSelect label="Sample site" value={pick.sample} onChange={set("sample")} options={[["yes", `Has a sample (${choices.sample.yes})`], ["no", `No sample yet (${choices.sample.no})`]]} />
      </div>
      <p data-pack-match className="mt-3 text-sm font-semibold">
        {n} lead{n === 1 ? "" : "s"} match
      </p>
      {n === 0 ? <p className="mt-1 text-sm text-muted">Nothing in Send next matches; widen a choice.</p> : null}
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <button type="button" disabled={n === 0 || busy} onClick={onFill} className={btnPrimary} data-pack-fill>
          {busy ? "Taking…" : `Fill with these (up to ${take})`}
        </button>
        <button type="button" onClick={onCancel} className={btnText}>
          Cancel
        </button>
      </div>
    </>
  );
}
