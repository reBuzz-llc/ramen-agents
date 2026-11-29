"use client";

import { usePathname, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { NAV_SHOW_MS, NAV_SLOW_MS, navTarget, pageLabel, slowLine } from "@/lib/nav-progress";

type Phase = "idle" | "wait" | "bar" | "slow";

export default function NavProgress() {
  const path = usePathname();
  const search = useSearchParams();
  const route = `${path}?${search?.toString() ?? ""}`;
  const [nav, setNav] = useState<{ phase: Phase; href: string; label: string }>({ phase: "idle", href: "", label: "" });
  const timers = useRef<number[]>([]);
  const pending = useRef<HTMLAnchorElement | null>(null);
  const here = useRef(route);
  // each click is one run; a late end of an older run never stops a newer one
  const run = useRef(0);

  const stop = () => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    pending.current?.removeAttribute("data-nav-pending");
    pending.current = null;
  };
  const finish = useCallback((n: number) => {
    if (n !== run.current) return;
    stop();
    setNav((x) => (x.phase === "idle" ? x : { ...x, phase: "idle" }));
  }, []);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target instanceof Element ? e.target.closest("a[href]") : null) as HTMLAnchorElement | null;
      if (!a) return;
      const href = navTarget(a.href, a.target, a.hasAttribute("download"), window.location.href);
      if (!href) return;
      stop();
      const n = ++run.current;
      a.setAttribute("data-nav-pending", "");
      pending.current = a;
      setNav({ phase: "wait", href, label: pageLabel(a.getAttribute("aria-label") || a.textContent || "", new URL(href).pathname) });
      timers.current.push(window.setTimeout(() => n === run.current && setNav((x) => (x.phase === "wait" ? { ...x, phase: "bar" } : x)), NAV_SHOW_MS));
      timers.current.push(window.setTimeout(() => n === run.current && setNav((x) => (x.phase === "idle" ? x : { ...x, phase: "slow" })), NAV_SLOW_MS));
    };
    document.addEventListener("click", onClick, true);
    return () => {
      document.removeEventListener("click", onClick, true);
      stop();
    };
  }, []);

  // the new page is in: done once its main shows no placeholder rows
  useEffect(() => {
    if (here.current === route) return;
    here.current = route;
    const n = run.current;
    let watch: MutationObserver | null = null;
    const frame = window.requestAnimationFrame(() => {
      const main = document.querySelector("main");
      const waiting = () => !!main?.querySelector("[data-placeholder]");
      if (!main || !waiting()) return finish(n);
      watch = new MutationObserver(() => {
        if (waiting()) return;
        watch?.disconnect();
        finish(n);
      });
      watch.observe(main, { childList: true, subtree: true });
    });
    return () => {
      window.cancelAnimationFrame(frame);
      watch?.disconnect();
    };
  }, [route, finish]);

  if (nav.phase === "bar")
    return (
      <div data-nav-bar className="pointer-events-none fixed inset-x-0 top-0 z-[60] h-[3px]" role="progressbar" aria-label={`Loading ${nav.label}`}>
        <div className="nav-bar h-full w-full bg-[#ff6600]" />
      </div>
    );
  if (nav.phase === "slow")
    return (
      // at the bottom, over the phone's tab bar: never over the nav or a page's own controls at the top
      <div data-nav-slow role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(env(safe-area-inset-bottom)+4rem)] z-[60] flex justify-center px-4 md:bottom-6">
        <p className="pointer-events-auto flex items-center gap-3 rounded-full border border-line bg-bg px-4 py-1.5 text-sm text-ink shadow-[0_2px_8px_rgb(0_0_0/0.12)]">
          {slowLine(nav.label)}
          <button type="button" onClick={() => window.location.assign(nav.href)} className="pressable font-semibold text-accent underline underline-offset-2">
            Retry
          </button>
        </p>
      </div>
    );
  return null;
}
