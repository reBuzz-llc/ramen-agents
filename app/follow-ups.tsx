"use client";

import { StatusNote } from "@/app/_ui/status-note";
import { EmptyNote } from "@/app/_ui/empty-note";
import { copyAndSay } from "@/app/_ui/copy-text";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { SentLead, WaitingLead } from "@/lib/follow-up";
import { FOLLOW_UP_LIMIT } from "@/lib/follow-up-limit";
import { panel } from "@/lib/ui-classes";
import { OpenLead } from "@/app/_ui/lead-panel/host";

/** The result chips: the drawer's steps (Replied, Meeting booked, Paid, Lost, Bounced) as one click; Bounced on an email only. */
const RESULTS: { result: string; label: string; tone: string; emailOnly?: boolean }[] = [
  { result: "Replied", label: "Replied", tone: "border-accent" },
  { result: "Meeting", label: "Meeting booked", tone: "border-accent" },
  { result: "Client", label: "Paid", tone: "border-accent" },
  { result: "Not interested", label: "Not interested", tone: "border-line" },
  { result: "Bounced", label: "Bounced", tone: "border-line", emailOnly: true },
];

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};
export const ago = (iso: string) => {
  const days = Math.max(0, Math.round((Date.parse(today()) - Date.parse(iso.slice(0, 10))) / 86_400_000));
  return days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};

export async function call(url: string, method: string, body: unknown): Promise<{ ok: boolean; error?: string }> {
  try {
    const r = await fetch(url, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const j = (await r.json().catch(() => ({}))) as { ok?: boolean; error?: string };
    return { ok: r.ok && j.ok !== false, error: j.error };
  } catch {
    return { ok: false, error: "No answer from the server; check the connection and try again." };
  }
}

export function ResultChips({ l, busy, act }: { l: Pick<SentLead, "id" | "business"> & { channel?: SentLead["channel"] }; busy: string; act: (id: string, fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => void }) {
  return (
    <span className="inline-flex flex-wrap gap-1.5" data-result-chips>
      {RESULTS.filter((r) => !(r.emailOnly && l.channel === "whatsapp")).map((r) => (
        <button
          key={r.result}
          type="button"
          disabled={busy === l.id}
          onClick={() => act(l.id, () => call(`/api/leads/${l.id}`, "PATCH", { fields: { result: r.result, result_date: today() } }), `${l.business}: ${r.label}.`)}
          className={`inline-flex min-h-9 items-center rounded-full border ${r.tone} px-3 text-xs font-semibold hover:bg-accent-tint disabled:opacity-50`}
        >
          {r.label}
        </button>
      ))}
    </span>
  );
}

/** Follow up and record the result, on the Clock home under the send pack. */
export default function FollowUps({ due, waiting, replyPoints }: { due: SentLead[]; waiting: WaitingLead[]; /** a reply on the Leaderboard */ replyPoints?: number }) {
  const router = useRouter();
  const [busy, setBusy] = useState("");
  const [note, setNote] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [texts, setTexts] = useState<Record<string, string>>({});
  const act = async (id: string, fn: () => Promise<{ ok: boolean; error?: string }>, done: string) => {
    setBusy(id);
    const r = await fn();
    setBusy("");
    setNote(r.ok ? done : (r.error ?? "That failed."));
    router.refresh();
  };
  const copy = async (text: string) => {
    await copyAndSay(text, setNote, "Follow-up copied.", "Copy failed: select the text and copy it.");
  };

  return (
    <section aria-labelledby="follow-ups" className="mt-10">
      <h2 id="follow-ups" className="text-lg font-semibold">
        Follow up <span className="text-sm font-normal text-muted tabular-nums">{due.length}</span>
      </h2>
      <p className="mt-1 text-sm text-muted">
        Leads you sent 2, 5 and 14 days ago with no answer yet. Most replies come after a short second note: copy it, send it from your own mailbox, then press
        Follow-up sent. Got an answer? Press what it was.
      </p>
      {note ? (
        <StatusNote className="mt-2">
          {note}
        </StatusNote>
      ) : null}
      {due.length === 0 ? (
        <EmptyNote border className="mt-3">No follow-ups due. They appear here 2 days after you send.</EmptyNote>
      ) : (
        <ol className="mt-3 space-y-2">
          {due.slice(0, FOLLOW_UP_LIMIT).map((l) => {
            const expanded = open === l.id;
            const text = texts[l.id] ?? l.followUp;
            return (
              <li key={l.id} className={`${panel} text-sm`}>
                <button type="button" aria-expanded={expanded} onClick={() => setOpen(expanded ? null : l.id)} className="flex w-full flex-wrap items-baseline justify-between gap-2 p-3 text-left">
                  <span className="font-semibold">{l.business}</span>
                  <span className="text-xs text-muted">
                    sent {ago(l.sentAt)} · {l.email ?? "no email"}
                  </span>
                </button>
                {expanded ? (
                  <div className="border-t border-line p-3">
                    <details>
                      <summary className="cursor-pointer text-xs text-muted">What you sent first</summary>
                      <pre className="mt-1 max-h-48 overflow-auto whitespace-pre-wrap rounded-lg border border-line bg-bg p-3 font-sans text-sm">{l.draft ?? "(no draft on the lead)"}</pre>
                    </details>
                    <label className="mt-3 block text-xs text-muted">
                      Follow-up {l.step} of 3 {l.followUpBy === "bot" ? "(drafted by the agents)" : l.followUpBy === "person" ? "(written by a person)" : "(no draft yet: write it, or wait for the agents)"}
                      <textarea
                        value={text}
                        onChange={(e) => setTexts((t) => ({ ...t, [l.id]: e.target.value }))}
                        rows={4}
                        className="mt-1 block w-full rounded-lg border border-line bg-bg p-3 text-sm text-ink"
                      />
                    </label>
                    {l.hold ? <p role="alert" className="mt-2 text-sm text-bad">{l.hold}</p> : null}
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      <button type="button" disabled={!text.trim() || !!l.hold} onClick={() => copy(text)} className="inline-flex min-h-11 items-center rounded-full border border-line px-4 text-sm font-semibold hover:border-accent">
                        Copy follow-up
                      </button>
                      <button
                        type="button"
                        disabled={busy === l.id}
                        onClick={() => act(l.id, () => call("/api/follow-up", "POST", { id: l.id, step: l.step, channel: l.channel }), `${l.business}: follow-up recorded.`)}
                        className="inline-flex min-h-11 items-center rounded-full bg-accent px-4 text-sm font-semibold text-on-accent hover:bg-accent-hover disabled:opacity-50"
                      >
                        Follow-up sent
                      </button>
                      <OpenLead id={l.id} className="inline-flex min-h-11 items-center text-sm text-accent-ink hover:underline">
                        Open the lead
                      </OpenLead>
                    </div>
                    <div className="mt-3">
                      <ResultChips l={l} busy={busy} act={act} />
                    </div>
                  </div>
                ) : null}
              </li>
            );
          })}
        </ol>
      )}
      {due.length > FOLLOW_UP_LIMIT ? (
        <p className="mt-2 text-sm">
          <Link href="/leads?tab=followup" className="font-medium text-accent-ink hover:underline">
            See all {due.length} on the Follow up tab
          </Link>
        </p>
      ) : null}

      {waiting.length ? (
        <div className="mt-6">
          <h3 className="text-sm font-semibold" data-any-answer>
            Any answer? <span className="font-normal text-muted">· {waiting.length} sent by you with no answer marked yet</span>
          </h3>
          {replyPoints ? <p className="mt-1 text-xs text-muted">Mark what came back: a reply is worth {replyPoints} points on the Leaderboard, a meeting and a client more.</p> : null}
          <ul className="mt-2 divide-y divide-line rounded-xl border border-line text-sm">
            {waiting.map((l) => (
              <li key={l.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <span className="min-w-0">
                  <OpenLead id={l.id} className="font-medium hover:underline">
                    {l.business}
                  </OpenLead>
                  <span className="text-xs text-muted"> · sent {ago(l.sentAt)}</span>
                </span>
                <ResultChips l={l} busy={busy} act={act} />
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
