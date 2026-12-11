"use client";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { idFromHash, nextOpen, sectionForHash } from "@/lib/accordion";

type Ctx = { openId: string | null; toggle: (id: string) => void; register: (id: string) => () => void };
const Group = createContext<Ctx | null>(null);

export function AccordionGroup({ children }: { children: React.ReactNode }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const ids = useRef<string[]>([]);
  const toggle = useCallback((id: string) => setOpenId((cur) => nextOpen(cur, id)), []);
  const register = useCallback((id: string) => {
    ids.current.push(id);
    return () => {
      ids.current = ids.current.filter((x) => x !== id);
    };
  }, []);
  useEffect(() => {
    const fromHash = () => {
      const hash = window.location.hash;
      const target = sectionForHash(hash, ids.current, (s, id) => !!document.getElementById(s)?.querySelector(`[id="${CSS.escape(id)}"], [data-info-item="${CSS.escape(id)}"]`));
      if (!target) return;
      setOpenId(target);
      // the body shows after this render; then bring the target (or the section) into view
      requestAnimationFrame(() => {
        const id = idFromHash(hash);
        (document.getElementById(id) ?? document.getElementById(target))?.scrollIntoView({ block: "start" });
      });
    };
    fromHash();
    window.addEventListener("hashchange", fromHash);
    return () => window.removeEventListener("hashchange", fromHash);
  }, []);
  return <Group.Provider value={{ openId, toggle, register }}>{children}</Group.Provider>;
}

export function AccordionSection({ id, title, summary, children, box }: { id: string; title: string; summary: string; children: React.ReactNode; box: string }) {
  const ctx = useContext(Group);
  const [alone, setAlone] = useState(false); // outside a group the section still works on its own
  const register = ctx?.register;
  useEffect(() => register?.(id), [register, id]);
  const open = ctx ? ctx.openId === id : alone;
  const press = () => (ctx ? ctx.toggle(id) : setAlone((v) => !v));
  const bodyId = `${id}-body`;
  return (
    <section id={id} className={box}>
      <h2 className="text-lg font-semibold text-ink">
        <button
          type="button"
          onClick={press}
          aria-expanded={open}
          aria-controls={bodyId}
          className="-mx-1 flex min-h-9 w-[calc(100%+0.5rem)] items-center gap-2 rounded-lg px-1 text-left text-lg font-semibold text-ink focus-visible:ring-2 focus-visible:ring-sys-blue/40 focus-visible:outline-none pointer-coarse:min-h-11"
        >
          <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden className={`shrink-0 text-muted transition-transform duration-150 motion-reduce:transition-none ${open ? "rotate-90" : ""}`}>
            <path d="M7 4l6 6-6 6" />
          </svg>
          <span>{title}</span>
          {open ? null : <span className="min-w-0 truncate text-xs font-normal text-muted">{summary}</span>}
        </button>
      </h2>
      <div id={bodyId} hidden={!open}>
        {children}
      </div>
    </section>
  );
}
