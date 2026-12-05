"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { leadInLink, useOpenLead } from "@/app/_ui/lead-panel/host";
import { useDismiss } from "@/app/_ui/use-dismiss";
import type { Notice } from "@/lib/notifications";
import { formatWhen } from "@/lib/format";

/** The bell beside the profile button: this person's recent notices (lib/notifications.ts). Opening it marks what it shows as read. */
export default function Bell({ unread: start }: { unread: number }) {
  const [open, setOpen] = useState(false);
  const openLead = useOpenLead();
  // the count this person last saw go down; a page load brings the server's
  const [read, setRead] = useState<{ from: number; left: number } | null>(null);
  const [items, setItems] = useState<Notice[] | null>(null);
  const [failed, setFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const unread = read && read.from === start ? read.left : start;
  const toggle = async () => {
    if (open) return setOpen(false);
    setOpen(true);
    setFailed(false);
    const r = await fetch("/api/notifications", { cache: "no-store" }).catch(() => null);
    const b = r?.ok ? ((await r.json().catch(() => null)) as { items: Notice[]; unread: number } | null) : null;
    if (!b) return setFailed(true);
    setItems(b.items);
    const ids = b.items.filter((i) => !i.read).map((i) => i.id);
    if (!ids.length) return setRead({ from: start, left: b.unread });
    const m = await fetch("/api/notifications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids }) }).catch(() => null);
    if (m?.ok) setRead({ from: start, left: Math.max(0, b.unread - ids.length) });
  };
  useDismiss(open, () => setOpen(false), { ref: box, refocus: button, keyOn: "document" });
  return (
    <div ref={box} className="relative ml-auto shrink-0">
      <button ref={button} type="button" aria-haspopup="dialog" aria-expanded={open} aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"} onClick={() => void toggle()} className="relative inline-flex size-11 items-center justify-center rounded-full text-muted hover:bg-bg hover:text-ink" data-bell>
        <svg width={20} height={20} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M6 9a6 6 0 1 1 12 0c0 6 2.5 7.5 2.5 7.5h-17S6 15 6 9M10 20a2.2 2.2 0 0 0 4 0" />
        </svg>
        {unread ? (
          <span aria-hidden data-bell-count className="absolute top-0.5 right-0 inline-flex min-w-5 items-center justify-center rounded-full bg-accent px-1 text-xs leading-5 font-semibold text-on-accent tabular-nums">
            {unread > 99 ? "99+" : unread}
          </span>
        ) : null}
      </button>
      {open ? (
        <div role="dialog" aria-label="Notifications" data-bell-list className="fixed inset-x-2 top-14 z-50 max-h-[75vh] overflow-y-auto rounded-2xl border border-line bg-panel p-1.5 shadow-xl sm:absolute sm:inset-x-auto sm:top-full sm:right-0 sm:mt-2 sm:w-96">
          <p className="px-3 py-2 font-semibold">Notifications</p>
          {failed ? <p className="px-3 pb-3 text-sm text-bad">They could not be read just now. Try again in a moment.</p> : null}
          {!items && !failed ? <p className="px-3 pb-3 text-sm text-muted">Loading…</p> : null}
          {items && !items.length ? <p className="px-3 pb-3 text-sm text-muted">Nothing yet.</p> : null}
          {items?.length ? (
            <ul>
              {items.map((i) => {
                const inside = (
                  <>
                    <span className="flex items-start gap-2">
                      <span aria-hidden className={`mt-1.5 size-2 shrink-0 rounded-full ${i.read ? "bg-transparent" : "bg-accent"}`} />
                      <span className="min-w-0">
                        <span className="block text-sm font-medium break-words text-ink">{i.title}</span>
                        {i.text ? <span className="mt-0.5 block text-sm break-words whitespace-pre-line text-muted">{i.text}</span> : null}
                        <span className="mt-0.5 block text-xs text-muted">{formatWhen(i.at)}</span>
                      </span>
                    </span>
                    {i.read ? null : <span className="sr-only">, new</span>}
                  </>
                );
                return (
                  <li key={i.id} className="border-t border-line first:border-t-0">
                    {i.link && leadInLink(i.link) ? (
                      // a lead opens over this page, so nothing typed here is lost
                      <a
                        href={i.link}
                        onClick={(e) => {
                          if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
                          e.preventDefault();
                          setOpen(false);
                          openLead(leadInLink(i.link)!);
                        }}
                        className="block min-h-11 rounded-xl px-3 py-2 hover:bg-bg"
                        data-bell-lead
                      >
                        {inside}
                      </a>
                    ) : i.link ? (
                      <Link href={i.link} onClick={() => setOpen(false)} className="block min-h-11 rounded-xl px-3 py-2 hover:bg-bg">
                        {inside}
                      </Link>
                    ) : (
                      <div className="px-3 py-2">{inside}</div>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
